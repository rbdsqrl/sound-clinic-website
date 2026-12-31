import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom'
import { Phone, Mail, Clock, CalendarDays, Trash2, UserCheck, ArrowLeft, ChevronLeft, ChevronRight, AlertCircle, XCircle, Pencil, Users } from 'lucide-react'
import { format, parseISO, addDays, differenceInCalendarDays } from 'date-fns'
import { inquiriesApi } from '../../api/inquiries'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { BackLink } from '../../components/shared/BackLink'
import { roleLabel } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageLoader } from '../../components/ui/Spinner'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { formatDateTimeStr } from '../../lib/format'
import { ROUTES } from '../../lib/routes'
import { useAuth } from '../../contexts/AuthContext'
import { colors, border, surface, styles, accentAlpha, dangerAlpha, paletteStyle, borderAlpha } from '../../theme'
import type { InquiryResponse, InquiryStatus, InquiryLogType, CreateInquiryLogRequest, InquiryLostReason, PreferredTime } from '../../types'
import { LOST_REASONS, LOST_REASON_LABEL, isLostStatus, isOpen } from './inquiryMeta'
import { MiniCalendar } from './MiniCalendar'
import { TIME_SLOTS } from './timeSlots'
import { STATUS_META, LOG_META, MANUAL_LOG_TYPES, PREFERRED_TIME_LABEL, ActivityTimeline, ConvertModal } from './InquiriesPage'

