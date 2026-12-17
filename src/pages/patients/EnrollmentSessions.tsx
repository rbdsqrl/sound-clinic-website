import { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2, XCircle, AlertTriangle, Circle, Upload, X, FileText, Search, ChevronRight, CalendarClock, History,
  ListChecks, MessageSquare, Pencil, Check, ExternalLink,
} from 'lucide-react'
import { therapySessionsApi } from '../../api/therapySessions'
import { parentFeedbackApi } from '../../api/parentFeedback'
import { ParentFeedbackModal } from './ParentFeedbackModal'
import { useAuth } from '../../contexts/AuthContext'
import { usersApi } from '../../api/users'
import { PerformanceScoreSlider, ScorePill, scoreColor } from '../../components/ui/PerformanceScore'
import { StarRating } from './ReviewMeetings'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { TimePicker } from '../../components/ui/TimePicker'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { ROUTES } from '../../lib/routes'
import { viewFile } from '../../lib/fileActions'
import { colors, border, surface, accentAlpha, paletteStyle, styles, successAlpha, warningAlpha, dangerAlpha } from '../../theme'
import { isPastDateTime, todayStr } from '../../lib/schedule'
import { groupSessionsByMonth } from '../../lib/sessionMonths'
import { formatTimeStr, formatDateStr, formatDateTimeStr } from '../../lib/format'
import { addDays, format, parseISO } from 'date-fns'
import type { ParentFeedback, TherapySessionResponse, TherapySessionStatus, SessionAttachmentResponse, SessionFeedbackAnswerInput, UserResponse } from '../../types'

// ── Session helpers ────────────────────────────────────────────────────────────

export function ScoreSparkline({ sessions }: { sessions: TherapySessionResponse[] }) {
  const scored = sessions
    .filter(s => s.status === 'COMPLETED' && s.performanceScore != null)
    .sort((a, b) => a.sessionNumber - b.sessionNumber)

  if (scored.length === 0) return null

  const W = 80
  const H = 24
  const barW = Math.min(8, (W - (scored.length - 1) * 2) / scored.length)
  const gap  = scored.length > 1 ? (W - barW * scored.length) / (scored.length - 1) : 0

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="flex-shrink-0">
      {scored.map((s, i) => {
        const score = s.performanceScore!
        const barH  = (score / 100) * (H - 2)
        const x     = i * (barW + gap)
        const y     = H - barH
        return (
          <rect
            key={s.id}
            x={x} y={y}
            width={barW} height={barH}
            rx={2}
            fill={scoreColor(score)}
            opacity={0.85}
          />
        )
      })}
    </svg>
  )
}

export function MiniDonut({ done, total }: { done: number; total: number }) {
  const r    = 18
  const circ = 2 * Math.PI * r
  const dash = total > 0 ? (done / total) * circ : 0
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" className="flex-shrink-0">
      <circle cx="22" cy="22" r={r} fill="none" strokeWidth="4.5" stroke={border.divider} />
      <circle
        cx="22" cy="22" r={r}
        fill="none" strokeWidth="4.5" strokeLinecap="round"
        strokeDasharray={`${dash} ${circ}`}
        transform="rotate(-90 22 22)"
        style={{ stroke: colors.status.success, transition: 'stroke-dasharray 0.35s ease' }}
      />
      <text x="22" y="27" textAnchor="middle" fontSize="9" fontWeight="700"
        style={{ fill: colors.text.primary, fontFamily: 'inherit' }}>
        {done}/{total}
      </text>
    </svg>
  )
}

function sessionRowIcon(status: string) {
  if (status === 'COMPLETED')
    return <CheckCircle2 size={14} className="flex-shrink-0" style={{ color: colors.status.success }} />
  if (status === 'CANCELLED' || status === 'NO_SHOW')
    return <XCircle size={14} className="flex-shrink-0" style={{ color: colors.status.danger }} />
  if (status === 'PENDING_RESCHEDULE')
    return <AlertTriangle size={14} className="flex-shrink-0" style={{ color: colors.status.warning }} />
  if (status === 'CANCELLATION_REQUESTED')
    return <XCircle size={14} className="flex-shrink-0" style={{ color: colors.status.danger }} />
  return <Circle size={14} className="flex-shrink-0" style={{ color: colors.text.dim }} />
}

function sessionRowStatusColor(status: string): string {
  if (status === 'COMPLETED')              return colors.status.success
  if (status === 'CANCELLED' || status === 'NO_SHOW') return colors.status.danger
  if (status === 'PENDING_RESCHEDULE')     return colors.status.warning
  if (status === 'CANCELLATION_REQUESTED') return colors.status.danger
  return colors.text.dim
}

function sessionRowStatusLabel(status: string): string {
  if (status === 'NO_SHOW')                 return 'No show'
  if (status === 'PENDING_RESCHEDULE')      return 'Rescheduling'
  if (status === 'CANCELLATION_REQUESTED')  return 'Cancel requested'
  return status.charAt(0) + status.slice(1).toLowerCase()
}

// ── SessionList (row-based, lazy-loaded per enrollment) ───────────────────────