function InquiryDetail({ inquiry }: { inquiry: InquiryResponse }) {
  const qc        = useQueryClient()
  const navigate  = useNavigate()
  const { toast } = useToast()
  const { user }  = useAuth()

  const canConvert = user
    && ['BUSINESS_OWNER', 'CLINIC_HEAD'].includes(user.role)
    && inquiry.status !== 'CONVERTED'

  const [status,       setStatus]       = useState<InquiryStatus>(inquiry.status)
  const [adminNotes,   setAdminNotes]   = useState(inquiry.adminNotes ?? '')
  const [logType,      setLogType]      = useState<InquiryLogType>('CALL')
  const [logNote,      setLogNote]      = useState('')
  const [showCalendar, setShowCalendar] = useState(false)
  const [selectedDate, setSelectedDate] = useState<Date | null>(
    inquiry.appointmentDate ? parseISO(inquiry.appointmentDate) : null
  )
  const [selectedTime, setSelectedTime] = useState<string | null>(null)
  const [apptNotes,    setApptNotes]    = useState(inquiry.appointmentNotes ?? '')
  const [showConvert,  setShowConvert]  = useState(false)
  const [formError,    setFormError]    = useState<string | null>(null)
  const [lostReason,   setLostReason]   = useState<InquiryLostReason | ''>(inquiry.lostReason ?? '')
  const [editing,      setEditing]      = useState(false)
  const [draft,        setDraft]        = useState({
    name: inquiry.name, phone: inquiry.phone, email: inquiry.email ?? '',
    reason: inquiry.reason ?? '', preferredTime: (inquiry.preferredTime ?? '') as PreferredTime | '',
  })

  const { data: logs = [] } = useQuery({
    queryKey: ['inquiry-logs', inquiry.id],
    queryFn: () => inquiriesApi.getLogs(inquiry.id),
  })

  const { data: assignees = [] } = useQuery({
    queryKey: ['inquiry-assignees'],
    queryFn: () => inquiriesApi.getAssignees(),
  })

  const { data: matches } = useQuery({
    queryKey: ['inquiry-matches', inquiry.id, inquiry.phone, inquiry.email],
    queryFn: () => inquiriesApi.getMatches(inquiry.id),
  })

  const updateMutation = useMutation({
    mutationFn: (data: Parameters<typeof inquiriesApi.update>[1]) =>
      inquiriesApi.update(inquiry.id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inquiries'] })
      qc.invalidateQueries({ queryKey: ['inquiry', inquiry.id] })
      qc.invalidateQueries({ queryKey: ['inquiries-analytics'] })
      qc.invalidateQueries({ queryKey: ['inquiry-logs', inquiry.id] })
      toast('Saved', 'success')
      setFormError(null)
    },
    onError: (err) => setFormError(getApiError(err, 'Save failed')),
  })

  const addLogMutation = useMutation({
    mutationFn: (data: CreateInquiryLogRequest) => inquiriesApi.addLog(inquiry.id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inquiry-logs', inquiry.id] })
      qc.invalidateQueries({ queryKey: ['inquiries'] })
      setLogNote('')
      toast('Activity logged', 'success')
      setFormError(null)
    },
    onError: (err) => setFormError(getApiError(err, 'Failed to log activity')),
  })

  function handleSave() {
    setFormError(null)
    updateMutation.mutate({
      status, adminNotes: adminNotes || undefined,
      lostReason: isLostStatus(status) && lostReason ? lostReason : undefined,
    })
  }

  function saveContact() {
    if (!draft.name.trim() || !draft.phone.trim()) { setFormError('Name and phone are required'); return }
    setFormError(null)
    updateMutation.mutate({
      name: draft.name, phone: draft.phone, email: draft.email, reason: draft.reason,
      preferredTime: draft.preferredTime || undefined,
    }, { onSuccess: () => setEditing(false) })
  }

  const assignee = assignees.find(a => a.id === inquiry.assignedTo)
  const lastContact = logs
    .filter(l => ['CALL', 'EMAIL', 'WHATSAPP'].includes(l.logType))
    .map(l => l.createdAt).sort().pop()
  const sinceDays = (iso: string) => Math.max(0, differenceInCalendarDays(new Date(), parseISO(iso)))
  const ago = (d: number) => d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`
  const staleDays = sinceDays(lastContact ?? inquiry.createdAt)
  const stalePalette = !isOpen(inquiry) ? null : staleDays >= 5 ? 'red' : staleDays >= 2 ? 'yellow' : 'slate'
  const followUpQuick = [
    { label: 'Tomorrow', days: 1 }, { label: 'In 3 days', days: 3 }, { label: 'Next week', days: 7 },
  ]

  function handleScheduleAppointment() {
    if (!selectedDate || !selectedTime) return
    setFormError(null)
    const dateStr = format(selectedDate, 'yyyy-MM-dd')
    const iso = new Date(`${dateStr}T${selectedTime}:00`).toISOString()
    updateMutation.mutate({ appointmentDate: iso, appointmentNotes: apptNotes || undefined })
    setShowCalendar(false)
  }

  function handleClearAppointment() {
    setFormError(null)
    updateMutation.mutate({ clearAppointment: true })
    setSelectedDate(null)
    setSelectedTime(null)
    setApptNotes('')
    setShowCalendar(false)
  }

  const fieldLabel: React.CSSProperties = {
    display: 'block', fontSize: 11.5, fontWeight: 600,
    letterSpacing: '0.06em', textTransform: 'uppercase',
    color: colors.text.muted, marginBottom: 2,
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <BackLink to={ROUTES.inquiries} className="inline-flex items-center gap-1 text-sm" style={{ color: colors.text.muted }}>
          <ArrowLeft size={14} /> Inquiries
        </BackLink>
        <InquiryPager currentId={inquiry.id} />
      </div>
      <Card>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-1">
        <h1 className="text-lg font-semibold" style={{ color: colors.text.heading }}>Inquiry — {inquiry.name}</h1>
        <Button variant="ghost" size="sm" onClick={() => { setDraft({
          name: inquiry.name, phone: inquiry.phone, email: inquiry.email ?? '',
          reason: inquiry.reason ?? '', preferredTime: (inquiry.preferredTime ?? '') as PreferredTime | '' }); setEditing(e => !e) }}>
          <Pencil size={13} className="mr-1.5" />{editing ? 'Cancel edit' : 'Edit details'}
        </Button>
      </div>
      {stalePalette && (
        <p className="inline-flex items-center gap-1.5 text-xs rounded-full px-2.5 py-1 font-medium mb-4"
          style={paletteStyle(stalePalette, 0.12)}>
          <Clock size={11} />
          Received {ago(sinceDays(inquiry.createdAt))} · {lastContact ? `last contacted ${ago(sinceDays(lastContact))}` : 'not contacted yet'}
        </p>
      )}
      {formError && (
        <div className="flex items-start gap-2 mb-4 rounded-xl px-3 py-2.5 text-sm"
          style={{ background: dangerAlpha(0.10), border: `1px solid ${dangerAlpha(0.25)}`, color: colors.status.danger }}>
          <AlertCircle size={15} className="flex-shrink-0 mt-0.5" /><span>{formError}</span>
        </div>
      )}
      <div className="flex flex-col gap-5">

        {/* Same phone / email already on file */}
        {matches && (matches.inquiries.length > 0 || matches.accounts.length > 0) && (
          <div className="rounded-xl px-3 py-2.5 text-sm flex flex-col gap-1.5"
            style={paletteStyle('yellow', 0.12)}>
            <p className="font-semibold flex items-center gap-1.5"><Users size={14} />Already on file</p>
            {matches.accounts.map(a => (
              <p key={a.userId} className="text-xs" style={{ color: colors.text.primary }}>
                {a.name} ({roleLabel(a.role)}) has the same {a.matchedOn}
                {a.patients.length > 0 && <> — {a.patients.map((p, i) => (
                  <span key={p.id}>{i > 0 && ', '}<Link to={ROUTES.patient(p.id)} className="underline" style={{ color: colors.accent }}>{p.name}</Link></span>
                ))}</>}
              </p>
            ))}
            {matches.inquiries.map(m => (
              <p key={m.id} className="text-xs" style={{ color: colors.text.primary }}>
                Earlier inquiry from <Link to={ROUTES.inquiry(m.id)} className="underline" style={{ color: colors.accent }}>{m.name}</Link>
                {' '}({STATUS_META[m.status].label}, {formatDateTimeStr(m.createdAt)}) — same {m.matchedOn}
              </p>
            ))}
          </div>
        )}

        {editing && (
          <div className="rounded-xl p-3 flex flex-col gap-3" style={{ background: surface.rowHover, border: `1px solid ${border.card}` }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Name" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
              <Input label="Phone" value={draft.phone} onChange={e => setDraft({ ...draft, phone: e.target.value })} />
              <Input label="Email" type="email" value={draft.email} onChange={e => setDraft({ ...draft, email: e.target.value })} />
              <Select label="Preferred time" value={draft.preferredTime} placeholder="Not set"
                onChange={e => setDraft({ ...draft, preferredTime: e.target.value as PreferredTime | '' })}
                options={(Object.keys(PREFERRED_TIME_LABEL) as PreferredTime[]).map(k => ({ value: k, label: PREFERRED_TIME_LABEL[k] }))} />
            </div>
            <div>
              <label className="form-label">Reason / Concern</label>
              <textarea rows={2} className="form-input w-full resize-none" value={draft.reason}
                onChange={e => setDraft({ ...draft, reason: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="sm" onClick={saveContact} loading={updateMutation.isPending}>Save details</Button>
            </div>
          </div>
        )}

        {/* Contact info */}
        {!editing && (<>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
          <div>
            <span style={fieldLabel}>Phone</span>
            <a href={`tel:${inquiry.phone}`} className="text-sm font-medium flex items-center gap-1.5"
              style={{ color: colors.accent }}>
              <Phone size={13} />{inquiry.phone}
            </a>
          </div>
          {inquiry.email && (
            <div>
              <span style={fieldLabel}>Email</span>
              <a href={`mailto:${inquiry.email}`} className="text-sm font-medium flex items-center gap-1.5"
                style={{ color: colors.accent }}>
                <Mail size={13} />{inquiry.email}
              </a>
            </div>
          )}
          {inquiry.preferredTime && (
            <div>
              <span style={fieldLabel}>Preferred Time</span>
              <p className="text-sm font-medium flex items-center gap-1.5" style={{ color: colors.text.primary }}>
                <Clock size={13} />{PREFERRED_TIME_LABEL[inquiry.preferredTime]}
              </p>
            </div>
          )}
          <div>
            <span style={fieldLabel}>Received</span>
            <p className="text-sm" style={{ color: colors.text.primary }}>
              {formatDateTimeStr(inquiry.createdAt)}
            </p>
          </div>
        </div>

        {inquiry.reason && (
          <div>
            <span style={fieldLabel}>Reason / Concern</span>
            <div className="rounded-xl px-3 py-2.5 text-sm"
              style={{ color: colors.text.primary, background: surface.rowHover }}>
              {inquiry.reason}
            </div>
          </div>
        )}
        </>)}

        {/* Status + convert */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label style={fieldLabel}>Status</label>
            {inquiry.status === 'CONVERTED' ? (
              <div className="form-input w-full" style={{ color: colors.text.muted, cursor: 'default' }}>
                {STATUS_META['CONVERTED'].label}
              </div>
            ) : (
              <select className="form-input w-full" value={status}
                onChange={e => setStatus(e.target.value as InquiryStatus)}>
                {(Object.keys(STATUS_META) as InquiryStatus[])
                  .filter(s => s !== 'CONVERTED')
                  .map(s => (
                    <option key={s} value={s}>{STATUS_META[s].label}</option>
                  ))}
              </select>
            )}
          </div>
          {canConvert && (
            <Button onClick={() => setShowConvert(true)} variant="secondary">
              <UserCheck size={14} className="mr-1.5" />Convert to Case
            </Button>
          )}
        </div>

        {isLostStatus(status) && (
          <div>
            <span style={fieldLabel}>Why was it lost?</span>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {LOST_REASONS.map(r => (
                <button key={r} type="button" onClick={() => setLostReason(lostReason === r ? '' : r)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium transition-all"
                  style={lostReason === r ? styles.filterTabActive : styles.filterTabInactive}>
                  {LOST_REASON_LABEL[r]}
                </button>
              ))}
            </div>
            <p className="text-xs mt-1" style={{ color: colors.text.muted }}>Saved with “Save Changes”.</p>
          </div>
        )}

        {/* Assignment + follow-up — saved straight away */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
          <div>
            <Select label="Assigned to" value={inquiry.assignedTo ?? ''} placeholder="Unassigned"
              onChange={e => updateMutation.mutate(e.target.value
                ? { assignedTo: e.target.value } : { clearAssignee: true })}
              options={assignees.map(a => ({ value: a.id, label: `${a.firstName} ${a.lastName} · ${roleLabel(a.role)}` }))} />
            <p className="text-xs mt-1" style={{ color: colors.text.muted }}>
              {assignee
                ? `Reminders go to ${assignee.firstName} and the business owners.`
                : 'Unassigned — reminders go to the office admins and business owners.'}
            </p>
          </div>
          <div>
            <Input label="Follow up on" type="date" value={inquiry.followUpDate ?? ''}
              onChange={e => updateMutation.mutate(e.target.value
                ? { followUpDate: e.target.value } : { clearFollowUp: true })} />
            {inquiry.followUpDate && (
              <p className="text-xs mt-1 font-medium" style={{ color: colors.text.primary }}>
                {format(parseISO(inquiry.followUpDate), 'd MMM, yyyy')}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {followUpQuick.map(q => (
                <button key={q.label} type="button"
                  onClick={() => updateMutation.mutate({ followUpDate: format(addDays(new Date(), q.days), 'yyyy-MM-dd') })}
                  className="px-2.5 py-1 rounded-full text-xs font-medium" style={styles.filterTabInactive}>
                  {q.label}
                </button>
              ))}
              {inquiry.followUpDate && (
                <button type="button" onClick={() => updateMutation.mutate({ clearFollowUp: true })}
                  className="px-2.5 py-1 text-xs" style={{ color: colors.status.error }}>Clear</button>
              )}
            </div>
          </div>
        </div>

        {/* Admin notes */}
        <div>
          <label style={fieldLabel}>Admin Notes</label>
          <textarea rows={2} className="form-input w-full resize-none" value={adminNotes}
            onChange={e => setAdminNotes(e.target.value)} placeholder="Internal notes…" />
        </div>

        <div className="flex justify-end">
          <Button onClick={handleSave} loading={updateMutation.isPending} size="sm">
            Save Changes
          </Button>
        </div>

        <div style={{ borderTop: `1px solid ${border.divider}` }} />

        {/* Pre-appointment */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold" style={{ color: colors.text.primary }}>Pre-Appointment</span>
            {inquiry.appointmentDate && !showCalendar ? (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs rounded-full px-2.5 py-1 font-medium"
                  style={paletteStyle('blue', 0.12)}>
                  <CalendarDays size={11} />
                  {format(parseISO(inquiry.appointmentDate), 'd MMM, yyyy, h:mm a')}
                </span>
                <button className="text-xs" style={{ color: colors.accent }}
                  onClick={() => setShowCalendar(true)}>Reschedule</button>
                <button style={{ color: colors.status.error }} onClick={handleClearAppointment}>
                  <Trash2 size={13} />
                </button>
              </div>
            ) : !showCalendar ? (
              <button className="text-xs flex items-center gap-1" style={{ color: colors.accent }}
                onClick={() => setShowCalendar(true)}>
                <CalendarDays size={13} /> Schedule
              </button>
            ) : null}
          </div>

          {showCalendar && (
            <div className="flex flex-col gap-3">
              <MiniCalendar selected={selectedDate} onSelect={d => { setSelectedDate(d); setSelectedTime(null) }} />

              {selectedDate && (
                <div>
                  <span style={fieldLabel}>Time Slot — {format(selectedDate, 'EEE d MMM')}</span>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 mt-1">
                    {TIME_SLOTS.map(slot => (
                      <button key={slot.value} onClick={() => setSelectedTime(slot.value)}
                        className="text-xs rounded-full py-1.5 px-1 text-center font-medium transition-all"
                        style={{
                          background: selectedTime === slot.value ? colors.accent : accentAlpha(0.06),
                          color: selectedTime === slot.value ? '#fff' : colors.text.primary,
                          border: `1px solid ${selectedTime === slot.value ? colors.accent : 'transparent'}`,
                          boxShadow: selectedTime === slot.value ? `0 2px 8px ${accentAlpha(0.35)}` : 'none',
                        }}>
                        {slot.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selectedDate && selectedTime && (
                <div>
                  <label style={fieldLabel}>Appointment Notes (optional)</label>
                  <textarea rows={2} className="form-input w-full resize-none" value={apptNotes}
                    onChange={e => setApptNotes(e.target.value)} placeholder="Any notes…" />
                </div>
              )}

              <div className="flex gap-2 justify-end">
                <Button variant="ghost" size="sm" onClick={() => setShowCalendar(false)}>Cancel</Button>
                <Button size="sm" disabled={!selectedDate || !selectedTime}
                  loading={updateMutation.isPending} onClick={handleScheduleAppointment}>
                  Confirm Appointment
                </Button>
              </div>
            </div>
          )}
        </div>

        <div style={{ borderTop: `1px solid ${border.divider}` }} />

        {/* Activity Log */}
        <div>
          <h4 className="text-sm font-semibold mb-3" style={{ color: colors.text.primary }}>Activity Log</h4>
          <ActivityTimeline logs={logs} />

          {/* Add activity */}
          <div className="mt-4 rounded-xl p-3"
            style={{ background: surface.rowHover, border: `1px solid ${border.card}` }}>
            <p className="text-xs font-semibold mb-2" style={{ color: colors.text.muted }}>Log Activity</p>

            {/* Type selector */}
            <div className="flex gap-1.5 mb-3 flex-wrap">
              {MANUAL_LOG_TYPES.map(t => {
                const m = LOG_META[t]
                const Icon = m.icon
                const active = logType === t
                return (
                  <button key={t} onClick={() => setLogType(t)}
                    className="flex items-center gap-1 text-xs rounded-full px-2.5 py-1 transition-colors"
                    style={{
                      background: active ? m.color + '22' : 'transparent',
                      color: active ? m.color : colors.text.muted,
                      border: `1px solid ${active ? m.color + '66' : borderAlpha(0.3)}`,
                      fontWeight: active ? 600 : 400,
                    }}>
                    <Icon size={11} />{m.label}
                  </button>
                )
              })}
            </div>

            <textarea rows={2} className="form-input w-full resize-none" value={logNote}
              onChange={e => setLogNote(e.target.value)}
              placeholder={`Notes for this ${LOG_META[logType].label.toLowerCase()}…`} />

            <div className="flex justify-end mt-2">
              <Button size="sm" onClick={() => { setFormError(null); addLogMutation.mutate({ logType, notes: logNote }) }}
                loading={addLogMutation.isPending} disabled={!logNote.trim()}>
                Log Activity
              </Button>
            </div>
          </div>
        </div>
      </div>

      {showConvert && (
        <ConvertModal
          inquiry={inquiry}
          onClose={() => setShowConvert(false)}
          onConverted={patientId => {
            setShowConvert(false)
            navigate(`/patients/${patientId}`)
          }}
        />
      )}
      </Card>
    </div>
  )
}


/**
 * Previous / Next through the inquiries the user was looking at — the filtered list they came from, or,
 * when opened from an email link, the open inquiries oldest first (the order the reminder lists them in).
 */
function InquiryPager({ currentId }: { currentId: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { data: all = [] } = useQuery({ queryKey: ['inquiries'], queryFn: () => inquiriesApi.list() })
  const passed = (location.state as { ids?: string[] } | null)?.ids
  const ids = passed ?? all.filter(isOpen)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(i => i.id)
  const idx = ids.indexOf(currentId)
  if (idx === -1 || ids.length < 2) return null
  const go = (id: string) => navigate(ROUTES.inquiry(id), { replace: true, state: { ids } })
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="sm" disabled={idx === 0} onClick={() => go(ids[idx - 1])}>
        <ChevronLeft size={14} /> Previous
      </Button>
      <span className="text-xs tabular-nums" style={{ color: colors.text.muted }}>{idx + 1} of {ids.length}</span>
      <Button variant="ghost" size="sm" disabled={idx === ids.length - 1} onClick={() => go(ids[idx + 1])}>
        Next <ChevronRight size={14} />
      </Button>
    </div>
  )
}

/** One inquiry, at /inquiry/:id — where each row of the inquiry reminder email lands. */
export default function InquiryDetailPage() {
  const { id = '' } = useParams()
  const { data: inquiry, isLoading, isError } = useQuery({
    queryKey: ['inquiry', id],
    queryFn: () => inquiriesApi.getOne(id),
    enabled: !!id,
  })

  if (isLoading) return <PageLoader />
  if (isError || !inquiry) {
    return (
      <EmptyState icon={<XCircle size={22} />} title="Inquiry not found"
        description="This inquiry doesn’t exist, or you don’t have permission to view it." />
    )
  }
  return <InquiryDetail key={inquiry.id} inquiry={inquiry} />
}