export function SessionList({
  enrollmentId,
  canUpdate,
  canReschedule = false,
  canView = false,
  hidePayment = false,
  hideScore = false,
  canGiveFeedback = false,
  onOpenNotes,
}: {
  enrollmentId: string
  canUpdate: boolean
  /** Business Owner / Clinic Head / Office Admin can reschedule a session even
   *  though Office Admin can't touch its notes — a separate permission. */
  canReschedule?: boolean
  /** Can open a completed session's report read-only (e.g. a Parent) — never
   *  applies to an upcoming session, which has nothing to view yet. */
  canView?: boolean
  /** Therapists never see payment/charge info — hides the ad-hoc session's "Payment due"/"No charge" badge. */
  hidePayment?: boolean
  /** Parents don't see the session performance score (the % pill on a completed session, or the score trend). */
  hideScore?: boolean
  /** A parent can leave feedback on a completed session of their own child. */
  canGiveFeedback?: boolean
  onOpenNotes: (s: TherapySessionResponse) => void
}) {
  // Which months are expanded. null until the person toggles one — then only the current month is open.
  const [openMonths, setOpenMonths] = useState<Set<string> | null>(null)
  const [reschedulingSession, setReschedulingSession] = useState<TherapySessionResponse | null>(null)
  const [feedbackFor, setFeedbackFor] = useState<TherapySessionResponse | null>(null)
  const qc = useQueryClient()

  // The parent's own feedback on this plan, so a session shows "Feedback sent" and can be edited.
  const { data: myFeedback = [] } = useQuery({
    queryKey: ['parent-feedback', 'mine', enrollmentId],
    queryFn: () => parentFeedbackApi.mine(enrollmentId),
    enabled: canGiveFeedback,
    staleTime: 60 * 1000,
  })
  const feedbackBySession = new Map(myFeedback.map(f => [f.sessionId, f]))

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['sessions', 'enrollment', enrollmentId],
    queryFn: () => therapySessionsApi.byEnrollment(enrollmentId),
    staleTime: 60 * 1000,
  })

  if (isLoading) return (
    <div className="px-4 py-4 flex justify-center" style={{ borderTop: `1px solid ${border.divider}` }}>
      <div className="h-4 w-4 animate-spin rounded-full border-2"
        style={{ borderColor: `${colors.accent}30`, borderTopColor: colors.accent }} />
    </div>
  )

  // Sessions are shown month by month — each month keeps its own count and the previous months stay as history,
  // so a renewal never merges into one running total.
  const months = groupSessionsByMonth(sessions, todayStr())
  const currentMonth = months.find(m => m.state === 'current')
  const { completed, missed, total } = currentMonth ?? { completed: 0, missed: 0, total: 0 }
  const upcoming  = currentMonth?.open ?? 0
  const pct       = total > 0 ? Math.round((completed / total) * 100) : 0
  const isOpen    = (key: string) => (openMonths ?? new Set(currentMonth ? [currentMonth.key] : [])).has(key)
  const toggleMonth = (key: string) => {
    const next = new Set(openMonths ?? (currentMonth ? [currentMonth.key] : []))
    if (next.has(key)) next.delete(key); else next.add(key)
    setOpenMonths(next)
  }

  // A SCHEDULED session whose own end time has already passed — nobody marked it
  // done/missed or wrote it up yet. Based on end time, not start, so a session
  // still in progress isn't flagged as overdue.
  const isOverdue = (s: TherapySessionResponse) =>
    s.status === 'SCHEDULED' && isPastDateTime(s.sessionDate, s.endTime.slice(0, 5))
  const pendingNotesCount = sessions.filter(isOverdue).length

  const renderRows = (list: TherapySessionResponse[]) => (
    <div>
      {list.map((s, i) => {
            const hasNotes  = !!(s.feedback || s.progressReport || s.notes)
            const isCompletedRow = s.status !== 'SCHEDULED' && s.status !== 'PENDING_RESCHEDULE' && s.status !== 'CANCELLATION_REQUESTED'
            const clickable = canUpdate || (canView && isCompletedRow)
            return (
              <div
                key={s.id}
                onClick={() => clickable && onOpenNotes(s)}
                className="flex items-center gap-3 px-4 py-2.5 transition-colors"
                style={{
                  borderBottom: i < list.length - 1 ? `1px solid ${border.divider}` : 'none',
                  cursor: clickable ? 'pointer' : 'default',
                }}
                onMouseEnter={e => { if (clickable) (e.currentTarget as HTMLElement).style.background = surface.rowHover }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
              >
                {sessionRowIcon(s.status)}

                {/* Ad-hoc sessions sit outside the plan's numbered sequence (see the sort
                    comment above) — showing a number for them would imply a chronological
                    ordering promise the data doesn't have, so the "Ad-hoc" badge below
                    labels them instead. */}
                <span className="text-xs font-medium w-8 flex-shrink-0 tabular-nums"
                  style={{ color: colors.text.muted }}>
                  {!s.adHoc && `#${s.sessionNumber}`}
                </span>

                <span className="text-xs truncate" style={{ color: colors.text.muted }}>
                  {format(new Date(s.sessionDate + 'T00:00:00'), 'EEE d MMM')}
                  {s.startTime ? ` · ${formatTimeStr(s.startTime)}` : ''}
                </span>

                {/* An ad-hoc session sits outside the generated block, and how it is paid
                    for is a separate question from whether it happened. */}
                {s.adHoc && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                    style={paletteStyle('blue', 0.12, 0)}>
                    Ad-hoc
                  </span>
                )}
                {s.adHoc && !s.countsTowardPlan && !hidePayment && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                    style={s.requiresPayment
                      ? paletteStyle('amber', 0.14, 0)
                      : paletteStyle('green', 0.12, 0)}
                    title={s.requiresPayment
                      ? 'Extra session — the family is charged for this'
                      : 'Extra session — offered at no cost'}>
                    {s.requiresPayment ? 'Payment due' : 'No charge'}
                  </span>
                )}
                {s.awaitingPayment && !hidePayment && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                    style={paletteStyle('amber', 0.14, 0)}
                    title="Scheduled, but on hold until the plan's payment is completed">
                    Payment pending
                  </span>
                )}

                <span className="flex-1" />

                {canGiveFeedback && s.status === 'COMPLETED' && (
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); setFeedbackFor(s) }}
                    className="flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded-lg flex-shrink-0 transition-colors"
                    style={{ color: colors.accent }}
                    onMouseEnter={ev => (ev.currentTarget as HTMLElement).style.background = accentAlpha(0.10)}
                    onMouseLeave={ev => (ev.currentTarget as HTMLElement).style.background = 'transparent'}
                  >
                    <MessageSquare size={12} /> {feedbackBySession.has(s.id) ? 'Your feedback' : 'Feedback'}
                  </button>
                )}

                {isOverdue(s) ? (
                  <span className="flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                    style={{ background: warningAlpha(0.14), color: colors.status.warning }}
                    title="This session's time has passed and it hasn't been marked done — notes are pending">
                    <AlertTriangle size={10} /> Notes overdue
                  </span>
                ) : (
                  <span className="text-[12.65px] font-medium flex-shrink-0"
                    style={{ color: sessionRowStatusColor(s.status) }}>
                    {sessionRowStatusLabel(s.status)}
                  </span>
                )}

                {!hideScore && s.performanceScore != null && <ScorePill score={s.performanceScore} />}

                {hasNotes && (
                  <div className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: colors.accent }} />
                )}

                {canReschedule && s.status === 'SCHEDULED' && !s.awaitingPayment && (
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); setReschedulingSession(s) }}
                    className="flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded-lg flex-shrink-0 transition-colors"
                    style={{ color: colors.accent }}
                    onMouseEnter={ev => (ev.currentTarget as HTMLElement).style.background = accentAlpha(0.10)}
                    onMouseLeave={ev => (ev.currentTarget as HTMLElement).style.background = 'transparent'}
                  >
                    <CalendarClock size={12} /> Reschedule
                  </button>
                )}
              </div>
            )
      })}
    </div>
  )

  return (
    <div style={{ borderTop: `1px solid ${border.divider}` }}>
      {/* Stats header — the current month only */}
      <div className="flex items-center gap-3 px-4 py-3">
        <MiniDonut done={completed} total={total} />
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: colors.text.dim }}>
            {currentMonth ? `${currentMonth.label} · this month` : 'No sessions'}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mb-2">
            <span className="text-xs font-medium" style={{ color: colors.status.success }}>{completed} done</span>
            {missed > 0 && (
              <span className="text-xs font-medium" style={{ color: colors.status.danger }}>{missed} missed</span>
            )}
            <span className="text-xs" style={{ color: colors.text.dim }}>{upcoming} upcoming</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: surface.filterStrip }}>
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${pct}%`, background: colors.status.success }}
              />
            </div>
          </div>
        </div>
        {!hideScore && <ScoreSparkline sessions={sessions} />}
      </div>

      {pendingNotesCount > 0 && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded-lg px-3 py-2"
          style={{ background: warningAlpha(0.09) }}>
          <AlertTriangle size={13} className="flex-shrink-0" style={{ color: colors.status.warning }} />
          <p className="text-xs font-medium" style={{ color: colors.status.warning }}>
            {pendingNotesCount} session{pendingNotesCount !== 1 ? 's' : ''} past its scheduled time still {pendingNotesCount !== 1 ? 'need' : 'needs'} notes
          </p>
        </div>
      )}

      {/* Month-wise accordion — the current month is open, earlier months are inactive history */}
      {months.length === 0 ? (
        <div className="px-4 py-6 text-center" style={{ borderTop: `1px solid ${border.divider}` }}>
          <p className="text-xs" style={{ color: colors.text.dim }}>No sessions yet.</p>
        </div>
      ) : (
        <div>
          {months.map(m => {
            const expanded = isOpen(m.key)
            const inactive = m.state === 'past'
            const badge = m.state === 'current'
              ? { text: 'Current', style: { background: accentAlpha(0.12), color: colors.accent } }
              : m.state === 'future'
                ? { text: 'Upcoming', style: { background: surface.filterStrip, color: colors.text.muted } }
                : m.open > 0
                  ? { text: `${m.open} pending`, style: { background: warningAlpha(0.14), color: colors.status.warning } }
                  : { text: 'Completed', style: { background: surface.filterStrip, color: colors.text.dim } }
            return (
              <div key={m.key} style={{ borderTop: `1px solid ${border.divider}` }}>
                <button
                  type="button"
                  onClick={() => toggleMonth(m.key)}
                  aria-expanded={expanded}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors"
                  style={{ opacity: inactive && !expanded ? 0.75 : 1 }}
                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = surface.rowHover}
                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                >
                  <ChevronRight size={15} className="flex-shrink-0"
                    style={{ color: colors.text.muted, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s ease' }} />
                  <span className="text-sm font-semibold" style={{ color: inactive ? colors.text.muted : colors.text.heading }}>
                    {m.label}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0" style={badge.style}>
                    {badge.text}
                  </span>
                  <span className="flex-1" />
                  <span className="text-xs font-medium tabular-nums flex-shrink-0" style={{ color: colors.text.muted }}>
                    {m.completed}/{m.total} sessions
                  </span>
                </button>
                {expanded && (
                  <div style={{ borderTop: `1px solid ${border.divider}` }}>
                    {renderRows(m.sessions)}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {feedbackFor && (
        <ParentFeedbackModal
          session={feedbackFor}
          existing={feedbackBySession.get(feedbackFor.id)}
          enrollmentId={enrollmentId}
          onClose={() => setFeedbackFor(null)}
        />
      )}

      {reschedulingSession && (
        <RescheduleSessionModal
          session={reschedulingSession}
          onClose={() => setReschedulingSession(null)}
          onDone={() => {
            setReschedulingSession(null)
            qc.invalidateQueries({ queryKey: ['sessions', 'enrollment', enrollmentId] })
          }}
        />
      )}
    </div>
  )
}

// ── RescheduleSessionModal (shared with the Calendar page) ────────────────────

export function RescheduleSessionModal({
  session, onClose, onDone,
}: {
  session: TherapySessionResponse
  onClose: () => void
  onDone: () => void
}) {
  const [date, setDate]       = useState(session.sessionDate)
  const [time, setTime]       = useState(session.startTime.substring(0, 5))
  const [therapistId, setTherapistId] = useState('')
  const [reason, setReason]   = useState('')
  const [error, setError]     = useState('')

  const { data: therapists = [] } = useQuery({
    queryKey: ['therapists'],
    queryFn:  () => usersApi.listTherapists(),
  })

  const mut = useMutation({
    mutationFn: () => therapySessionsApi.reschedule(session.id, {
      newDate: date !== session.sessionDate ? date : undefined,
      newStartTime: time !== session.startTime.substring(0, 5) ? time : undefined,
      substituteTherapistId: therapistId || undefined,
      reason: reason.trim() || undefined,
    }),
    onSuccess: onDone,
    onError: (err: unknown) => setError(getApiError(err, 'Could not reschedule the session')),
  })

  const unchanged = date === session.sessionDate
    && time === session.startTime.substring(0, 5)
    && !therapistId

  return (
    <Modal open title="Reschedule session" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl px-3 py-2.5 text-sm"
          style={{ background: surface.rowHover, color: colors.text.muted }}>
          Currently{' '}
          <span style={{ color: colors.text.primary, fontWeight: 600 }}>
            {formatDateStr(session.sessionDate)}
            {' at '}{formatTimeStr(session.startTime)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="form-label">New date</label>
            <input type="date" value={date} min={todayStr()} onChange={e => setDate(e.target.value)}
              className="form-input w-full" />
          </div>
          <div>
            <TimePicker label="New time" value={time} onChange={setTime} />
          </div>
        </div>
        <p className="text-xs -mt-2" style={{ color: colors.text.dim }}>
          The session keeps its current length.
        </p>

        <Select
          label="Different therapist (optional)"
          value={therapistId}
          onChange={e => setTherapistId(e.target.value)}
          placeholder="Keep the current therapist"
          options={therapists
            .filter((t: UserResponse) => t.id !== session.therapistId)
            .map((t: UserResponse) => ({ value: t.id, label: `${t.firstName} ${t.lastName}` }))}
        />

        <Input
          label="Reason (optional)"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Therapist is at a conference that morning"
        />

        <p className="text-xs" style={{ color: colors.text.dim }}>
          The family and the therapist are emailed the new time. If you swap the therapist, the one
          coming off the session is told as well.
        </p>

        {error && <p className="form-error">{error}</p>}
      </div>

      <div className="flex gap-2 justify-end mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          loading={mut.isPending}
          onClick={() => {
            if (unchanged) { setError('Change the date, the time, or the therapist'); return }
            if (date < todayStr()) { setError('New date cannot be in the past'); return }
            if (isPastDateTime(date, time)) { setError('New time cannot be in the past'); return }
            setError('')
            mut.mutate()
          }}
        >
          Reschedule &amp; notify
        </Button>
      </div>
    </Modal>
  )
}

// ── SessionNotesModal ──────────────────────────────────────────────────────────

// ── Activity Log ──────────────────────────────────────────────────────────────
// Everything that happened to the session — marked completed, cancelled, rescheduled, a score
// given, notes saved or edited — each with its before → after values.

/** Accent colour for an entry's marker, by what kind of thing happened. */
function activityTone(type: string, summary: string): string {
  if (type === 'CANCELLATION_APPROVED' || summary.startsWith('Session cancelled') || summary.startsWith('Automatically cancelled')) return colors.status.danger
  if (summary.startsWith('Marked as completed')) return colors.status.success
  if (summary.startsWith('Marked as no show') || type === 'CANCELLATION_REQUESTED' || type === 'RESCHEDULE_REQUESTED') return colors.status.warning
  if (type === 'RESCHEDULED' || type === 'SESSION_CREATED') return colors.status.info
  return colors.accent
}

function SessionActivityPanel({ sessionId }: { sessionId: string }) {
  const { data: entries = [], isLoading } = useQuery({
    queryKey: ['session-activity', sessionId],
    queryFn: () => therapySessionsApi.activity(sessionId),
    // Always fresh: this opens right after saving notes or changing status in the same dialog.
    staleTime: 0,
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-10">
        <div className="h-5 w-5 animate-spin rounded-full border-2" style={{ borderColor: `${colors.accent}30`, borderTopColor: colors.accent }} />
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-center py-10" style={{ color: colors.text.dim }}>
        No activity recorded yet — status changes, scores and note edits will show up here.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {entries.map(e => (
        <div key={e.id} className="rounded-xl p-3 flex gap-3" style={{ border: border.card }}>
          <span className="mt-1.5 h-2 w-2 rounded-full flex-shrink-0" style={{ background: activityTone(e.type, e.summary) }} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{e.summary}</p>
              <p className="text-xs flex-shrink-0" style={{ color: colors.text.dim }}>{formatDateTimeStr(e.createdAt)}</p>
            </div>
            <p className="text-xs mt-0.5" style={{ color: colors.text.dim }}>by {e.actorName}</p>
            {e.changes.length > 0 && (
              <div className="mt-2 flex flex-col gap-1.5">
                {e.changes.map((c, i) => (
                  <div key={`${c.field}-${i}`} className="text-xs break-words whitespace-pre-wrap">
                    <span className="font-medium" style={{ color: colors.text.muted }}>{c.field}: </span>
                    {e.legacy ? (
                      <span style={{ color: colors.text.dim }}>was {c.from ?? '—'}</span>
                    ) : (
                      <>
                        <span style={{ color: colors.text.dim }}>{c.from ?? '—'}</span>
                        <span style={{ color: colors.text.dim }}> → </span>
                        <span style={{ color: colors.text.primary }}>{c.to ?? '—'}</span>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The Parent Feedback tab of the session details. What is listed was already filtered by the server for this viewer. */
function SessionParentFeedbackPanel({ session, enrollmentId, items, isAdminViewer, isParentViewer }: {
  session: TherapySessionResponse
  enrollmentId: string
  items: ParentFeedback[]
  isAdminViewer: boolean
  isParentViewer: boolean
}) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [editing, setEditing] = useState(false)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['parent-feedback'] })
    qc.invalidateQueries({ queryKey: ['dashboard', 'attention-counts'] })
  }
  const shareMut = useMutation({
    mutationFn: (id: string) => parentFeedbackApi.share(id),
    onSuccess: () => { toast('Shared with the therapist', 'success'); refresh() },
    onError: err => toast(getApiError(err, 'Could not share the feedback'), 'error'),
  })
  const readMut = useMutation({
    mutationFn: (id: string) => parentFeedbackApi.review(id),
    onSuccess: () => refresh(),
    onError: err => toast(getApiError(err, 'Could not update the feedback'), 'error'),
  })

  if (items.length === 0) {
    return (
      <div className="py-8 text-center space-y-3">
        <p className="text-sm" style={{ color: colors.text.dim }}>
          {isParentViewer ? "You haven't given feedback on this session yet." : 'No parent feedback on this session.'}
        </p>
        {isParentViewer && session.status === 'COMPLETED' && (
          <Button size="sm" onClick={() => setEditing(true)}>Give feedback</Button>
        )}
        {editing && <ParentFeedbackModal session={session} enrollmentId={enrollmentId} onClose={() => setEditing(false)} />}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {items.map(f => (
        <div key={f.id} className="rounded-xl p-3 flex flex-col gap-2" style={{ background: surface.filterStrip }}>
          <p className="text-sm whitespace-pre-wrap break-words" style={{ color: colors.text.primary }}>{f.message}</p>
          <p className="text-xs" style={{ color: colors.text.muted }}>
            {isParentViewer ? 'You' : `${f.parentFirstName} ${f.parentLastName}`} · {formatDateTimeStr(f.updatedAt)}
            {f.sharedWithTherapist && !isParentViewer ? ' · shared with the therapist' : ''}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {isParentViewer && (
              <button type="button" onClick={() => setEditing(true)}
                className="text-[11.5px] font-semibold px-2 py-1 rounded-md"
                style={{ background: accentAlpha(0.12), color: colors.accent }}>
                Edit feedback
              </button>
            )}
            {isAdminViewer && !f.sharedWithTherapist && (
              <button type="button" disabled={shareMut.isPending} onClick={() => shareMut.mutate(f.id)}
                className="text-[11.5px] font-semibold px-2 py-1 rounded-md disabled:opacity-50"
                style={{ background: accentAlpha(0.12), color: colors.accent }}>
                Share with therapist
              </button>
            )}
            {isAdminViewer && !f.reviewed && (
              <button type="button" disabled={readMut.isPending} onClick={() => readMut.mutate(f.id)}
                className="text-[11.5px] font-semibold px-2 py-1 rounded-md disabled:opacity-50"
                style={{ background: surface.card, color: colors.text.muted }}>
                Mark as read
              </button>
            )}
          </div>
          {editing && isParentViewer && (
            <ParentFeedbackModal session={session} existing={f} enrollmentId={enrollmentId} onClose={() => setEditing(false)} />
          )}
        </div>
      ))}
    </div>
  )
}

// ── MoveSessionModal — reopen a wrongly completed session on a later date ─────

function MoveSessionModal({ session, enrollmentId, onClose, onMoved }: {
  session: TherapySessionResponse
  enrollmentId: string
  onClose: () => void
  onMoved: () => void
}) {
  const qc = useQueryClient()
  const { toast } = useToast()
  // The day after the session's own date, and never in the past.
  const earliest = (() => {
    const next = format(addDays(parseISO(session.sessionDate), 1), 'yyyy-MM-dd')
    return next > todayStr() ? next : todayStr()
  })()
  const [date, setDate]     = useState('')
  const [time, setTime]     = useState(session.startTime.substring(0, 5))
  const [reason, setReason] = useState('')
  const [error, setError]   = useState('')

  const mut = useMutation({
    mutationFn: () => therapySessionsApi.moveCompleted(session.id, {
      newDate: date,
      newStartTime: time !== session.startTime.substring(0, 5) ? time : undefined,
      reason: reason.trim() || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sessions', 'enrollment', enrollmentId] })
      qc.invalidateQueries({ queryKey: ['enrollments'] })
      qc.invalidateQueries({ queryKey: ['therapy-sessions-cal'] })
      toast(`Session moved to ${formatDateStr(date)}`, 'success')
      onMoved()
    },
    onError: (err: unknown) => setError(getApiError(err, 'Could not move the session')),
  })

  return (
    <Modal open title="Move to a later date" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl px-3 py-2.5 text-sm" style={{ background: surface.rowHover, color: colors.text.muted }}>
          Session #{session.sessionNumber} was marked completed on{' '}
          <span style={{ color: colors.text.primary, fontWeight: 600 }}>
            {formatDateStr(session.sessionDate)} at {formatTimeStr(session.startTime)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="form-label">New date</label>
            <input type="date" value={date} min={earliest} onChange={e => setDate(e.target.value)} className="form-input w-full" />
          </div>
          <TimePicker label="Time" value={time} onChange={setTime} />
        </div>

        <Input
          label="Reason (optional)"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Marked completed by mistake — the session did not take place"
        />

        <p className="text-xs" style={{ color: colors.text.dim }}>
          This session is cancelled — its notes stay on it for the record — and a new, empty session #{session.sessionNumber}
          is created on the new date with the same therapist and length, on the same program and renewal.
        </p>

        {error && <p className="form-error">{error}</p>}
      </div>

      <div className="flex gap-2 justify-end mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          loading={mut.isPending}
          onClick={() => {
            if (!date) { setError('Pick the new date'); return }
            if (date < earliest) { setError('The new date must be after the session’s own date and not in the past'); return }
            setError('')
            mut.mutate()
          }}
        >
          Move session
        </Button>
      </div>
    </Modal>
  )
}

export function SessionNotesModal({
  session,
  canEdit: canEditProp,
  canDirectlyCancel,
  hideFeedback = false,
  enrollmentId,
  onClose,
  onReschedule,
  rescheduleLabel = 'Reschedule',
  rescheduleDisabled = false,
  cancellationRequested,
  onApproveCancellation,
  onRejectCancellation,
}: {
  session: TherapySessionResponse
  canEdit: boolean
  canDirectlyCancel: boolean
  /** Calendar-only, parents: shows the session exists but never its clinical write-up
   *  (score, rating, progress report, checklist, attachments, edit history). Takes
   *  precedence over canEdit — never editable when feedback itself isn't visible. */
  hideFeedback?: boolean
  enrollmentId: string
  onClose: () => void
  /** Calendar-only: renders a "Reschedule session" action when provided. */
  onReschedule?: () => void
  /** Wording and state for that action — a parent's is a request rather than a move. */
  rescheduleLabel?: string
  rescheduleDisabled?: boolean
  /** Calendar-only: renders the approve/reject block when true and handlers are provided. */
  cancellationRequested?: boolean
  onApproveCancellation?: () => void
  onRejectCancellation?: () => void
}) {
  const qc = useQueryClient()
  const { toast } = useToast()
  // "Case details" shortcut — hidden when this modal is already open on that case's own pages.
  const { pathname } = useLocation()
  const onThisCase = pathname.startsWith(ROUTES.patient(session.patientId))
  // A session already marked Completed / No Show / Cancelled opens read-only; whoever may edit it gets an explicit
  // Edit button to unlock the fields. `mayEdit` is the permission, `canEdit` is "the fields are unlocked right now".
  const mayEdit = canEditProp && !hideFeedback
  // Finished but still SCHEDULED — nobody has marked it done or written it up yet.
  const notesPending = session.status === 'SCHEDULED' && isPastDateTime(session.sessionDate, session.endTime.slice(0, 5))
  const isFinalised = session.status === 'COMPLETED' || session.status === 'NO_SHOW' || session.status === 'CANCELLED'
  const [editingNotes, setEditingNotes] = useState(false)
  const [movingSession, setMovingSession] = useState(false)
  const canEdit = mayEdit && (!isFinalised || editingNotes)

  const parsedRating = session.feedback ? parseInt(session.feedback, 10) : NaN
  const [rating, setRating]                 = useState(Number.isNaN(parsedRating) ? 0 : parsedRating)
  const [progressReport, setProgressReport] = useState(session.progressReport ?? '')
  const [score, setScore]                   = useState<number | null>(session.performanceScore ?? null)
  const [pendingAction, setPendingAction]   = useState<TherapySessionStatus | 'REQUEST_CANCEL' | null>(null)
  // A cancellation request must say why — the approver reads it before deciding.
  const [cancelReason, setCancelReason]     = useState('')
  // A parent never sees the clinical write-up, so their only tab is their own feedback.
  const [notesTab, setNotesTab]             = useState<'notes' | 'history' | 'parent-feedback'>(hideFeedback ? 'parent-feedback' : 'notes')
  const { activeRole } = useAuth()
  const isAdminViewer  = activeRole === 'CLINIC_HEAD' || activeRole === 'BUSINESS_OWNER' || activeRole === 'OFFICE_ADMIN'
  const isParentViewer = activeRole === 'PARENT'
  // Admin roles can undo a wrongly completed session by moving it to a later date (it is cancelled, a new one created).
  const canMoveSession = session.status === 'COMPLETED' && !hideFeedback && isAdminViewer

  // Parent feedback on this session — the server returns only what this viewer may see (admin roles: all; the
  // therapist: what was shared with them; a parent: their own).
  const { data: parentFeedback = [] } = useQuery({
    queryKey: ['parent-feedback', 'session', session.id],
    queryFn: () => parentFeedbackApi.forSession(session.id),
    enabled: session.status === 'COMPLETED',
    staleTime: 30 * 1000,
    retry: false,
  })
  const showFeedbackTab = session.status === 'COMPLETED' && (isAdminViewer || isParentViewer || parentFeedback.length > 0)

  const { data: attachments = [], isLoading: attLoading } = useQuery({
    queryKey: ['session-attachments', session.id],
    queryFn: () => therapySessionsApi.listAttachments(session.id),
    enabled: !hideFeedback,
  })

  const { data: feedback, isLoading: feedbackLoading } = useQuery({
    queryKey: ['session-feedback', session.id],
    queryFn: () => therapySessionsApi.getFeedback(session.id),
    enabled: !hideFeedback,
  })

  const [checklistAnswers, setChecklistAnswers] = useState<Map<string, string[]>>(new Map())
  const [checklistNotes, setChecklistNotes]     = useState('')
  const [checklistLoaded, setChecklistLoaded]   = useState(false)
  const [checklistSearch, setChecklistSearch]   = useState('')
  const [detailedOpen, setDetailedOpen]         = useState(true)
  const [checklistEditing, setChecklistEditing] = useState(false)

  useEffect(() => {
    if (feedback && !checklistLoaded) {
      setChecklistAnswers(new Map(feedback.answers.map(a => [a.questionId, a.selectedOptionIds])))
      setChecklistNotes(feedback.checklistNotes ?? '')
      setChecklistLoaded(true)
    }
  }, [feedback, checklistLoaded])

  const toggleChecklistOption = (questionId: string, optionId: string) => {
    setChecklistAnswers(prev => {
      const next = new Map(prev)
      const current = next.get(questionId) ?? []
      next.set(questionId, current.includes(optionId)
        ? current.filter(id => id !== optionId)
        : [...current, optionId])
      return next
    })
  }

  // Once a checklist has been saved it is shown as just the chosen options, with an Edit button —
  // the full list of boxes only comes back when the therapist chooses to change it.
  const hasSavedChecklist = !!feedback && (
    feedback.answers.some(a => a.selectedOptionIds.length > 0) || !!feedback.checklistNotes?.trim()
  )
  const showChecklistSummary = hasSavedChecklist && !checklistEditing

  const cancelChecklistEdit = () => {
    if (feedback) {
      setChecklistAnswers(new Map(feedback.answers.map(a => [a.questionId, a.selectedOptionIds])))
      setChecklistNotes(feedback.checklistNotes ?? '')
    }
    setChecklistSearch('')
    setChecklistEditing(false)
  }

  const startEditingNotes = () => {
    setEditingNotes(true)
    setChecklistEditing(true)   // the saved checklist opens as the full form, not its summary
  }
  const cancelEditingNotes = () => {
    setRating(Number.isNaN(parsedRating) ? 0 : parsedRating)
    setProgressReport(session.progressReport ?? '')
    setScore(session.performanceScore ?? null)
    cancelChecklistEdit()
    setEditingNotes(false)
  }

  const saveMut = useMutation({
    mutationFn: async () => {
      if (pendingAction === 'REQUEST_CANCEL') {
        await therapySessionsApi.requestCancellation(session.id, cancelReason.trim())
      } else if (pendingAction) {
        await therapySessionsApi.updateStatus(session.id, { status: pendingAction })
      }
      if (feedback && feedback.template.length > 0) {
        const answers: SessionFeedbackAnswerInput[] = feedback.template.map(q => ({
          questionId: q.id,
          selectedOptionIds: checklistAnswers.get(q.id) ?? [],
        }))
        await therapySessionsApi.updateFeedback(session.id, { answers, checklistNotes })
      }
      return therapySessionsApi.updateNotes(session.id, {
        feedback: rating > 0 ? String(rating) : undefined,
        progressReport,
        ...(score !== null ? { performanceScore: score } : {}),
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sessions', 'enrollment', enrollmentId] })
      qc.invalidateQueries({ queryKey: ['enrollments'] })
      qc.invalidateQueries({ queryKey: ['session-feedback', session.id] })
      // This modal is also opened from the Calendar page (SessionEventModal), which fetches
      // its own event list under a different key — without this, a save here leaves the
      // calendar showing the pre-save status/notes until something else happens to invalidate it.
      qc.invalidateQueries({ queryKey: ['therapy-sessions-cal'] })
      toast(pendingAction === 'REQUEST_CANCEL' ? 'Cancellation request sent' : 'Session updated', 'success')
      onClose()
    },
  })

  const [attachmentError, setAttachmentError] = useState<string | null>(null)

  const uploadMut = useMutation({
    mutationFn: (file: File) => therapySessionsApi.uploadAttachment(session.id, file),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['session-attachments', session.id] }); setAttachmentError(null) },
    onError: (err) => setAttachmentError(getApiError(err, 'Upload failed')),
  })

  const deleteMut = useMutation({
    mutationFn: (attachmentId: string) => therapySessionsApi.deleteAttachment(session.id, attachmentId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['session-attachments', session.id] }); setAttachmentError(null) },
    onError: (err) => setAttachmentError(getApiError(err, 'Delete failed')),
  })

  const handleFiles = (files: FileList | null) => {
    if (!files) return
    Array.from(files).forEach(f => uploadMut.mutate(f))
  }

  // A session being marked No Show, or cancelled/requested-for-cancellation, never
  // happened — there's no performance to score or rate, so those two fields stay optional.
  const skipRequiredFields = pendingAction === 'NO_SHOW' || pendingAction === 'CANCELLED' || pendingAction === 'REQUEST_CANCEL'
  // Performance Score and Rating are the two fields every other session write-up must carry;
  // the checklist below them is optional, additional detail.
  const fieldsRequired  = canEdit && !skipRequiredFields
  const missingRequired = fieldsRequired && (score === null || rating === 0)

  // Filters the checklist as the therapist types: a header match keeps all its options,
  // otherwise only options whose own text matches are kept (header stays for context).
  const checklistSearchTerm = checklistSearch.trim().toLowerCase()
  const answeredCount = feedback
    ? feedback.template.filter(q => (checklistAnswers.get(q.id) ?? []).length > 0).length
    : 0
  const visibleTemplate = feedback && checklistSearchTerm
    ? feedback.template
        .map(q => {
          const headerMatches = q.questionText.toLowerCase().includes(checklistSearchTerm)
          return {
            ...q,
            options: headerMatches ? q.options : q.options.filter(o => o.optionText.toLowerCase().includes(checklistSearchTerm)),
          }
        })
        .filter(q => q.options.length > 0)
    : feedback?.template ?? []

  return (
    <Modal
      open
      title={session.adHoc ? 'Ad-hoc Session Notes' : `Session #${session.sessionNumber} Notes`}
      onClose={onClose}
      size="lg"
      variant="side"
      headerActions={onReschedule && session.status === 'SCHEDULED' ? (
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onReschedule}
            disabled={rescheduleDisabled}
            className="flex items-center gap-1 text-[11.5px] font-medium px-2 py-1.5 rounded-lg flex-shrink-0 transition-colors disabled:opacity-50"
            style={{ color: colors.accent }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.10)}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
          >
            <CalendarClock size={12} /> {rescheduleLabel}
          </button>
        </div>
      ) : undefined}
    >
      {/* Session info strip */}
      <div className="flex items-center gap-3 mb-5 p-3 rounded-xl" style={{ background: accentAlpha(0.05) }}>
        <div className="flex-1">
          <p className="text-sm font-semibold" style={{ color: colors.text.heading }}>{session.sessionDate}</p>
          <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
            {formatTimeStr(session.startTime)} · {session.programName}
          </p>
          <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
            {session.patientFirstName} {session.patientLastName} · {session.therapistFirstName} {session.therapistLastName}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className="text-[11.5px] px-2 py-1 rounded-full font-medium"
            style={
              session.status === 'COMPLETED' ? paletteStyle('teal', 0.12, 0)
              : session.status === 'CANCELLED' || session.status === 'NO_SHOW' || session.status === 'CANCELLATION_REQUESTED' ? paletteStyle('red', 0.12, 0)
              : notesPending ? paletteStyle('amber', 0.14, 0)
              : paletteStyle('blue', 0.10, 0)
            }>
            {notesPending ? 'NOTES PENDING' : session.status.replace('_', ' ')}
          </span>
          {!onThisCase && (
            <Link
              to={ROUTES.patient(session.patientId)}
              onClick={onClose}
              className="inline-flex items-center gap-1 text-xs font-medium transition-colors"
              style={{ color: colors.accent }}
            >
              <ExternalLink size={12} /> Case details
            </Link>
          )}
        </div>
        {session.awaitingPayment && (
          <span className="text-[11.5px] px-2 py-1 rounded-full font-medium" style={paletteStyle('amber', 0.14, 0)}>
            Payment pending
          </span>
        )}
      </div>

      {/* Notes / Activity Log tabs are hidden when the write-up is off-limits to this viewer (a parent); the Parent
          Feedback tab shows for whoever may see feedback on this session. */}
      {(!hideFeedback || showFeedbackTab) && (
        <div className="flex gap-0 border-b mb-4" style={{ borderColor: border.divider }}>
          {([
            ...(!hideFeedback ? [
              { key: 'notes' as const,   label: 'Notes', icon: undefined },
              { key: 'history' as const, label: 'Activity Log', icon: <History size={13} /> },
            ] : []),
            ...(showFeedbackTab ? [{ key: 'parent-feedback' as const, label: isParentViewer ? 'Your Feedback' : 'Parent Feedback', icon: <MessageSquare size={13} /> }] : []),
          ]).map(t => (
            <button
              key={t.key}
              type="button"
              onClick={() => setNotesTab(t.key)}
              className="flex-shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-medium -mb-px transition-colors"
              style={notesTab === t.key ? styles.tabActive : styles.tabInactive}
            >
              {t.icon}{t.label}
            </button>
          ))}
        </div>
      )}

      {hideFeedback && !showFeedbackTab && (
        <p className="text-sm text-center py-10" style={{ color: colors.text.dim }}>
          Feedback for this session isn't shown here.
        </p>
      )}

      {showFeedbackTab && notesTab === 'parent-feedback' && (
        <SessionParentFeedbackPanel
          session={session}
          enrollmentId={enrollmentId}
          items={parentFeedback}
          isAdminViewer={isAdminViewer}
          isParentViewer={isParentViewer}
        />
      )}

      {!hideFeedback && notesTab === 'history' && <SessionActivityPanel sessionId={session.id} />}

      {!hideFeedback && notesTab === 'notes' && (
      <div className="flex flex-col gap-4">
        {/* Finalised sessions are read-only until Edit is pressed */}
        {isFinalised && (mayEdit || canMoveSession) && (
          <div className="flex justify-end items-center gap-2 -mb-2">
            {canMoveSession && !editingNotes && (
              <button
                type="button"
                onClick={() => setMovingSession(true)}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                style={{ color: colors.text.muted, background: accentAlpha(0.06) }}
                title="Marked completed by mistake? Cancel it and reopen it on a later date"
              >
                <CalendarClock size={12} /> Move to a later date
              </button>
            )}
            {!mayEdit ? null : editingNotes ? (
              <button
                type="button"
                onClick={cancelEditingNotes}
                className="text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                style={{ color: colors.text.muted, background: accentAlpha(0.06) }}
              >
                Cancel editing
              </button>
            ) : (
              <button
                type="button"
                onClick={startEditingNotes}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                style={{ color: colors.accent, background: accentAlpha(0.08) }}
              >
                <Pencil size={12} /> Edit
              </button>
            )}
          </div>
        )}

        {/* Performance Score */}
        <PerformanceScoreSlider value={score} onChange={setScore} disabled={!canEdit} required={fieldsRequired} />

        {/* Rating */}
        <div>
          <label className="form-label">
            Rating{fieldsRequired && <span style={{ color: colors.status.danger }}> *</span>}
          </label>
          <div className="flex items-center gap-2">
            <StarRating value={rating} onChange={canEdit ? setRating : undefined} readOnly={!canEdit} />
            {!canEdit && rating === 0 && (
              <span className="text-xs" style={{ color: colors.text.dim }}>Not rated</span>
            )}
          </div>
        </div>

        {missingRequired && (
          <p className="text-xs" style={{ color: colors.status.danger }}>
            Performance Score and Rating are required.
          </p>
        )}

        {/* Progress Report */}
        <div>
          <label className="form-label">Progress Report</label>
          <textarea
            className="form-input w-full resize-none"
            rows={3}
            placeholder={canEdit ? 'Describe patient progress…' : 'No progress report recorded'}
            value={progressReport}
            onChange={e => setProgressReport(e.target.value)}
            readOnly={!canEdit}
          />
        </div>

        {/* Additional Feedback — the checklist, additional to Performance Score/Rating above;
            only shown when the session's program has a template configured. Open by default and
            styled as a highlighted card so it isn't mistaken for optional fine print. */}
        {!feedbackLoading && feedback && feedback.template.length > 0 && (
          <div className="rounded-xl overflow-hidden"
            style={{ border: `1.5px solid ${accentAlpha(0.45)}`, background: accentAlpha(0.04) }}>
            <button
              type="button"
              onClick={() => setDetailedOpen(o => !o)}
              aria-expanded={detailedOpen}
              className="w-full flex items-center justify-between gap-2 px-3 py-3 text-sm font-semibold transition-colors"
              style={{ color: colors.text.heading, background: accentAlpha(detailedOpen ? 0.10 : 0.08) }}
            >
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left">
                <ListChecks size={16} style={{ color: colors.accent, flexShrink: 0 }} />
                Additional Feedback
                <span className="text-xs font-normal" style={{ color: colors.text.muted }}>
                  ({feedback.template.length} question{feedback.template.length !== 1 ? 's' : ''}
                  {' · '}{answeredCount} answered)
                </span>
              </span>
              <ChevronRight
                size={16}
                style={{
                  transform: detailedOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease',
                  flexShrink: 0,
                  color: colors.accent,
                }}
              />
            </button>

            {detailedOpen && (
              <div className="flex flex-col gap-4 px-3 pb-3 pt-1" style={{ borderTop: `1px solid ${border.divider}` }}>
                {showChecklistSummary ? (
                  <>
                    {canEdit && !isFinalised && (
                      <div className="flex justify-end mt-2">
                        <button
                          type="button"
                          onClick={() => setChecklistEditing(true)}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                          style={{ color: colors.accent, background: accentAlpha(0.08) }}
                        >
                          <Pencil size={12} /> Edit
                        </button>
                      </div>
                    )}
                    {feedback.template
                      .map(q => ({ q, picked: q.options.filter(o => (checklistAnswers.get(q.id) ?? []).includes(o.id)) }))
                      .filter(x => x.picked.length > 0)
                      .map(({ q, picked }) => (
                        <div key={q.id}>
                          <p className="text-sm font-semibold mb-2" style={{ color: colors.text.primary }}>{q.questionText}</p>
                          <div className="flex flex-col gap-1.5 pl-1">
                            {picked.map(o => (
                              <p key={o.id} className="flex items-center gap-2 text-sm" style={{ color: colors.text.muted }}>
                                <Check size={14} className="flex-shrink-0" style={{ color: colors.accent }} />
                                {o.optionText}
                              </p>
                            ))}
                          </div>
                        </div>
                      ))}
                    {checklistNotes.trim() && (
                      <div>
                        <p className="form-label">Additional Notes</p>
                        <p className="text-sm whitespace-pre-wrap" style={{ color: colors.text.muted }}>{checklistNotes}</p>
                      </div>
                    )}
                  </>
                ) : (<>
                {hasSavedChecklist && canEdit && !isFinalised && (
                  <div className="flex justify-end mt-2">
                    <button
                      type="button"
                      onClick={cancelChecklistEdit}
                      className="text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                      style={{ color: colors.text.muted, background: accentAlpha(0.06) }}
                    >
                      Cancel editing
                    </button>
                  </div>
                )}
                <div className="relative mt-2">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: colors.text.dim }} />
                  <input
                    value={checklistSearch}
                    onChange={e => setChecklistSearch(e.target.value)}
                    placeholder="Search checklist…"
                    className="form-input w-full pl-8"
                  />
                </div>

                {visibleTemplate.length === 0 ? (
                  <p className="text-xs text-center py-3" style={{ color: colors.text.dim }}>No matching items</p>
                ) : visibleTemplate.map(question => (
                  <div key={question.id}>
                    <p className="text-sm font-semibold mb-2" style={{ color: colors.text.primary }}>
                      {question.questionText}
                    </p>
                    <div className="flex flex-col gap-1.5 pl-1">
                      {question.options.map(option => {
                        const checked = (checklistAnswers.get(question.id) ?? []).includes(option.id)
                        return (
                          <label key={option.id} className="flex items-center gap-2 text-sm"
                            style={{ color: colors.text.muted, cursor: canEdit ? 'pointer' : 'default' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canEdit}
                              onChange={() => toggleChecklistOption(question.id, option.id)}
                            />
                            {option.optionText}
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ))}
                <div>
                  <label className="form-label">Additional Notes</label>
                  <textarea
                    className="form-input w-full resize-none"
                    rows={2}
                    placeholder={canEdit ? 'Anything else worth noting…' : 'No additional notes'}
                    value={checklistNotes}
                    onChange={e => setChecklistNotes(e.target.value)}
                    readOnly={!canEdit}
                  />
                </div>
                </>)}
              </div>
            )}
          </div>
        )}

        {/* Attachments */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <label className="form-label mb-0">Attachments</label>
            {canEdit && (
              <label className="cursor-pointer flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                style={{ color: colors.accent, background: accentAlpha(0.08) }}>
                {uploadMut.isPending
                  ? <div className="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" />
                  : <Upload size={12} />}
                Upload
                <input
                  type="file"
                  accept="image/*,video/*,.pdf,.doc,.docx"
                  multiple
                  className="hidden"
                  onChange={e => handleFiles(e.target.files)}
                />
              </label>
            )}
          </div>

          {attachmentError && <p className="form-error mb-2">{attachmentError}</p>}

          {attLoading ? (
            <div className="flex justify-center py-6">
              <div className="h-5 w-5 animate-spin rounded-full border-2" style={{ borderColor: `${colors.accent}30`, borderTopColor: colors.accent }} />
            </div>
          ) : attachments.length === 0 ? (
            <p className="text-xs text-center py-5" style={{ color: colors.text.dim }}>No attachments yet</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {attachments.map((att: SessionAttachmentResponse) => (
                <div key={att.id} className="relative rounded-xl overflow-hidden" style={{ border: border.card, transform: 'translateZ(0)' }}>
                  {att.contentType?.startsWith('image/') ? (
                    <button type="button" onClick={() => viewFile(att.fileUrl)} className="block w-full">
                      <img src={att.fileUrl} alt={att.fileName} className="w-full h-24 object-cover" />
                    </button>
                  ) : (
                    <button type="button" onClick={() => viewFile(att.fileUrl)}
                      className="w-full h-24 flex flex-col items-center justify-center gap-1.5 transition-colors"
                      style={{ background: accentAlpha(0.04) }}>
                      <FileText size={20} style={{ color: colors.accent }} />
                      <p className="text-[11.5px] truncate px-2 w-full text-center" style={{ color: colors.text.muted }}>{att.fileName}</p>
                    </button>
                  )}
                  {canEdit && (
                    <button
                      onClick={() => deleteMut.mutate(att.id)}
                      className="absolute top-1 right-1 p-1 rounded-full"
                      style={{ background: 'rgba(0,0,0,0.55)', color: '#fff' }}
                      title="Delete attachment"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Footer */}
      <div className="mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        {notesTab === 'notes' && canEdit && session.status === 'SCHEDULED' && (
          <div className="mb-4">
            <p className="form-label">Mark session as</p>
            <div className="flex gap-2">
              {([
                { value: 'COMPLETED' as TherapySessionStatus, label: 'Completed', color: colors.status.success, alpha: successAlpha },
                { value: 'NO_SHOW'   as TherapySessionStatus, label: 'No Show',   color: colors.status.warning, alpha: warningAlpha },
                ...(canDirectlyCancel
                  ? [{ value: 'CANCELLED' as TherapySessionStatus, label: 'Cancelled', color: colors.status.danger, alpha: dangerAlpha }]
                  : [{ value: 'REQUEST_CANCEL' as const, label: 'Request Cancel', color: colors.status.danger, alpha: dangerAlpha }]),
              ]).map(opt => {
                const disabled = opt.value === 'COMPLETED' && (score === null || rating === 0)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={disabled}
                    onClick={() => setPendingAction(opt.value)}
                    className="flex-1 text-xs font-semibold py-2 rounded-xl border transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: opt.alpha(0.12), color: opt.color, border: `1px solid ${opt.alpha(0.35)}` }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            {score === null || rating === 0 ? (
              <p className="text-xs mt-2" style={{ color: colors.text.dim }}>
                Performance Score and Rating are required before marking Completed.
              </p>
            ) : null}
          </div>
        )}

        {/* Calendar-only: admin approve/reject a pending cancellation */}
        {cancellationRequested && onApproveCancellation && onRejectCancellation && (
          <div className="mb-4">
            <p className="form-label" style={{ color: colors.status.danger }}>Cancellation requested</p>
            <p className="text-xs mb-2" style={{ color: colors.text.muted }}>
              {session.cancellationReason ? <>Reason: {session.cancellationReason}</> : 'No reason was given with this request.'}
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={onApproveCancellation}
                className="text-sm font-medium px-3 py-2 rounded-xl text-left"
                style={{ background: dangerAlpha(0.10), color: colors.status.danger }}>
                Approve — Cancel session
              </button>
              <button
                onClick={onRejectCancellation}
                className="text-sm font-medium px-3 py-2 rounded-xl text-left"
                style={{ background: successAlpha(0.10), color: colors.status.success }}>
                Reject — Keep scheduled
              </button>
            </div>
          </div>
        )}

        {/* Once a status confirmation is pending, its own dialog below owns this error banner —
            showing it here too would duplicate it. */}
        {notesTab === 'notes' && saveMut.isError && !pendingAction && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm mb-3"
            style={{ background: dangerAlpha(0.08), border: `1px solid ${dangerAlpha(0.2)}` }}>
            <AlertTriangle size={14} style={{ color: colors.status.danger, flexShrink: 0, marginTop: 1 }} />
            <span style={{ color: colors.text.primary }}>
              {getApiError(saveMut.error, 'Failed to save. Nothing was changed — please try again.')}
            </span>
          </div>
        )}

        {/* Scheduled sessions are finished entirely through "Mark session as" + its confirmation
            below — no separate Close/Save. Everything else (History tab, a non-editable session,
            or one already Completed/No Show/Cancelled) keeps the plain Close/Save footer. */}
        {!(notesTab === 'notes' && canEdit && session.status === 'SCHEDULED') && (
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={onClose}>Close</Button>
            {notesTab === 'notes' && canEdit && (
              <Button variant="primary" loading={saveMut.isPending} disabled={missingRequired} onClick={() => saveMut.mutate()}>
                Save
              </Button>
            )}
          </div>
        )}
      </div>

      {movingSession && (
        <MoveSessionModal
          session={session}
          enrollmentId={enrollmentId}
          onClose={() => setMovingSession(false)}
          onMoved={() => { setMovingSession(false); onClose() }}
        />
      )}

      {pendingAction && (
        <Modal open title="Confirm" onClose={() => setPendingAction(null)} size="sm">
          <p className="text-sm" style={{ color: colors.text.primary }}>
            {pendingAction === 'REQUEST_CANCEL'
              ? 'Send a cancellation request for this session?'
              : `Mark this session as ${pendingAction.replace('_', ' ').toLowerCase()}?`}
          </p>
          {pendingAction === 'REQUEST_CANCEL' && (
            <div className="mt-3">
              <label className="form-label">Reason for cancelling <span style={{ color: colors.status.danger }}>*</span></label>
              <textarea
                className="form-input w-full"
                rows={3}
                maxLength={500}
                autoFocus
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="Why does this session need to be cancelled?"
              />
            </div>
          )}
          {saveMut.isError && (
            <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm mt-3"
              style={{ background: dangerAlpha(0.08), border: `1px solid ${dangerAlpha(0.2)}` }}>
              <AlertTriangle size={14} style={{ color: colors.status.danger, flexShrink: 0, marginTop: 1 }} />
              <span style={{ color: colors.text.primary }}>
                {getApiError(saveMut.error, 'Failed to save. Nothing was changed — please try again.')}
              </span>
            </div>
          )}
          <div className="flex gap-2 justify-end mt-4">
            <Button variant="ghost" onClick={() => setPendingAction(null)}>Cancel</Button>
            <Button variant="primary" loading={saveMut.isPending}
              disabled={pendingAction === 'REQUEST_CANCEL' && cancelReason.trim() === ''}
              onClick={() => saveMut.mutate()}>
              Confirm
            </Button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}
