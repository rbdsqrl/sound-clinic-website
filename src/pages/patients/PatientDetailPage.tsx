import { useState, useRef, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { ArrowLeft, Plus, X, UserCheck, Heart, Users, BookOpen, IndianRupee, Ban, CalendarDays, CalendarPlus, Clock, ChevronLeft, ChevronRight, ChevronDown, CheckCircle2, XCircle, Circle, Sparkles, CreditCard, ShieldCheck, ClipboardList, Pencil, RefreshCw, AlertTriangle, Trash2, Search, Download, LogOut, Mail } from 'lucide-react'
import IEPTab from './IEPTab'
import { RenewProgramModal } from './RenewProgramModal'
import { PaymentHistory } from './PaymentEntry'
import { ProgramRunsList } from './ProgramRunsList'
import ActivitiesTab from './ActivitiesTab'
import AssessmentTab from './AssessmentTab'
import BaselineReportTab from './BaselineReportTab'
import SharedMediaTab from './SharedMediaTab'
import { TherapyPlanPdfButton } from '../../components/shared/TherapyPlanPdfButton'
import { ActivityLogPanel } from '../../components/shared/ActivityLogPanel'
import { CaseHistoryCard } from './CaseHistoryCard'
import { BackLink } from '../../components/shared/BackLink'
import { useUrlTab } from '../../hooks/useUrlTab'
import { ReviewMeetingsPanel, ScheduleModal } from './ReviewMeetings'
import AdHocSessionModal from '../calendar/AdHocSessionModal'
import { patientsApi } from '../../api/patients'
import { clinicsApi } from '../../api/clinics'
import { conditionsApi } from '../../api/conditions'
import { programsApi } from '../../api/programs'
import { subscriptionsApi } from '../../api/subscriptions'
import { enrollmentsApi } from '../../api/enrollments'
import { concernsApi } from '../../api/concerns'
import { dischargeApi } from '../../api/discharge'
import { usersApi } from '../../api/users'
import { organisationApi } from '../../api/organisation'
import { Card, CardHeader } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Modal } from '../../components/ui/Modal'
import { Badge, roleLabel } from '../../components/ui/Badge'
import { PageLoader } from '../../components/ui/Spinner'
import { UserSearchPicker } from '../../components/ui/UserSearchPicker'
import { TimePicker } from '../../components/ui/TimePicker'
import { Avatar } from '../../components/shared/Avatar'
import { CopyLinkBox } from '../../components/shared/CopyLinkBox'
import { ResolveConcernModal } from '../../components/shared/ResolveConcernModal'
import { MockRazorpayModal } from '../../components/subscriptions/MockRazorpayModal'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { viewFile } from '../../lib/fileActions'
import { ROUTES } from '../../lib/routes'
import { formatTimeStr, formatDateStr } from '../../lib/format'
import { endOfMonthStr, todayStr } from '../../lib/schedule'
import { useAuth } from '../../contexts/AuthContext'
import { colors, border, surface, accentAlpha, dangerAlpha, successAlpha, warningAlpha, paletteStyle, styles, palette, type PaletteKey } from '../../theme'
import { format } from 'date-fns'
import { ProgramStatusBadge, ProgramStatusControl, monthCountLabel } from '../../components/shared/ProgramStatus'
import { monthName } from '../../lib/sessionMonths'
import type {
  AssignTherapistRequest,
  LinkParentRequest,
  InviteParentResponse,
  UserResponse,
  PatientStage,
  PatientResponse,
  SubscriptionResponse,
  CreateSubscriptionRequest,
  UpdatePaymentRequest,
  SubscriptionPaymentStatus,
  EnrollmentResponse,
  CreateEnrollmentRequest,
  AvailableTherapistResponse,
  DayOfWeek,
  TherapySessionStatus,
  AssessmentType,
  ConcernResponse,
} from '../../types'

// ── Stage config ───────────────────────────────────────────────────────────────

const STAGES: PatientStage[] = [
  'INQUIRY_CONVERTED',
  'PRE_ASSESSMENT',
  'ASSESSMENT_DONE',
  'ENROLLMENT',
  'ENROLLED',
  'THERAPY_ACTIVE',
  'DISCHARGED',
]

const STAGE_LABELS: Record<PatientStage, string> = {
  INQUIRY_CONVERTED: 'Inquiry',
  PRE_ASSESSMENT:    'Pre-Assessment',
  ASSESSMENT_DONE:   'Assessment Done',
  ENROLLMENT:        'Enrollment',
  ENROLLED:          'Enrolled',
  THERAPY_ACTIVE:    'Therapy Active',
  DISCHARGED:        'Discharged',
}

/** Badge colour per stage — kept separate from STAGE_LABELS so the palette key
 *  stays a plain lookup, not string logic sprinkled through the JSX. */
const STAGE_BADGE_COLOR: Record<PatientStage, PaletteKey> = {
  INQUIRY_CONVERTED: 'slate',
  PRE_ASSESSMENT:    'blue',
  ASSESSMENT_DONE:   'blue',
  ENROLLMENT:        'yellow',
  ENROLLED:          'yellow',
  THERAPY_ACTIVE:    'teal',
  DISCHARGED:        'slate',
}

/** The stored `patient.stage` can lag behind reality once a case has more than
 *  one therapy plan — e.g. it still reads "Enrolled" after a second plan's
 *  sessions are already under way. Deriving the displayed status from the
 *  actual enrollments avoids showing a stale stage. */
function displayStage(stage: PatientStage, hasActiveEnrollment: boolean): PatientStage {
  if (stage === 'DISCHARGED') return 'DISCHARGED'
  return hasActiveEnrollment ? 'THERAPY_ACTIVE' : stage
}

// ── Journey Card (next action prompt) ─────────────────────────────────────────

function JourneyCard({
  patient,
  subscriptions,
  enrollments,
  canManage,
  hidePayment = false,
  onAddSubscription,
  onSetupSchedule,
  onRecordPayment,
  onPayNow,
  onOpenDetails,
}: {
  patient: { stage: PatientStage; firstName: string; lastName: string }
  subscriptions: import('../../types').SubscriptionResponse[]
  enrollments: import('../../types').EnrollmentResponse[]
  canManage: boolean
  /** Therapists never see payment info — the "Confirm payment" step is skipped entirely for them. */
  hidePayment?: boolean
  onAddSubscription: () => void
  onSetupSchedule: () => void
  onRecordPayment: (sub: import('../../types').SubscriptionResponse) => void
  onPayNow?: (sub: import('../../types').SubscriptionResponse) => void
  /** Opens the Therapy tab for full enrollment/payment detail — the card itself is clickable. */
  onOpenDetails: () => void
}) {
  const activeSubscription = subscriptions.find(s => s.status === 'ACTIVE')
  const activeEnrollment   = enrollments.find(e => e.status === 'ACTIVE')
  const isDischarged        = patient.stage === 'DISCHARGED'

  // Determine which step we're on
  let step: 'subscription' | 'schedule' | 'payment' | 'active' | 'done' = 'done'
  if (isDischarged) {
    step = 'done'
  } else if (!activeSubscription) {
    step = 'subscription'
  } else if (!activeEnrollment) {
    step = 'schedule'
  } else if (activeSubscription.paymentStatus !== 'PAID') {
    step = 'payment'
  } else {
    step = 'active'
  }

  const config = {
    subscription: {
      icon: <BookOpen size={20} style={{ color: colors.accent }} />,
      title: 'Set up a therapy plan',
      description: 'Choose a program and the number of sessions to create the patient\'s plan.',
      cta: 'Add Subscription',
      action: onAddSubscription,
      accent: colors.accent,
    },
    schedule: {
      icon: <CalendarDays size={20} style={{ color: palette.purple.text }} />,
      title: 'Schedule sessions',
      description: 'Pick a start date and time slot. The system will find an available therapist.',
      cta: 'Set up Schedule',
      action: onSetupSchedule,
      accent: palette.purple.text,
    },
    payment: {
      icon: <CreditCard size={20} style={{ color: palette.green.text }} />,
      title: 'Confirm payment',
      description: `${activeSubscription?.programName ?? 'Subscription'} — record the payment to activate therapy sessions.`,
      cta: 'Record Payment',
      action: () => activeSubscription && onRecordPayment(activeSubscription),
      accent: palette.green.text,
    },
    active: {
      icon: <CheckCircle2 size={20} style={{ color: palette.green.text }} />,
      title: 'Therapy is active',
      description: `${activeEnrollment?.sessionsCompleted ?? 0} of ${activeEnrollment?.totalSessions ?? 0} sessions completed · ${activeSubscription?.programName ?? ''}`,
      cta: null,
      action: null,
      accent: palette.green.text,
    },
    done: {
      icon: <CheckCircle2 size={20} style={{ color: colors.text.dim }} />,
      title: 'Case discharged',
      description: 'This patient\'s therapy journey is complete. The profile stays read-only — enrolling again starts a new program.',
      // The one action a discharged profile still allows, and only for the roles that
      // can manage subscriptions — everyone else sees no CTA here, same as before.
      cta: 'Enroll Again',
      action: onAddSubscription,
      accent: colors.text.dim,
    },
  }[step]

  // "Therapy is active" is shown per-plan in the Case Info card instead — with
  // more than one program, this single card could only ever speak for one of
  // them, which read as wrong the moment a second plan existed.
  if (step === 'active') return null
  // Therapists don't see payment info at all — nothing useful left to prompt them with here.
  if (step === 'payment' && hidePayment) return null

  return (
    <div
      onClick={onOpenDetails}
      role="button"
      tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onOpenDetails() }}
      className="rounded-2xl p-4 flex items-start gap-4 cursor-pointer transition-opacity hover:opacity-90"
      style={{
        background: step === 'done'
          ? surface.filterStrip
          : accentAlpha(0.05),
        border: `1px solid ${step === 'done' ? border.divider : accentAlpha(0.15)}`,
      }}
    >
      <div
        className="h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0"
        style={{ background: accentAlpha(0.08) }}
      >
        {config.icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold" style={{ color: colors.text.heading }}>{config.title}</p>
        <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>{config.description}</p>
      </div>
      {config.cta && canManage && (
        <button
          onClick={e => { e.stopPropagation(); config.action?.() }}
          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
          style={{ background: accentAlpha(0.10), color: colors.accent }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.18)}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.10)}
        >
          <Sparkles size={12} />
          {config.cta}
        </button>
      )}
      {step === 'payment' && !canManage && onPayNow && activeSubscription && (
        <button
          onClick={e => { e.stopPropagation(); onPayNow(activeSubscription) }}
          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
          style={{ background: palette.green.text + '1A', color: palette.green.text }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = palette.green.text + '30'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = palette.green.text + '1A'}
        >
          <CreditCard size={12} />
          Pay Now
        </button>
      )}
    </div>
  )
}

// ── Subscription helpers ───────────────────────────────────────────────────────

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
}

// ── CreateSubscriptionModal ────────────────────────────────────────────────────

function CreateSubscriptionModal({
  patientId,
  onClose,
  onCreated,
}: {
  patientId: string
  onClose: () => void
  onCreated: (sub: SubscriptionResponse) => void
}) {
  const [programId, setProgramId] = useState('')
  const [numSessions, setNumSessions] = useState('')
  // How long the program runs: a number of sessions, or from a start date to the end of a chosen month. Either way the
  // weekdays and start date are chosen here, before payment, so the session count and the price are known up front.
  const [mode, setMode] = useState<'sessions' | 'months'>('sessions')
  const [startDate, setStartDate] = useState(todayStr())
  const [endMonth, setEndMonth] = useState(todayStr().slice(0, 7))
  const [sessionDays, setSessionDays] = useState<DayOfWeek[]>(WEEK_DAYS.map(d => d.value))
  const [notes, setNotes] = useState('')
  // Defaults to the program's own price whenever the program changes — editable per case
  // without touching the program's price for anyone else.
  const [perSessionCost, setPerSessionCost] = useState('')
  const [errors, setErrors] = useState<{ programId?: string; numSessions?: string; perSessionCost?: string; startDate?: string; days?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)

  const { data: programs = [], isLoading: loadingPrograms } = useQuery({
    queryKey: ['programs', 'active'],
    queryFn: () => programsApi.listActive(),
    staleTime: 2 * 60 * 1000,
  })

  const createMut = useMutation({
    mutationFn: (data: CreateSubscriptionRequest) => subscriptionsApi.create(data),
    onSuccess: (sub) => { onCreated(sub) },
    onError: (err) => setFormError(getApiError(err, 'Failed to create subscription')),
  })

  // A day the org has marked as a weekly off would never generate a session — start without it and disable its chip.
  const { data: weeklyOffDays = [] } = useQuery({
    queryKey: ['organisation', 'weekly-off-days'],
    queryFn: organisationApi.getWeeklyOffDays,
  })
  useEffect(() => {
    setSessionDays(prev => (prev.length !== WEEK_DAYS.length ? prev : WEEK_DAYS.map(d => d.value).filter(d => !weeklyOffDays.includes(d))))
  }, [weeklyOffDays])

  const typedSessions = parseInt(numSessions)
  const monthBeforeStart = mode === 'months' && !!startDate && !!endMonth && endMonth < startDate.slice(0, 7)
  // Same rules enrollment uses to place sessions, asked of the server so the quoted count is the real one.
  const previewParams =
    startDate && sessionDays.length > 0
      ? mode === 'months'
        ? (endMonth && !monthBeforeStart ? { startDate, sessionDays, endDate: endOfMonthStr(endMonth) } : null)
        : (typedSessions >= 1 ? { startDate, sessionDays, sessions: typedSessions } : null)
      : null
  const { data: preview, isFetching: previewing, error: previewError } = useQuery({
    queryKey: ['schedule-preview', previewParams],
    queryFn: () => enrollmentsApi.schedulePreview(previewParams!),
    enabled: !!previewParams,
  })

  const selectedProgram = programs.find(p => p.id === programId)
  const sessions = !previewParams ? 0 : mode === 'months' ? (preview?.sessionCount ?? 0) : (typedSessions || 0)
  const feePerSession = perSessionCost === '' ? (selectedProgram?.totalCost ?? 0) : Number(perSessionCost)
  const previewTotal = selectedProgram ? formatINR(feePerSession * sessions) : null

  useEffect(() => {
    setPerSessionCost(selectedProgram ? String(selectedProgram.totalCost) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId])

  const validate = () => {
    const e: typeof errors = {}
    if (!programId) e.programId = 'Select a program'
    if (!startDate) e.startDate = 'Select a start date'
    if (sessionDays.length === 0) e.days = 'Select at least one day'
    if (mode === 'sessions') {
      const n = parseInt(numSessions)
      if (!numSessions || isNaN(n) || n < 1) e.numSessions = 'Enter at least 1 session'
    } else if (!endMonth) {
      e.numSessions = 'Select the month the program runs until'
    } else if (monthBeforeStart) {
      e.numSessions = 'The ending month is before the start date'
    } else if (!preview || preview.sessionCount < 1) {
      e.numSessions = 'No sessions fall in that period — change the dates or days'
    }
    if (perSessionCost !== '' && (isNaN(Number(perSessionCost)) || Number(perSessionCost) < 0)) {
      e.perSessionCost = 'Enter a valid fee'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault()
    setFormError(null)
    if (!validate()) return
    createMut.mutate({
      patientId, programId, numSessions: sessions, notes: notes || undefined,
      perSessionCost: perSessionCost !== '' ? Number(perSessionCost) : undefined,
      plannedStartDate: startDate,
      plannedSessionDays: sessionDays,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" style={styles.modalBackdrop}>
      <div className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 md:p-6 max-h-[92vh] overflow-y-auto" style={styles.modal}>
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-semibold" style={{ color: colors.text.heading }}>Add Subscription</h2>
          <button onClick={onClose} className="p-2.5 rounded-lg transition-colors" style={{ color: colors.text.muted }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.08)}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}>
            <X size={16} />
          </button>
        </div>

        {formError && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm mb-4"
            style={{ background: dangerAlpha(0.10), border: `1px solid ${dangerAlpha(0.25)}`, color: colors.status.danger }}>
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {/* Program select */}
          <div>
            <label className="form-label">Program</label>
            <select
              value={programId}
              onChange={e => setProgramId(e.target.value)}
              disabled={loadingPrograms}
              className="form-input w-full"
            >
              <option value="">Select a program…</option>
              {programs.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatINR(p.totalCost)}/session{p.taxName && !p.priceIncludesTax ? ` (incl. ${p.taxName})` : ''}
                </option>
              ))}
            </select>
            {errors.programId && <p className="form-error">{errors.programId}</p>}
          </div>

          {/* How long it runs — a number of sessions, or from the start date to the end of a month */}
          <div>
            <label className="form-label">Program length</label>
            <div className="flex gap-1.5 mb-3">
              {([['sessions', 'Number of sessions'], ['months', 'By months']] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                  style={mode === key ? styles.filterTabActive : styles.filterTabInactive}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="form-label">Start date</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="form-input w-full" />
                {errors.startDate && <p className="form-error">{errors.startDate}</p>}
              </div>
              {mode === 'sessions' ? (
                <div>
                  <label className="form-label">Number of sessions</label>
                  <input
                    type="number"
                    min="1"
                    value={numSessions}
                    onChange={e => setNumSessions(e.target.value)}
                    placeholder="12"
                    className="form-input w-full"
                  />
                </div>
              ) : (
                <div>
                  <label className="form-label">Runs until the end of</label>
                  <input
                    type="month"
                    value={endMonth}
                    min={startDate ? startDate.slice(0, 7) : undefined}
                    onChange={e => setEndMonth(e.target.value)}
                    className="form-input w-full"
                  />
                </div>
              )}
            </div>
            {errors.numSessions && <p className="form-error">{errors.numSessions}</p>}
          </div>

          {/* Session days — which weekdays sessions land on; holidays and the org's own weekly off days are always skipped */}
          <div>
            <label className="form-label">Session days</label>
            <div className="flex flex-wrap gap-1.5">
              {WEEK_DAYS.map(d => {
                const active = sessionDays.includes(d.value)
                const isWeeklyOff = weeklyOffDays.includes(d.value)
                return (
                  <button
                    key={d.value}
                    type="button"
                    disabled={isWeeklyOff}
                    onClick={() => setSessionDays(prev => prev.includes(d.value) ? prev.filter(x => x !== d.value) : [...prev, d.value])}
                    title={isWeeklyOff ? 'Weekly off day for this organisation' : undefined}
                    className="rounded-full px-3 py-1.5 text-xs font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    style={active ? styles.filterTabActive : styles.filterTabInactive}
                  >
                    {d.label}
                  </button>
                )
              })}
            </div>
            {errors.days && <p className="form-error">{errors.days}</p>}
          </div>

          {/* What those dates produce */}
          {previewParams && (
            <p className="text-xs rounded-lg px-3 py-2" style={{ background: surface.filterStrip, color: colors.text.muted }}>
              {previewError
                ? getApiError(previewError, 'Could not work out the sessions for these dates')
                : previewing && !preview
                  ? 'Counting sessions…'
                  : preview && preview.sessionCount > 0
                    ? <><b style={{ color: colors.text.primary }}>{preview.sessionCount} session{preview.sessionCount === 1 ? '' : 's'}</b>
                        {preview.firstDate && preview.lastDate && <> · {formatDateStr(preview.firstDate)} – {formatDateStr(preview.lastDate)}</>}
                        {' '}(holidays and weekly off days skipped)</>
                    : 'No sessions fall in that period — change the dates or days.'}
            </p>
          )}

          {/* Fee per session — defaults to the program's price, editable for this case only */}
          {selectedProgram && (
            <div>
              <label className="form-label">Fee per Session (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={perSessionCost}
                onChange={e => setPerSessionCost(e.target.value)}
                placeholder={String(selectedProgram.totalCost)}
                className="form-input w-full"
              />
              {errors.perSessionCost && <p className="form-error">{errors.perSessionCost}</p>}
              {Number(perSessionCost) !== selectedProgram.totalCost && (
                <p className="text-xs mt-1" style={{ color: colors.text.dim }}>
                  Program price is {formatINR(selectedProgram.totalCost)}/session — this only changes it for this case.
                </p>
              )}
            </div>
          )}

          {/* Preview total */}
          {previewTotal && sessions > 0 && (
            <div className="rounded-xl p-3 flex items-center justify-between" style={{ background: accentAlpha(0.06), border: `1px solid ${accentAlpha(0.15)}` }}>
              <span className="text-xs" style={{ color: colors.text.muted }}>Estimated total (before discount)</span>
              <span className="text-sm font-bold" style={{ color: colors.accent }}>{previewTotal}</span>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="form-label">Notes (optional)</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={2}
              placeholder="Any special instructions…"
              className="form-input w-full resize-none"
            />
          </div>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={styles.buttonSecondary}>Cancel</button>
            <button type="submit" disabled={createMut.isPending} className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50" style={styles.buttonPrimary}>
              {createMut.isPending ? 'Creating…' : 'Create Subscription'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── RecordPaymentModal ─────────────────────────────────────────────────────────

function RecordPaymentModal({
  subscription,
  onClose,
  onSaved,
  continuedFromCreate,
}: {
  subscription: SubscriptionResponse
  onClose: () => void
  onSaved: (sub: SubscriptionResponse) => void
  /** Opened automatically right after creating this subscription — shows a hint that
   *  closing here is fine, payment can always be recorded later from the Programs list. */
  continuedFromCreate?: boolean
}) {
  const [discount, setDiscount] = useState(String(subscription.discountPercent))
  const [amountPaid, setAmountPaid] = useState(String(subscription.amountPaid))
  const [paymentNotes, setPaymentNotes] = useState(subscription.paymentNotes ?? '')
  const [errors, setErrors] = useState<{ discount?: string; amount?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)

  const discountVal = parseFloat(discount) || 0
  // Rounded to whole rupees to match the backend's payment-status comparison — otherwise a
  // payment that matches this preview exactly could still land a few paise short server-side
  // and never flip to Paid.
  // An agreed total (set when renewing) stands until the discount % is changed here.
  const total = subscription.totalOverride != null && discountVal === subscription.discountPercent
    ? Math.round(subscription.totalOverride)
    : Math.round(subscription.perSessionCost * subscription.numSessions * (1 - discountVal / 100))

  const saveMut = useMutation({
    mutationFn: (data: UpdatePaymentRequest) => subscriptionsApi.recordPayment(subscription.id, data),
    onSuccess: (sub) => { onSaved(sub) },
    onError: (err) => setFormError(getApiError(err, 'Failed to record payment')),
  })

  const validate = () => {
    const e: typeof errors = {}
    const d = parseFloat(discount)
    if (isNaN(d) || d < 0 || d > 100) e.discount = 'Discount must be between 0 and 100'
    const a = parseFloat(amountPaid)
    if (isNaN(a) || a < 0) e.amount = 'Enter a valid amount'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault()
    setFormError(null)
    if (!validate()) return
    saveMut.mutate({
      discountPercent: parseFloat(discount),
      amountPaid: parseFloat(amountPaid),
      paymentNotes: paymentNotes || undefined,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" style={styles.modalBackdrop}>
      <div className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 md:p-6 max-h-[92vh] overflow-y-auto" style={styles.modal}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-semibold" style={{ color: colors.text.heading }}>Record Payment</h2>
          <button onClick={onClose} className="p-2.5 rounded-lg transition-colors" style={{ color: colors.text.muted }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.08)}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}>
            <X size={16} />
          </button>
        </div>
        <p className="text-sm mb-4" style={{ color: colors.text.muted }}>
          {subscription.programName} · {subscription.numSessions} sessions
        </p>

        {formError && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm mb-4"
            style={{ background: dangerAlpha(0.10), border: `1px solid ${dangerAlpha(0.25)}`, color: colors.status.danger }}>
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {continuedFromCreate && (
          <div className="rounded-xl px-3 py-2.5 mb-4 flex items-start gap-2"
            style={{ background: accentAlpha(0.06), border: `1px solid ${accentAlpha(0.15)}` }}>
            <Sparkles size={13} style={{ color: colors.accent, marginTop: 2, flexShrink: 0 }} />
            <p className="text-xs" style={{ color: colors.text.muted }}>
              Plan created — record the payment now to keep going, or close and come back to it
              anytime from the Programs list.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            {/* Discount */}
            <div>
              <label className="form-label">Discount (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={discount}
                onChange={e => setDiscount(e.target.value)}
                placeholder="0"
                className="form-input w-full"
              />
              {errors.discount && <p className="form-error">{errors.discount}</p>}
            </div>

            {/* Amount paid */}
            <div>
              <label className="form-label">Amount Paid (₹)</label>
              <div className="relative">
                <IndianRupee size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: colors.text.muted }} />
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={amountPaid}
                  onChange={e => setAmountPaid(e.target.value)}
                  placeholder="0"
                  className="form-input w-full pl-8"
                />
              </div>
              {errors.amount && <p className="form-error">{errors.amount}</p>}
            </div>
          </div>

          {/* Live total preview */}
          <div className="rounded-xl p-3 flex items-center justify-between" style={{ background: accentAlpha(0.06), border: `1px solid ${accentAlpha(0.15)}` }}>
            <div>
              <p className="text-xs" style={{ color: colors.text.muted }}>Total due after discount</p>
              <p className="text-sm font-bold mt-0.5" style={{ color: colors.accent }}>{formatINR(Math.max(0, total))}</p>
            </div>
            <div className="text-right">
              <p className="text-xs" style={{ color: colors.text.muted }}>Remaining</p>
              <p className="text-sm font-bold mt-0.5" style={{ color: parseFloat(amountPaid) >= total ? palette.teal.text : colors.status.warning }}>
                {formatINR(Math.max(0, total - (parseFloat(amountPaid) || 0)))}
              </p>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="form-label">Payment Notes (optional)</label>
            <textarea
              value={paymentNotes}
              onChange={e => setPaymentNotes(e.target.value)}
              rows={2}
              placeholder="e.g. Paid via UPI, receipt #123…"
              className="form-input w-full resize-none"
            />
          </div>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={styles.buttonSecondary}>Cancel</button>
            <button type="submit" disabled={saveMut.isPending} className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50" style={styles.buttonPrimary}>
              {saveMut.isPending ? 'Saving…' : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Session status helpers ─────────────────────────────────────────────────────

const SESSION_DURATION_OPTIONS = [
  { value: 30,  label: '30 min' },
  { value: 45,  label: '45 min' },
  { value: 60,  label: '60 min' },
  { value: 90,  label: '90 min' },
]

const WEEK_DAYS: { value: DayOfWeek; label: string }[] = [
  { value: 'MONDAY',    label: 'Mon' },
  { value: 'TUESDAY',   label: 'Tue' },
  { value: 'WEDNESDAY', label: 'Wed' },
  { value: 'THURSDAY',  label: 'Thu' },
  { value: 'FRIDAY',    label: 'Fri' },
  { value: 'SATURDAY',  label: 'Sat' },
  { value: 'SUNDAY',    label: 'Sun' },
]


function sessionStatusIcon(status: TherapySessionStatus) {
  if (status === 'COMPLETED') return <CheckCircle2 size={13} style={{ color: colors.status.success }} />
  if (status === 'CANCELLED' || status === 'NO_SHOW') return <XCircle size={13} style={{ color: colors.status.danger }} />
  return <Circle size={13} style={{ color: colors.text.dim }} />
}

// ── PatientSwitcher ────────────────────────────────────────────────────────────
// A dropdown replacement for the old left-hand list column: same jump-to-patient
// job, but it costs nothing until opened instead of holding a permanently
// half-empty strip of the page.

function PatientSwitcher({
  patients,
  currentId,
  search,
  onSearch,
}: {
  patients: PatientResponse[]
  currentId: string
  search: string
  onSearch: (v: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  const q = search.trim().toLowerCase()
  const filtered = patients.filter(
    p => !q || `${p.firstName} ${p.lastName}`.toLowerCase().includes(q)
  )

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
        style={{ color: colors.text.muted, border: `1px solid ${border.divider}` }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = colors.accent; (e.currentTarget as HTMLElement).style.borderColor = colors.accent }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = colors.text.muted; (e.currentTarget as HTMLElement).style.borderColor = border.divider }}
      >
        <Users size={13} /> Switch patient
        <span style={{ color: colors.text.dim }}>({patients.length})</span>
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1.5 z-30 w-64 rounded-xl overflow-hidden"
          style={{ background: surface.card, border: border.card, boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }}
        >
          <div className="p-2" style={{ borderBottom: `1px solid ${border.divider}` }}>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: colors.text.dim }} />
              <input
                autoFocus
                className="form-input w-full pl-7 pr-2 py-1.5"
                placeholder="Search patients…"
                value={search}
                onChange={e => onSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="text-xs text-center py-4" style={{ color: colors.text.dim }}>No cases found</p>
            ) : filtered.map(p => {
              const isActive = p.id === currentId
              return (
                <Link
                  key={p.id}
                  to={`/patients/${p.id}`}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors"
                  style={isActive ? { background: accentAlpha(0.10) } : undefined}
                  onMouseEnter={e => { if (!isActive) (e.currentTarget as HTMLElement).style.background = accentAlpha(0.05) }}
                  onMouseLeave={e => { if (!isActive) (e.currentTarget as HTMLElement).style.background = 'transparent' }}
                >
                  <Avatar
                    initials={`${p.firstName[0]}${p.lastName[0] ?? ''}`}
                    size="xs"
                    bold
                    color={{ background: accentAlpha(isActive ? 0.20 : 0.08), color: colors.accent }}
                  />
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="text-[13px] font-medium truncate"
                      style={{ color: isActive ? colors.accent : colors.text.primary }}>
                      {p.firstName} {p.lastName}
                    </p>
                    <p className="text-[11px] truncate" style={{ color: colors.text.dim }}>
                      {STAGE_LABELS[p.stage]}
                    </p>
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ── EnrollmentModal ────────────────────────────────────────────────────────────

function EnrollmentModal({
  subscriptions,
  patientId,
  preselectedSub,
  onClose,
  onCreated,
  continuedFromPayment,
}: {
  subscriptions: SubscriptionResponse[]
  patientId: string
  preselectedSub?: SubscriptionResponse
  onClose: () => void
  onCreated: (enrollment: EnrollmentResponse) => void
  /** Opened automatically right after recording payment — shows a hint that closing
   *  here is fine, the schedule can always be set up later from the Programs list. */
  continuedFromPayment?: boolean
}) {
  // Step 1 fields
  const [subscriptionId, setSubscriptionId]     = useState(
    preselectedSub?.id ?? subscriptions.find(s => s.status === 'ACTIVE')?.id ?? ''
  )
  const [duration, setDuration]                 = useState<number>(45)
  // A plan created with its schedule up front (start date and weekdays, chosen before payment) carries it here; the
  // session count and price it was quoted were worked out from it, so it stays as chosen.
  const [startDate, setStartDate]               = useState(preselectedSub?.plannedStartDate ?? '')
  const [startTime, setStartTime]               = useState('')
  // Defaults to every day — same behaviour as before this existed — and the caller narrows it.
  const [sessionDays, setSessionDays]           = useState<DayOfWeek[]>(
    preselectedSub?.plannedSessionDays?.length ? preselectedSub.plannedSessionDays : WEEK_DAYS.map(d => d.value))
  const scheduleLocked = !!preselectedSub?.plannedStartDate && (preselectedSub.plannedSessionDays?.length ?? 0) > 0
  const [step, setStep]                         = useState<1 | 2>(1)

  // A day the org has marked as a weekly off would never generate a session anyway (see
  // SessionGenerationService) — auto-deselect it in Session Days so picking it isn't a silent
  // no-op, and disable its chip so it can't be re-selected.
  const { data: weeklyOffDays = [] } = useQuery({
    queryKey: ['organisation', 'weekly-off-days'],
    queryFn: organisationApi.getWeeklyOffDays,
  })
  useEffect(() => {
    setSessionDays(prev => {
      if (scheduleLocked) return prev
      // Only while every day is still selected — the moment the caller deselects
      // one themselves, stop overwriting their choice.
      if (prev.length !== WEEK_DAYS.length) return prev
      return WEEK_DAYS.map(d => d.value).filter(d => !weeklyOffDays.includes(d))
    })
  }, [weeklyOffDays, scheduleLocked])

  const [availableTherapists, setAvailableTherapists] = useState<AvailableTherapistResponse[]>([])
  const [selectedTherapistId, setSelectedTherapistId] = useState('')
  const [findingTherapists, setFindingTherapists]     = useState(false)
  const [step1Errors, setStep1Errors]           = useState<Record<string, string>>({})
  const [formError, setFormError]               = useState<string | null>(null)
  const qc = useQueryClient()

  const createMut = useMutation({
    mutationFn: (data: CreateEnrollmentRequest) => enrollmentsApi.create(data),
    onSuccess: (enrollment) => { onCreated(enrollment) },
    onError: (err) => {
      const axiosErr = err as import('axios').AxiosError
      const status = axiosErr?.response?.status
      // 409 = this program is already enrolled; no response at all = the request may have gone
      // through but the reply was lost (timeout / dropped connection). Either way the enrollment
      // may well exist now, so say so gently and refresh the page's data in the background
      // rather than inviting a retry that would double-book the sessions.
      if (status === 409 || !axiosErr?.response) {
        setFormError(
          status === 409
            ? 'This program is already enrolled. We’re refreshing the page so you can see it.'
            : 'We couldn’t confirm the enrollment — it may have gone through. We’re refreshing the page to check before you try again.'
        )
        qc.invalidateQueries({ queryKey: ['enrollments', patientId] })
        qc.invalidateQueries({ queryKey: ['subscriptions', patientId] })
        qc.invalidateQueries({ queryKey: ['patients', patientId] })
        qc.invalidateQueries({ queryKey: ['therapy-sessions-cal'] })
        return
      }
      setFormError(getApiError(err, 'Failed to create enrollment'))
    },
  })

  const toggleSessionDay = (day: DayOfWeek) => {
    setSessionDays(prev => prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day])
  }

  const validateStep1 = () => {
    const e: Record<string, string> = {}
    if (!subscriptionId) e.sub = 'Select a subscription'
    if (!startDate) e.date = 'Select a start date'
    if (!startTime) e.time = 'Select a time'
    if (sessionDays.length === 0) e.days = 'Select at least one day'
    setStep1Errors(e)
    return Object.keys(e).length === 0
  }

  const handleFindTherapists = async () => {
    if (!validateStep1()) return
    setFormError(null)
    setFindingTherapists(true)
    try {
      const therapists = await enrollmentsApi.getAvailableTherapists({
        startTime,
        durationMinutes: duration,
        startDate,
      })
      setAvailableTherapists(therapists)
      setStep(2)
    } catch {
      setFormError('Failed to fetch available therapists')
    } finally {
      setFindingTherapists(false)
    }
  }

  const handleConfirm = () => {
    if (!selectedTherapistId) { setFormError('Select a therapist'); return }
    setFormError(null)
    createMut.mutate({
      subscriptionId,
      patientId,
      therapistId: selectedTherapistId,
      sessionDurationMinutes: duration,
      startDate,
      startTime,
      sessionDays,
      // No end date sent — the server derives it from the start date and the
      // number of sessions in the plan. Review meetings are set up as their own
      // step right after this, not bundled into enrollment creation.
    })
  }

  const paidSubs = subscriptions.filter(s => s.status === 'ACTIVE')

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" style={styles.modalBackdrop}>
      {/* Wide enough for a two-column form, and capped so a long form scrolls
          inside the card instead of running off the bottom of the screen. */}
      <div
        className="relative w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl p-5 md:p-6 max-h-[92vh] sm:max-h-[88vh] overflow-y-auto"
        style={styles.modal}
      >

        {/* Header */}
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            {step === 2 && (
              <button onClick={() => setStep(1)} className="p-1.5 rounded-lg" style={{ color: colors.text.muted }}>
                <ChevronRight size={14} className="rotate-180" />
              </button>
            )}
            <h2 className="text-base font-semibold" style={{ color: colors.text.heading }}>
              {step === 1 ? 'New Enrollment' : 'Select Therapist'}
            </h2>
          </div>
          <button onClick={onClose} className="p-2.5 rounded-lg transition-colors" style={{ color: colors.text.muted }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.08)}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}>
            <X size={16} />
          </button>
        </div>

        {/* Step indicator */}
        <div className="flex gap-1.5 mb-5 mt-1">
          {[1, 2].map(n => (
            <div key={n} className="h-1 flex-1 rounded-full transition-all"
              style={{ background: n <= step ? colors.accent : border.divider }} />
          ))}
        </div>

        {formError && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm mb-4"
            style={{ background: dangerAlpha(0.10), border: `1px solid ${dangerAlpha(0.25)}`, color: colors.status.danger }}>
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {/* ── Step 1: Slot details ── */}
        {step === 1 && (
          <div className="flex flex-col gap-4">
            {continuedFromPayment && (
              <div className="rounded-xl px-3 py-2.5 flex items-start gap-2"
                style={{ background: accentAlpha(0.06), border: `1px solid ${accentAlpha(0.15)}` }}>
                <Sparkles size={13} style={{ color: colors.accent, marginTop: 2, flexShrink: 0 }} />
                <p className="text-xs" style={{ color: colors.text.muted }}>
                  Payment recorded — set up the schedule now, or close and come back to it
                  anytime from the Programs list.
                </p>
              </div>
            )}
            {/* Subscription — locked when pre-selected, dropdown otherwise */}
            {preselectedSub ? (
              <div className="rounded-xl px-4 py-3 flex items-center gap-3"
                style={{ background: accentAlpha(0.06), border: `1px solid ${accentAlpha(0.18)}` }}>
                <BookOpen size={15} style={{ color: colors.accent, flexShrink: 0 }} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold" style={{ color: colors.text.heading }}>
                    {preselectedSub.programName}
                  </p>
                  <p className="text-xs" style={{ color: colors.text.muted }}>
                    {preselectedSub.numSessions} sessions · {formatINR(preselectedSub.perSessionCost)}/session
                  </p>
                </div>
                <span className="text-[11.5px] font-bold px-2 py-0.5 rounded-full uppercase"
                  style={{ background: accentAlpha(0.12), color: colors.accent }}>Paid</span>
              </div>
            ) : (
              <div>
                <label className="form-label">Subscription</label>
                <select value={subscriptionId} onChange={e => setSubscriptionId(e.target.value)} className="form-input w-full">
                  <option value="">Select subscription…</option>
                  {paidSubs.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.programName} · {s.numSessions} sessions
                    </option>
                  ))}
                </select>
                {step1Errors.sub && <p className="form-error">{step1Errors.sub}</p>}
              </div>
            )}

            {/* Schedule — two columns on anything wider than a phone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
              {/* Duration — quick-pick chips, or type any value */}
              <div>
                <label className="form-label">Session Duration</label>
                <div className="flex gap-1.5 mb-2 flex-wrap">
                  {SESSION_DURATION_OPTIONS.map(o => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => setDuration(o.value)}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                      style={{
                        background: duration === o.value ? accentAlpha(0.12) : surface.filterStrip,
                        color: duration === o.value ? colors.accent : colors.text.muted,
                        border: `1px solid ${duration === o.value ? accentAlpha(0.3) : 'transparent'}`,
                      }}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min={5} max={240} step={5} value={duration}
                    onChange={e => setDuration(Math.max(5, Number(e.target.value) || 0))}
                    className="form-input w-full"
                  />
                  <span className="text-xs whitespace-nowrap" style={{ color: colors.text.muted }}>min</span>
                </div>
              </div>

              {/* Time */}
              <TimePicker
                label="Start Time"
                value={startTime}
                onChange={setStartTime}
                error={step1Errors.time}
              />

              {/* Start date — the plan's end is derived from this plus the session count */}
              <div>
                <label className="form-label">Start Date</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} disabled={scheduleLocked}
                  className="form-input w-full disabled:opacity-70" />
                {step1Errors.date && <p className="form-error">{step1Errors.date}</p>}
              </div>
            </div>

            {/* Session days — which weekdays sessions land on; holidays and the org's own
                weekly off days are always skipped regardless of what's picked here. */}
            <div>
              <label className="form-label">Session Days</label>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map(d => {
                  const active = sessionDays.includes(d.value)
                  const isWeeklyOff = weeklyOffDays.includes(d.value)
                  return (
                    <button
                      key={d.value}
                      type="button"
                      disabled={isWeeklyOff || scheduleLocked}
                      onClick={() => toggleSessionDay(d.value)}
                      title={isWeeklyOff ? 'Weekly off day for this organisation' : undefined}
                      className="rounded-full px-3 py-1.5 text-xs font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={active ? styles.filterTabActive : styles.filterTabInactive}
                    >
                      {d.label}
                    </button>
                  )
                })}
              </div>
              {step1Errors.days && <p className="form-error">{step1Errors.days}</p>}
              {scheduleLocked && (
                <p className="text-xs mt-1.5" style={{ color: colors.text.dim }}>
                  The start date and days were chosen when the program was created, and the session count and price
                  were worked out from them. Use Edit Schedule on the plan afterwards to change them.
                </p>
              )}
            </div>

            <p className="text-[12.65px] -mt-1" style={{ color: colors.text.dim }}>
              Review meetings are set up as their own step right after the therapist is confirmed.
            </p>

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={styles.buttonSecondary}>Cancel</button>
              <button
                type="button"
                onClick={handleFindTherapists}
                disabled={findingTherapists}
                className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50"
                style={styles.buttonPrimary}
              >
                {findingTherapists ? 'Searching…' : 'Find Therapists →'}
              </button>
            </div>
          </div>
        )}

        {/* ── Step 2: Choose therapist ── */}
        {step === 2 && (
          <div className="flex flex-col gap-4">
            {availableTherapists.length === 0 ? (
              <div className="rounded-xl p-4 text-center" style={{ background: surface.filterStrip }}>
                <p className="text-sm font-medium mb-1" style={{ color: colors.text.heading }}>No therapists available</p>
                <p className="text-xs" style={{ color: colors.text.muted }}>
                  No therapist has a slot covering {formatTimeStr(startTime)} for {duration} min on {startDate}, or all are on leave.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {availableTherapists.map(t => {
                  const selected = selectedTherapistId === t.userId
                  return (
                    <button
                      key={t.userId}
                      type="button"
                      onClick={() => setSelectedTherapistId(t.userId)}
                      className="w-full flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all"
                      style={{
                        background: selected ? accentAlpha(0.10) : surface.filterStrip,
                        border: `1px solid ${selected ? colors.accent : 'transparent'}`,
                      }}
                    >
                      <Avatar
                        initials={`${t.firstName[0]}${t.lastName[0] ?? ''}`}
                        name={`${t.firstName} ${t.lastName}`}
                        bold
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{t.firstName} {t.lastName}</p>
                        <p className="text-xs truncate" style={{ color: colors.text.muted }}>{t.clinicName}</p>
                      </div>
                      {selected && <CheckCircle2 size={16} className="ml-auto flex-shrink-0" style={{ color: colors.accent }} />}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setStep(1)} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={styles.buttonSecondary}>Back</button>
              {availableTherapists.length > 0 && (
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={!selectedTherapistId || createMut.isPending}
                  className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50"
                  style={styles.buttonPrimary}
                >
                  {createMut.isPending ? 'Enrolling…' : 'Confirm Enrollment'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Tab config ─────────────────────────────────────────────────────────────────

const TABS = ['Overview', 'Therapy', 'IEP', 'Activities', 'Assessments', 'Baseline Report', 'Media & Notes', 'Activity Log'] as const
type Tab = typeof TABS[number]

// ── Assessments tab (switched by an inner sub-tab) ───────────────────────────

const ASSESSMENT_TABS: { type: AssessmentType; label: string; title: string; description: string }[] = [
  { type: 'ISAA', label: 'Indian Scale for Assessment of Autism', title: 'Indian Scale for Assessment of Autism',
    description: 'Indian Scale for Assessment of Autism — 40 items across 6 domains' },
  { type: 'PRBA', label: 'Pre-Requisite Behavior Assessment', title: 'Pre-Requisite Behavior Assessment',
    description: 'Pre-Requisite Behavior Assessment — 20 items across 6 sections' },
  { type: 'MCHAT_R', label: 'M-CHAT-R', title: 'M-CHAT-R',
    description: 'Modified Checklist for Autism in Toddlers, Revised — 20-item Yes/No screener' },
  { type: 'ADL', label: 'ADL Assessment', title: 'ADL Assessment',
    description: 'Activities of Daily Living checklist across 30 domains' },
  { type: 'PRE_ASSESSMENT_FORM', label: 'Pre Assessment Form', title: 'Pre Assessment Form',
    description: 'Intake questionnaire completed ahead of a child’s first assessment' },
]

function AssessmentsTab({ patientId, readOnly = false }: { patientId: string; readOnly?: boolean }) {
  const [sub, setSub] = useUrlTab<AssessmentType>(ASSESSMENT_TABS.map(t => t.type), 'ISAA', { param: 'assessment' })
  const active = ASSESSMENT_TABS.find(t => t.type === sub)!

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap">
        {ASSESSMENT_TABS.map(t => (
          <button
            key={t.type}
            onClick={() => setSub(t.type)}
            className="flex-shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors"
            style={sub === t.type ? styles.filterTabActive : styles.filterTabInactive}
          >
            {t.label}
          </button>
        ))}
      </div>

      <AssessmentTab patientId={patientId} type={active.type} title={active.title} description={active.description} readOnly={readOnly} />
    </div>
  )
}

// ── Concerns banner ──────────────────────────────────────────────────────────

function ConcernsBanner({ patientId, canAct }: { patientId: string; canAct: boolean }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [resolving, setResolving] = useState<ConcernResponse | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const { data: concerns = [] } = useQuery({
    queryKey: ['enrollment-concerns', patientId],
    queryFn: () => concernsApi.list({ patientId }),
  })
  const open = concerns.filter(c => c.status !== 'RESOLVED')
  const resolved = concerns.filter(c => c.status === 'RESOLVED')

  const ackMut = useMutation({
    mutationFn: (id: string) => concernsApi.acknowledge(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['enrollment-concerns', patientId] }); toast('Concern acknowledged', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to acknowledge'), 'error'),
  })

  if (open.length === 0 && resolved.length === 0) return null

  return (
    <div className="space-y-3">
      {open.length > 0 && (
        <div className="rounded-xl p-4 space-y-3" style={{ background: warningAlpha(0.08), border: `1px solid ${warningAlpha(0.25)}` }}>
          <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5" style={{ color: colors.status.warning }}>
            <AlertTriangle size={13} /> {open.length} open concern{open.length === 1 ? '' : 's'}
          </p>
          <div className="space-y-2">
            {open.map(c => (
              <div key={c.id} className="rounded-lg p-3" style={{ background: surface.card }}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold" style={{ color: colors.text.heading }}>{c.programName}</p>
                    <p className="text-sm mt-0.5" style={{ color: colors.text.primary }}>{c.description}</p>
                    <p className="text-[11px] mt-1" style={{ color: colors.text.dim }}>
                      Raised {formatDateStr(c.raisedAt)} · {c.status === 'ACKNOWLEDGED' ? 'Acknowledged' : 'Open'}
                    </p>
                  </div>
                  {canAct && (
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {c.status === 'OPEN' && (
                        <button
                          onClick={() => ackMut.mutate(c.id)}
                          className="text-[11.5px] font-semibold px-2 py-1 rounded-lg"
                          style={{ color: colors.accent, background: accentAlpha(0.10) }}
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        onClick={() => setResolving(c)}
                        className="text-[11.5px] font-semibold px-2 py-1 rounded-lg"
                        style={{ color: colors.status.success, background: successAlpha(0.10) }}
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {resolved.length > 0 && (
        <div className="rounded-xl" style={{ background: surface.card, border: `1px solid ${border.divider}` }}>
          <button
            onClick={() => setShowHistory(s => !s)}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-medium"
            style={{ color: colors.text.muted }}
          >
            <span>Past concerns ({resolved.length})</span>
            <ChevronDown size={14} style={{ transform: showHistory ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s' }} />
          </button>
          {showHistory && (
            <div className="space-y-2 px-4 pb-4">
              {resolved.map(c => (
                <div key={c.id} className="rounded-lg p-3" style={{ background: accentAlpha(0.04) }}>
                  <p className="text-xs font-semibold" style={{ color: colors.text.heading }}>{c.programName}</p>
                  <p className="text-sm mt-0.5" style={{ color: colors.text.primary }}>{c.description}</p>
                  {c.resolutionNotes && (
                    <p className="text-sm mt-1.5 rounded-lg px-2.5 py-1.5" style={{ background: successAlpha(0.08), color: colors.text.primary }}>
                      {c.resolutionNotes}
                    </p>
                  )}
                  <p className="text-[11px] mt-1.5" style={{ color: colors.text.dim }}>
                    Raised {formatDateStr(c.raisedAt)}
                    {c.resolvedAt && ` · Resolved ${formatDateStr(c.resolvedAt)}`}
                    {c.resolvedByFirstName && ` by ${c.resolvedByFirstName} ${c.resolvedByLastName ?? ''}`.trimEnd()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {resolving && (
        <ResolveConcernModal
          concern={resolving}
          onClose={() => setResolving(null)}
          onResolved={() => {
            setResolving(null)
            qc.invalidateQueries({ queryKey: ['enrollment-concerns', patientId] })
            toast('Concern resolved', 'success')
          }}
        />
      )}
    </div>
  )
}

// ── Discharge ─────────────────────────────────────────────────────────────────

function CriteriaChip({ label, value, met }: { label: string; value: string; met: boolean | null }) {
  return (
    <div className="rounded-lg p-2.5" style={{ background: accentAlpha(0.05) }}>
      <p className="text-[11px]" style={{ color: colors.text.dim }}>{label}</p>
      <p className="text-sm font-semibold" style={{ color: met ? palette.green.text : colors.text.primary }}>
        {value}
      </p>
    </div>
  )
}

function DischargeModal({ patientId, patientName, onClose }: { patientId: string; patientName: string; onClose: () => void }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const { data: preview, isLoading } = useQuery({
    queryKey: ['discharge-preview', patientId],
    queryFn: () => dischargeApi.preview(patientId),
  })

  const dischargeMut = useMutation({
    mutationFn: () => dischargeApi.create(patientId, notes || undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patients', patientId] })
      qc.invalidateQueries({ queryKey: ['discharge-history', patientId] })
      toast('Case discharged', 'success')
      onClose()
    },
    onError: (err) => setFormError(getApiError(err, 'Failed to discharge patient')),
  })

  return (
    <Modal open onClose={onClose} title={`Discharge ${patientName}`} size="lg" error={formError}>
      {isLoading ? (
        <p className="py-8 text-center text-sm" style={{ color: colors.text.muted }}>Loading…</p>
      ) : !preview || preview.enrollments.length === 0 ? (
        <p className="py-8 text-center text-sm" style={{ color: colors.text.muted }}>
          This patient has no active or completed programs to discharge.
        </p>
      ) : (
        <div className="space-y-4">
          {!preview.allCriteriaMet && (
            <div className="rounded-lg p-3 flex items-start gap-2" style={{ background: warningAlpha(0.10) }}>
              <AlertTriangle size={15} style={{ color: colors.status.warning, flexShrink: 0, marginTop: 2 }} />
              <p className="text-xs" style={{ color: colors.text.primary }}>
                Not every program in this episode meets its success criteria yet. You can still discharge — this will be reflected in the report.
              </p>
            </div>
          )}
          <div className="space-y-3">
            {preview.enrollments.map(e => (
              <div key={e.enrollmentId} className="rounded-xl p-3" style={{ background: surface.rowHover }}>
                <p className="text-sm font-semibold" style={{ color: colors.text.heading }}>{e.programName}</p>
                <p className="text-xs mb-2" style={{ color: colors.text.muted }}>{e.therapistName}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <CriteriaChip label="Goal mastery" met={e.criteria.goalMasteryMet}
                    value={e.criteria.goalMasteryPct !== null ? `${e.criteria.goalMasteryPct}%` : 'No data'} />
                  <CriteriaChip label="Parent satisfaction" met={e.criteria.parentSatisfactionMet}
                    value={e.criteria.parentSatisfactionPct !== null ? `${Math.round(e.criteria.parentSatisfactionPct)}%` : 'No data'} />
                  <CriteriaChip label="Therapist sign-off" met={e.criteria.therapistSignedOff}
                    value={e.criteria.therapistSignedOff ? 'Confirmed' : 'Pending'} />
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <label className="form-label">Discharge notes (optional)</label>
            <textarea
              className="form-input"
              rows={3}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Anything worth recording about this discharge"
            />
          </div>
          <div className="flex items-center gap-2 justify-end pt-2 border-t" style={{ borderColor: border.divider }}>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="danger" onClick={() => { setFormError(null); dischargeMut.mutate() }} loading={dischargeMut.isPending}>
              Confirm Discharge
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function DischargeHistoryPanel({ patientId }: { patientId: string }) {
  const { toast } = useToast()
  const { data: records = [] } = useQuery({
    queryKey: ['discharge-history', patientId],
    queryFn: () => dischargeApi.list(patientId),
  })

  const downloadMut = useMutation({
    mutationFn: (dischargeId: string) => dischargeApi.pdfUrl(patientId, dischargeId),
    onSuccess: (url) => viewFile(url),
    onError: (err) => toast(getApiError(err, 'Failed to prepare PDF'), 'error'),
  })

  if (records.length === 0) return null

  return (
    <Card>
      <h2 className="text-sm font-semibold mb-3 flex items-center gap-1.5" style={{ color: colors.text.heading }}>
        <LogOut size={14} /> Discharge History
      </h2>
      <div className="space-y-2">
        {records.map(r => (
          <div key={r.id} className="rounded-xl p-3 flex items-center justify-between gap-3 flex-wrap" style={{ background: surface.rowHover }}>
            <div className="min-w-0">
              <p className="text-sm font-semibold" style={{ color: colors.text.heading }}>
                {formatDateStr(r.dischargeDate)}
                <span className="ml-2 text-xs font-normal" style={{ color: r.overallSuccessful ? palette.green.text : colors.text.muted }}>
                  {r.overallSuccessful ? 'Successful Completion' : 'Discharged'}
                </span>
              </p>
              <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
                {r.enrollments.map(e => e.programName).join(', ') || 'No programs on record'} · by {r.dischargedByName}
              </p>
            </div>
            <button
              onClick={() => downloadMut.mutate(r.id)}
              disabled={downloadMut.isPending}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg flex-shrink-0"
              style={{ color: colors.accent, background: accentAlpha(0.10) }}
            >
              <Download size={12} /> PDF
            </button>
          </div>
        ))}
      </div>
    </Card>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { toast } = useToast()
  const { user, activeRole } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [editModal,        setEditModal]        = useState(false)
  const [editError,        setEditError]        = useState<string | null>(null)
  const [deleteConfirm,    setDeleteConfirm]    = useState(false)
  const [deleteError,      setDeleteError]      = useState<string | null>(null)
  const [conditionModal,       setConditionModal]       = useState(false)
  const [conditionError,       setConditionError]       = useState<string | null>(null)
  const [selectedConditionIds, setSelectedConditionIds] = useState<string[]>([])
  const [parentModal,      setParentModal]      = useState(false)
  const [parentError,      setParentError]      = useState<string | null>(null)
  const [therapistModal,   setTherapistModal]   = useState(false)
  const [therapistError,   setTherapistError]   = useState<string | null>(null)

  useEffect(() => { if (editModal) setEditError(null) }, [editModal])
  useEffect(() => { if (deleteConfirm) setDeleteError(null) }, [deleteConfirm])
  useEffect(() => { if (conditionModal) setConditionError(null) }, [conditionModal])
  useEffect(() => { if (parentModal) setParentError(null) }, [parentModal])
  useEffect(() => { if (therapistModal) setTherapistError(null) }, [therapistModal])
  const [subModal,         setSubModal]         = useState(false)
  const [paymentTarget,    setPaymentTarget]    = useState<SubscriptionResponse | null>(null)
  const [mockPayTarget,    setMockPayTarget]    = useState<SubscriptionResponse | null>(null)
  const [enrollForSub,     setEnrollForSub]     = useState<SubscriptionResponse | null>(null)
  const [scheduleReviewFor, setScheduleReviewFor] = useState<EnrollmentResponse | null>(null)
  // Whether the payment/enrollment/review-schedule modal above was opened automatically as
  // the next step of the Add Program → Record Payment → Schedule → Review flow, rather than
  // clicked directly — only then do we show the "you can close this and continue later" hint.
  const [paymentContinuation, setPaymentContinuation] = useState(false)
  const [enrollContinuation,  setEnrollContinuation]  = useState(false)
  const [reviewContinuation,  setReviewContinuation]  = useState(false)
  const [changeTherapistFor, setChangeTherapistFor] = useState<EnrollmentResponse | null>(null)
  const [editScheduleFor, setEditScheduleFor] = useState<EnrollmentResponse | null>(null)
  const [renewFor, setRenewFor] = useState<{ enrollment: EnrollmentResponse; subscription: SubscriptionResponse } | null>(null)
  const [bookSessionFor,   setBookSessionFor]   = useState<EnrollmentResponse | null>(null)
  // Program cards start collapsed so more of them fit on screen at once — expanded
  // per-card by clicking its chevron.
  const [expandedSubs,     setExpandedSubs]     = useState<Set<string>>(new Set())
  const toggleSubExpanded = (subId: string) =>
    setExpandedSubs(prev => {
      const next = new Set(prev)
      next.has(subId) ? next.delete(subId) : next.add(subId)
      return next
    })
  // The tab (and the Assessments sub-tab) live in the URL, so a reload or Back lands on the same one.
  const [tabParam,         setActiveTab]        = useUrlTab<Tab>(TABS, 'Overview', { reset: ['assessment'] })
  const [conditionsPage,   setConditionsPage]   = useState(0)
  const [sidebarSearch,    setSidebarSearch]    = useState('')
  const [dischargeModal,   setDischargeModal]   = useState(false)
  const [markInactiveConfirm, setMarkInactiveConfirm] = useState(false)

  // Derive role early so queries can use it as a gate
  const currentRoleEarly = activeRole ?? user?.role
  const isParentRole = currentRoleEarly === 'PARENT'

  // OFFICE_ADMIN runs onboarding/scheduling, not clinical documentation — only the
  // administrative/operational tabs are shown, plus Assessments, Baseline Report and IEP as
  // view-only (AssessmentTab/BaselineReportTab/IEPTab each gate their own create/edit UI by
  // role). Per-case Activities and Media & Notes stay hidden (no backend access to them).
  const visibleTabs: Tab[] = currentRoleEarly === 'OFFICE_ADMIN'
    ? TABS.filter(t => t === 'Overview' || t === 'Therapy' || t === 'Assessments' || t === 'Baseline Report' || t === 'IEP')
    // Baseline Report is clinical staff shorthand (domain scores, not parent-legible) — kept
    // off the Parent's case view the same way Progress was pulled from their sidebar.
    : isParentRole
    ? TABS.filter(t => t !== 'Baseline Report')
    : [...TABS]
  // Activity Log (who changed what on this case) is for the Business Owner only.
  const tabsForRole = visibleTabs.filter(t => t !== 'Activity Log' || currentRoleEarly === 'BUSINESS_OWNER')
  // A tab this role can't see (from a stale or shared link) falls back to the first one it can.
  const activeTab: Tab = tabsForRole.includes(tabParam) ? tabParam : tabsForRole[0]

  const { data: patient, isLoading } = useQuery({
    queryKey: ['patients', id],
    queryFn: () => patientsApi.get(id!),
    enabled: !!id,
  })
  const { data: conditions } = useQuery({ queryKey: ['conditions'], queryFn: conditionsApi.list })
  const { data: clinics }    = useQuery({ queryKey: ['clinics'],    queryFn: clinicsApi.list })

  // Sidebar patient list — PARENT cannot call GET /patients (403), skip it
  const { data: allPatients = [] } = useQuery({
    queryKey: ['patients'],
    queryFn: patientsApi.list,
    staleTime: 2 * 60 * 1000,
    enabled: !isParentRole,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['patients', id] })

  // Delete patient
  const deletePatientMut = useMutation({
    mutationFn: () => patientsApi.delete(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['patients'] })
      navigate(ROUTES.patients)
    },
    onError: (err) => setDeleteError(getApiError(err, 'Failed to delete patient')),
  })

  // Stage mutation
  const stageMutation = useMutation({
    mutationFn: (stage: PatientStage) => patientsApi.updateStage(id!, stage),
    onSuccess: () => { refresh(); toast('Stage updated', 'success') },
    onError:   (err) => toast(getApiError(err, 'Failed to update stage'), 'error'),
  })

  // Mark case active/inactive — independent of stage, for a case that never fully enrolled
  const setActiveMutation = useMutation({
    mutationFn: (active: boolean) => patientsApi.setActive(id!, active),
    onSuccess: (_, active) => {
      refresh()
      queryClient.invalidateQueries({ queryKey: ['therapy-sessions-cal'] })
      setMarkInactiveConfirm(false)
      toast(active ? 'Case marked active — cancelled sessions restored' : 'Case marked inactive — upcoming sessions cancelled', 'success')
    },
    onError: (err) => toast(getApiError(err, 'Failed to update case status'), 'error'),
  })

  // Condition mutations
  const conditionForm = useForm<{ diagnosedAt: string; notes: string }>()
  const addConditionMutation = useMutation({
    mutationFn: async ({ conditionIds, diagnosedAt, notes }: { conditionIds: string[]; diagnosedAt?: string; notes?: string }) => {
      for (const conditionId of conditionIds) {
        await patientsApi.addCondition(id!, { conditionId, diagnosedAt: diagnosedAt || undefined, notes: notes || undefined })
      }
    },
    onSuccess: () => {
      refresh()
      toast('Condition(s) added', 'success')
      setConditionModal(false)
      setSelectedConditionIds([])
      conditionForm.reset()
    },
    onError: (err) => setConditionError(getApiError(err, 'Failed to add condition')),
  })
  const removeConditionMutation = useMutation({
    mutationFn: (conditionId: string) => patientsApi.removeCondition(id!, conditionId),
    onSuccess: () => { refresh(); toast('Condition removed', 'success') },
  })

  // Parent mutations
  const [selectedParent, setSelectedParent] = useState<UserResponse | null>(null)
  const linkParentMutation = useMutation({
    mutationFn: (d: LinkParentRequest) => patientsApi.linkParent(id!, d),
    onSuccess: () => { refresh(); toast('Parent linked', 'success'); setParentModal(false); setSelectedParent(null) },
    onError: (e) => setParentError(getApiError(e, 'Failed to link parent')),
  })
  const unlinkParentMutation = useMutation({
    mutationFn: (parentId: string) => patientsApi.unlinkParent(id!, parentId),
    onSuccess: () => { refresh(); toast('Parent unlinked', 'success') },
  })

  // Parent invite (for someone without an account yet)
  const [parentMode,   setParentMode]   = useState<'existing' | 'invite'>('existing')
  const [inviteEmail,  setInviteEmail]  = useState('')
  const [inviteLink,   setInviteLink]   = useState<string | null>(null)
  const [existingUserFound, setExistingUserFound] = useState<InviteParentResponse['existingUser']>(null)
  const inviteParentMutation = useMutation({
    mutationFn: (email: string) => patientsApi.inviteParent(id!, { email }),
    onSuccess: (res) => {
      if (res.existingUser) { setExistingUserFound(res.existingUser); return }
      setInviteLink(res.inviteLink); toast('Invite sent', 'success')
    },
    onError: (e) => setParentError(getApiError(e, 'Failed to send invite')),
  })
  const linkExistingUserMutation = useMutation({
    mutationFn: (userId: string) => patientsApi.linkExistingUserAsParent(id!, { parentId: userId }),
    onSuccess: () => { refresh(); toast('Linked as parent', 'success'); closeParentModal() },
    onError: (e) => setParentError(getApiError(e, 'Failed to link as parent')),
  })
  const closeParentModal = () => {
    setParentModal(false); setSelectedParent(null)
    setParentMode('existing'); setInviteEmail(''); setInviteLink(null); setExistingUserFound(null)
  }

  // Therapist mutations
  const [selectedTherapist, setSelectedTherapist] = useState<UserResponse | null>(null)
  const assignTherapistMutation = useMutation({
    mutationFn: (d: AssignTherapistRequest) => patientsApi.assignTherapist(id!, d),
    onSuccess: () => { refresh(); toast('Therapist assigned', 'success'); setTherapistModal(false); setSelectedTherapist(null) },
    onError: (e) => setTherapistError(getApiError(e, 'Failed to assign therapist')),
  })
  const unassignTherapistMutation = useMutation({
    mutationFn: (therapistId: string) => patientsApi.unassignTherapist(id!, therapistId),
    onSuccess: () => { refresh(); toast('Therapist unassigned', 'success') },
  })

  // Subscriptions query + mutations
  const { data: subscriptions = [], refetch: refetchSubs } = useQuery({
    queryKey: ['subscriptions', id],
    queryFn: () => subscriptionsApi.listForPatient(id!),
    enabled: !!id,
    staleTime: 2 * 60 * 1000,
  })

  const cancelSubMutation = useMutation({
    mutationFn: (subId: string) => subscriptionsApi.cancel(subId),
    onSuccess: () => { refetchSubs(); toast('Subscription cancelled', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to cancel subscription'), 'error'),
  })

  // Enrollments query + mutations
  const { data: enrollments = [], refetch: refetchEnrollments } = useQuery({
    queryKey: ['enrollments', id],
    queryFn: () => enrollmentsApi.listForPatient(id!),
    enabled: !!id,
    staleTime: 2 * 60 * 1000,
  })
  const activeEnrollments = enrollments.filter(e => e.status === 'ACTIVE')

  const cancelEnrollmentMutation = useMutation({
    mutationFn: (enrollId: string) => enrollmentsApi.cancel(enrollId),
    onSuccess: () => { refetchEnrollments(); toast('Enrollment cancelled', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to cancel enrollment'), 'error'),
  })

  const editForm = useForm<{ firstName: string; lastName: string; dateOfBirth: string; gender: string; notes: string }>()
  const updatePatientMutation = useMutation({
    mutationFn: (data: { firstName: string; lastName: string; dateOfBirth: string; gender: string; notes: string }) =>
      patientsApi.update(id!, {
        firstName:   data.firstName   || undefined,
        lastName:    data.lastName    || undefined,
        dateOfBirth: data.dateOfBirth || undefined,
        gender:      (data.gender as 'MALE' | 'FEMALE' | 'OTHER') || undefined,
        notes:       data.notes       || undefined,
      }),
    onSuccess: () => { refresh(); toast('Case details updated', 'success'); setEditModal(false) },
    onError:   (err) => setEditError(getApiError(err, 'Failed to update patient')),
  })

  if (isLoading) return <PageLoader />
  if (!patient)  return <p className="text-sm" style={{ color: colors.text.muted }}>Case not found</p>

  const conditionOptions = (conditions ?? [])
    .filter((c) => !patient.conditions.some((pc) => pc.id === c.id))
    .map((c) => ({ value: c.id, label: c.name }))
  const clinicName = clinics?.find((c) => c.id === patient.clinicId)?.name ?? '—'

  const currentRole = currentRoleEarly
  const isParent            = isParentRole
  // Therapists never see payment/charge information anywhere in a case — clinical role,
  // not billing — so this gates the payment status badge, amounts, and payment prompts below.
  const isTherapist         = currentRole === 'THERAPIST'
  const isOfficeAdmin       = currentRole === 'OFFICE_ADMIN'
  // A discharged case is read-only throughout — the one exception is re-enrolling (starting a
  // new program), which admin roles can still do via canManageSubs, canRecordPayment and
  // canCreateEnrollment below (deliberately NOT ANDed with !isDischarged, since "Enroll Again"
  // runs the same subscription → payment → enrollment chain as a new case, and the enrollment
  // step is what reactivates the patient server-side — see EnrollmentModal's onCreated, which
  // refetches the patient so isDischarged flips false and the rest of the profile unlocks).
  const isDischarged        = patient.stage === 'DISCHARGED'
  const canChangeStage      = ['BUSINESS_OWNER', 'CLINIC_HEAD', 'OFFICE_ADMIN'].includes(currentRole ?? '')
  const canManageSubs       = ['BUSINESS_OWNER', 'CLINIC_HEAD', 'OFFICE_ADMIN'].includes(currentRole ?? '')
  const canRecordPayment    = ['CLINIC_HEAD', 'BUSINESS_OWNER', 'OFFICE_ADMIN'].includes(currentRole ?? '')
  const canCreateEnrollment = ['CLINIC_HEAD', 'BUSINESS_OWNER', 'OFFICE_ADMIN'].includes(currentRole ?? '')
  const canEditDetails      = ['BUSINESS_OWNER', 'CLINIC_HEAD', 'OFFICE_ADMIN'].includes(currentRole ?? '') && !isDischarged
  const canDelete           = currentRole === 'BUSINESS_OWNER' && !isDischarged
  // Review-meeting feedback content stays clinic-staff-only even though Office Admin
  // can schedule the meetings themselves — see ReviewMeetingsPanel's canSeeFeedback.
  // Viewing stays open on a discharged case (read-only browsing); writing does not.
  const canSeeReviewFeedback = ['CLINIC_HEAD', 'BUSINESS_OWNER'].includes(currentRole ?? '')
  const canWriteReviewFeedback = canSeeReviewFeedback && !isDischarged
  const hasActiveSubscription = subscriptions.some(s => s.status === 'ACTIVE')

  // Shared remove-button style (hover via event handlers)
  const removeBtn = (onClick: () => void) => (
    <button
      onClick={onClick}
      className="ml-2 rounded-lg p-1.5 transition-colors flex-shrink-0"
      style={{ color: colors.text.dim }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.color = colors.status.danger
        ;(e.currentTarget as HTMLElement).style.background = 'dangerAlpha(0.08)'
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.color = colors.text.dim
        ;(e.currentTarget as HTMLElement).style.background = 'transparent'
      }}
    >
      <X size={14} />
    </button>
  )

  return (
    <div className="max-w-7xl mx-auto space-y-5">

      {/* Back link + patient switcher — replaces the old always-on list column,
          which sat mostly empty and ate a fixed slice of the page width. */}
      <div className="flex items-center justify-between gap-3">
        <BackLink
          to="/patients"
          className="inline-flex items-center gap-1 text-sm transition-colors"
          style={{ color: colors.text.muted }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
        >
          <ArrowLeft size={14} /> Cases
        </BackLink>

        {!isParentRole && (
          <PatientSwitcher
            patients={allPatients}
            currentId={id!}
            search={sidebarSearch}
            onSearch={setSidebarSearch}
          />
        )}
      </div>

      {/* ── Page header — name only; everything else lives in the tabs below ── */}
      <div className="flex items-center gap-3">
        <Avatar
          initials={`${patient.firstName[0]}${patient.lastName[0] ?? ''}`}
          name={`${patient.firstName} ${patient.lastName}`}
          size="lg"
          bold
        />
        <h1 className="text-xl font-bold" style={{ color: colors.text.heading }}>
          {patient.firstName} {patient.lastName}
        </h1>
      </div>

      {dischargeModal && (
        <DischargeModal
          patientId={id!}
          patientName={`${patient.firstName} ${patient.lastName}`}
          onClose={() => setDischargeModal(false)}
        />
      )}

      <Modal open={markInactiveConfirm} onClose={() => setMarkInactiveConfirm(false)} title="Mark Case Inactive">
        <div className="space-y-4">
          <p className="text-sm" style={{ color: colors.text.primary }}>
            Mark <strong>{patient.firstName} {patient.lastName}</strong> inactive? This removes the case from the
            active list and cancels every upcoming scheduled session. This is for a case that hasn't fully
            enrolled — for a case with completed programs, use Discharge Case instead.
          </p>
          <div className="flex gap-3">
            <Button variant="danger" onClick={() => setActiveMutation.mutate(false)} loading={setActiveMutation.isPending}>
              <Ban size={14} /> Mark Inactive
            </Button>
            <Button variant="secondary" onClick={() => setMarkInactiveConfirm(false)}>Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* ── Tab strip ────────────────────────────────────────────────────── */}
      <div className="flex gap-0 border-b overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0" style={{ borderColor: border.divider }}>
        {tabsForRole.map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className="flex-shrink-0 whitespace-nowrap px-4 py-2.5 text-sm font-medium -mb-px transition-colors"
            style={activeTab === tab ? styles.tabActive : styles.tabInactive}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* ── Overview tab ─────────────────────────────────────────────────── */}
      {activeTab === 'Overview' && (
          <div className="space-y-4">
            <ConcernsBanner patientId={id!} canAct={!isParentRole && !isOfficeAdmin && !isDischarged} />

            <DischargeHistoryPanel patientId={id!} />

            <JourneyCard
              patient={patient}
              subscriptions={subscriptions}
              enrollments={enrollments}
              canManage={canManageSubs || canCreateEnrollment}
              hidePayment={isTherapist}
              onAddSubscription={() => setSubModal(true)}
              onSetupSchedule={() => {
                const paidSub = subscriptions.find(s => s.status === 'ACTIVE' && s.paymentStatus === 'PAID')
                if (paidSub) { setEnrollContinuation(false); setEnrollForSub(paidSub) }
              }}
              onRecordPayment={(sub) => { setPaymentContinuation(false); setPaymentTarget(sub) }}
              onPayNow={isParent ? (sub) => setMockPayTarget(sub) : undefined}
              onOpenDetails={() => setActiveTab('Therapy')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Case Info */}
              <Card>
                <div className="flex items-start justify-between gap-3 mb-6 flex-wrap">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg font-semibold" style={{ color: colors.text.primary }}>Case Info</h2>
                    <span
                      className="text-[11.5px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wide flex-shrink-0"
                      style={paletteStyle(STAGE_BADGE_COLOR[displayStage(patient.stage, activeEnrollments.length > 0)], 0.12, 0)}
                    >
                      {STAGE_LABELS[displayStage(patient.stage, activeEnrollments.length > 0)]}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
                    {canEditDetails && (
                      <button
                        onClick={() => {
                          editForm.reset({
                            firstName:   patient.firstName,
                            lastName:    patient.lastName,
                            dateOfBirth: patient.dateOfBirth ?? '',
                            gender:      patient.gender ?? '',
                            notes:       patient.notes ?? '',
                          })
                          setEditModal(true)
                        }}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                        style={{ color: colors.text.muted, border: `1px solid ${border.divider}` }}
                        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = colors.accent; (e.currentTarget as HTMLElement).style.borderColor = colors.accent }}
                        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = colors.text.muted; (e.currentTarget as HTMLElement).style.borderColor = border.divider }}
                      >
                        <Pencil size={13} /> Edit
                      </button>
                    )}
                    {canChangeStage && patient.stage !== 'DISCHARGED' && patient.isActive && (
                      <button
                        onClick={() => setMarkInactiveConfirm(true)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                        style={{ color: colors.text.muted, border: `1px solid ${border.divider}` }}
                        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = colors.status.error; (e.currentTarget as HTMLElement).style.borderColor = colors.status.error }}
                        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = colors.text.muted; (e.currentTarget as HTMLElement).style.borderColor = border.divider }}
                      >
                        <Ban size={13} /> Mark Inactive
                      </button>
                    )}
                    {canChangeStage && patient.stage !== 'DISCHARGED' && !patient.isActive && (
                      <button
                        onClick={() => setActiveMutation.mutate(true)}
                        disabled={setActiveMutation.isPending}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                        style={{ color: colors.status.success, border: `1px solid ${colors.status.success}30` }}
                      >
                        <UserCheck size={13} /> Mark Active
                      </button>
                    )}
                    {canChangeStage && patient.stage !== 'DISCHARGED' && (
                      <button
                        onClick={() => setDischargeModal(true)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                        style={{ color: colors.status.warning, border: `1px solid ${colors.status.warning}30` }}
                      >
                        <LogOut size={13} /> Discharge Case
                      </button>
                    )}
                    {canDelete && (
                      <button
                        onClick={() => setDeleteConfirm(true)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                        style={{ color: colors.status.error, border: `1px solid ${colors.status.error}20` }}
                        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'dangerAlpha(0.08)' }}
                        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
                  {[
                    ['Date of Birth', patient.dateOfBirth ? formatDateStr(patient.dateOfBirth) : null],
                    ['Gender', patient.gender?.toLowerCase()],
                    ['Clinic', clinicName],
                    ['Status', patient.stage === 'DISCHARGED' || !patient.isActive ? 'Inactive' : 'Active'],
                  ].map(([label, value]) => (
                    <div key={label as string}>
                      <dt className="text-xs font-medium uppercase tracking-wider" style={{ color: colors.text.dim }}>{label}</dt>
                      <dd className="mt-1 text-sm capitalize" style={{ color: colors.text.primary }}>
                        {value || <span style={{ color: colors.text.dim }}>—</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
                {activeEnrollments.length > 0 && (
                  <div className="mt-4 flex flex-col gap-2">
                    {activeEnrollments.map(e => (
                      <Link
                        key={e.id}
                        to={ROUTES.enrollment(patient.id, e.id)}
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors"
                        style={{ background: successAlpha(0.08), border: `1px solid ${successAlpha(0.18)}` }}
                        onMouseEnter={ev => (ev.currentTarget as HTMLElement).style.background = successAlpha(0.14)}
                        onMouseLeave={ev => (ev.currentTarget as HTMLElement).style.background = successAlpha(0.08)}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 size={13} style={{ color: palette.green.text, flexShrink: 0 }} />
                          <span className="text-sm font-medium truncate" style={{ color: colors.text.primary }}>
                            {e.programName}
                          </span>
                        </div>
                        <span className="text-xs font-medium flex-shrink-0" style={{ color: colors.text.muted }}>
                          {monthCountLabel(e)} sessions
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
                {patient.notes && (
                  <div
                    className="mt-4 rounded-xl p-3 text-sm"
                    style={{ background: surface.sidebarFooter, color: colors.text.muted, border: `1px solid ${border.divider}` }}
                  >
                    {patient.notes}
                  </div>
                )}
              </Card>

              {/* Parents / Guardians */}
              <Card>
                <CardHeader
                  title="Parents / Guardians"
                  subtitle={`${patient.parents.length} linked`}
                  action={canEditDetails ? <Button size="sm" onClick={() => setParentModal(true)}><Plus size={14} /> Link</Button> : undefined}
                />
                {!patient.parents.length ? (
                  <p className="text-sm" style={{ color: colors.text.dim }}>No parents linked.</p>
                ) : (
                  <div className="divide-subtle">
                    {patient.parents.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar initials={`${p.firstName[0]}${p.lastName[0] ?? ''}`} name={`${p.firstName} ${p.lastName}`} />
                          <div>
                            <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{p.firstName} {p.lastName}</p>
                            <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>{p.email}</p>
                          </div>
                        </div>
                        {canEditDetails && removeBtn(() => unlinkParentMutation.mutate(p.id))}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Assigned Therapists */}
              <Card>
                <CardHeader
                  title="Assigned Therapists"
                  subtitle={`${patient.therapists.length} assigned`}
                  action={canEditDetails ? <Button size="sm" onClick={() => setTherapistModal(true)}><Plus size={14} /> Assign</Button> : undefined}
                />
                {!patient.therapists.length ? (
                  <p className="text-sm" style={{ color: colors.text.dim }}>No therapists assigned.</p>
                ) : (
                  <div className="divide-subtle">
                    {patient.therapists.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar initials={`${t.firstName[0]}${t.lastName[0] ?? ''}`} name={`${t.firstName} ${t.lastName}`} />
                          <div>
                            <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{t.firstName} {t.lastName}</p>
                            <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
                              Assigned {formatDateStr(t.assignedAt)}
                            </p>
                          </div>
                        </div>
                        {canEditDetails && removeBtn(() => unassignTherapistMutation.mutate(t.id))}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Conditions */}
              <Card>
                <CardHeader
                  title="Conditions"
                  subtitle={`${patient.conditions.length} condition${patient.conditions.length !== 1 ? 's' : ''}`}
                  action={canEditDetails ? <Button size="sm" onClick={() => setConditionModal(true)}><Plus size={14} /> Add</Button> : undefined}
                />
                {!patient.conditions.length ? (
                  <p className="text-sm" style={{ color: colors.text.dim }}>No conditions recorded.</p>
                ) : (() => {
                  const CONDITIONS_PAGE_SIZE = 4
                  const totalPages = Math.ceil(patient.conditions.length / CONDITIONS_PAGE_SIZE)
                  const page = Math.min(conditionsPage, totalPages - 1)
                  const start = page * CONDITIONS_PAGE_SIZE
                  const pageConditions = patient.conditions.slice(start, start + CONDITIONS_PAGE_SIZE)
                  return (
                    <>
                      <div className="divide-subtle">
                        {pageConditions.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-start justify-between gap-3 py-3"
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className="h-7 w-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5"
                                style={{ background: accentAlpha(0.08) }}
                              >
                                <Heart size={13} style={{ color: colors.accent }} />
                              </div>
                              <div>
                                <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{c.name}</p>
                                {c.diagnosedAt && (
                                  <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
                                    Diagnosed {format(new Date(c.diagnosedAt), 'MMM yyyy')}
                                  </p>
                                )}
                                {c.notes && <p className="text-xs italic mt-0.5" style={{ color: colors.text.muted }}>{c.notes}</p>}
                              </div>
                            </div>
                            {canEditDetails && removeBtn(() => removeConditionMutation.mutate(c.id))}
                          </div>
                        ))}
                      </div>
                      {totalPages > 1 && (
                        <div className="flex items-center justify-between mt-3 pt-3" style={{ borderTop: `1px solid ${border.divider}` }}>
                          <button
                            onClick={() => setConditionsPage(p => Math.max(0, p - 1))}
                            disabled={page === 0}
                            className="p-1.5 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                            style={{ color: colors.text.muted }}
                            onMouseEnter={e => { if (page !== 0) (e.currentTarget as HTMLElement).style.color = colors.accent }}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
                          >
                            <ChevronLeft size={16} />
                          </button>
                          <span className="text-xs" style={{ color: colors.text.dim }}>
                            {start + 1}–{Math.min(start + CONDITIONS_PAGE_SIZE, patient.conditions.length)} of {patient.conditions.length}
                          </span>
                          <button
                            onClick={() => setConditionsPage(p => Math.min(totalPages - 1, p + 1))}
                            disabled={page === totalPages - 1}
                            className="p-1.5 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                            style={{ color: colors.text.muted }}
                            onMouseEnter={e => { if (page !== totalPages - 1) (e.currentTarget as HTMLElement).style.color = colors.accent }}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
                          >
                            <ChevronRight size={16} />
                          </button>
                        </div>
                      )}
                    </>
                  )
                })()}
              </Card>
            </div>

            <CaseHistoryCard patientId={patient.id} canEdit={canEditDetails} />
        </div>
      )}

      {/* ── Therapy tab ──────────────────────────────────────────────────── */}
      {activeTab === 'Therapy' && (
        <div className="space-y-4">
          {/* Programs — merged subscription + enrollment */}
          <Card>
            <CardHeader
              title="Programs"
              subtitle={`${subscriptions.length} program${subscriptions.length !== 1 ? 's' : ''}`}
              action={
                canManageSubs ? (
                  <Button size="sm" onClick={() => setSubModal(true)}>
                    <Plus size={14} /> {isDischarged ? 'Enroll Again' : 'Add'}
                  </Button>
                ) : undefined
              }
            />

            {subscriptions.length === 0 ? (
              <p className="text-sm" style={{ color: colors.text.dim }}>No programs yet.</p>
            ) : (
              <div className="space-y-4">
                {/* Cancelled plans sink to the bottom and render as a single quiet line */}
                {[...subscriptions]
                  .sort((a, b) => Number(a.status === 'CANCELLED') - Number(b.status === 'CANCELLED'))
                  .map(sub => {
                  const isCancelled   = sub.status === 'CANCELLED'
                  const enrollment    = enrollments.find(e => e.subscriptionId === sub.id && e.status === 'ACTIVE')
                  const isEnrolled    = !!enrollment
                  const isCompleted   = !isEnrolled && enrollments.some(e => e.subscriptionId === sub.id && e.status === 'COMPLETED')
                  const isPaid        = sub.paymentStatus === 'PAID'
                  // Renew works on a running program and on one marked completed (which it reopens) — not on
                  // one a discharge closed, which is read-only history.
                  const renewable     = enrollment
                    ?? enrollments.find(e => e.subscriptionId === sub.id && e.status === 'COMPLETED' && !e.dischargedInRecordId)
                  const alreadyEnrolled = isEnrolled
                  // Payment is no longer a precondition for enrolling — sessions are generated
                  // immediately and held "awaiting payment" until this subscription is PAID.
                  const canEnroll     = canCreateEnrollment && !alreadyEnrolled && !isCancelled

                  // A running program quotes its current calendar month only — a renewal starts a fresh month
                  // instead of growing one total. A plan not yet enrolled has no months, so it shows its size.
                  const sessionsCompleted = enrollment?.currentMonthCompleted ?? 0
                  const sessionsTotal     = enrollment ? enrollment.currentMonthTotal : sub.numSessions
                  const monthLabel        = enrollment ? monthName(enrollment.currentMonth) : null
                  const progressPct       = sessionsTotal > 0
                    ? Math.min(100, (sessionsCompleted / sessionsTotal) * 100)
                    : 0
                  const isExpanded = expandedSubs.has(sub.id)

                  // A cancelled plan has no progress worth showing — a full card with a
                  // 0% hero just reads as a live plan that isn't working. One line instead.
                  if (isCancelled) {
                    return (
                      <div
                        key={sub.id}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2"
                        style={{ background: surface.filterStrip, border: `1px solid ${border.divider}` }}
                      >
                        <Ban size={13} className="flex-shrink-0" style={{ color: colors.text.dim }} />
                        <p className="text-xs font-medium truncate flex-1" style={{ color: colors.text.muted }}>
                          {sub.programName}
                        </p>
                        {!isTherapist && (
                          <span className="text-[12.65px] flex-shrink-0" style={{ color: colors.text.dim }}>
                            {formatINR(sub.amountPaid)} paid
                          </span>
                        )}
                        <span
                          className="text-[11.5px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide flex-shrink-0"
                          style={{ background: surface.card, color: colors.text.dim }}
                        >
                          Cancelled
                        </span>
                      </div>
                    )
                  }

                  return (
                    <div
                      key={sub.id}
                      className="rounded-2xl overflow-hidden"
                      style={{ border: `1px solid ${accentAlpha(0.18)}` }}
                    >
                      <div className="p-4" style={{ background: accentAlpha(0.03) }}>
                        {/* Header: icon + program name + therapist + badges — always visible;
                            clicking toggles the rest of the card, collapsed by default so more
                            programs fit on screen at once. */}
                        <button
                          type="button"
                          onClick={() => toggleSubExpanded(sub.id)}
                          className="w-full flex items-start justify-between gap-3 text-left"
                          style={{ marginBottom: isExpanded ? '1rem' : 0 }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0"
                              style={{ background: accentAlpha(0.10) }}
                            >
                              <BookOpen size={15} style={{ color: colors.accent }} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold truncate" style={{ color: colors.text.heading }}>
                                {sub.programName}
                              </p>
                              {enrollment && (
                                <p className="text-xs mt-0.5 truncate" style={{ color: colors.text.muted }}>
                                  {enrollment.therapistFirstName} {enrollment.therapistLastName}
                                </p>
                              )}
                              {enrollment && (
                                <div className="mt-1"><ProgramStatusBadge status={enrollment.programStatus} /></div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 flex-shrink-0">
                            <div className="flex-shrink-0" title={isEnrolled ? 'Active' : isCompleted ? 'Completed' : 'Action required'}>
                              {isEnrolled ? (
                                <span className="block h-2.5 w-2.5 rounded-full" style={{ background: palette.green.text }} />
                              ) : isCompleted ? (
                                <CheckCircle2 size={15} style={{ color: colors.text.dim }} />
                              ) : (
                                <AlertTriangle size={15} style={{ color: colors.status.warning }} />
                              )}
                            </div>
                            {!isExpanded && (
                              <span
                                className="text-xs font-semibold tabular-nums whitespace-nowrap"
                                style={{
                                  color: progressPct >= 100
                                    ? palette.green.text
                                    : progressPct > 0
                                      ? colors.accent
                                      : colors.text.dim,
                                }}
                              >
                                {monthLabel ? `${monthLabel} ` : ''}{sessionsCompleted}/{sessionsTotal}
                              </span>
                            )}
                            <ChevronRight
                              size={16}
                              style={{
                                color: colors.text.muted,
                                transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                                transition: 'transform 0.15s ease',
                              }}
                            />
                          </div>
                        </button>

                        {isExpanded && (
                        <>
                        {/* Session progress — hero element */}
                        <div className="mb-4">
                          <div className="flex items-end justify-between mb-2">
                            <div>
                              <p className="leading-none" style={{ color: colors.text.heading }}>
                                <span className="text-3xl font-bold">{sessionsCompleted}</span>
                                <span className="text-lg font-medium ml-1.5" style={{ color: colors.text.muted }}>
                                  / {sessionsTotal}
                                </span>
                              </p>
                              <p className="text-[11.5px] uppercase tracking-wider mt-1.5" style={{ color: colors.text.dim }}>
                                {monthLabel ? `${monthLabel} sessions completed` : 'sessions completed'}
                              </p>
                            </div>
                          </div>
                          <div className="h-2.5 rounded-full overflow-hidden" style={{ background: accentAlpha(0.10) }}>
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${progressPct}%`,
                                background: progressPct >= 100 ? palette.green.text : colors.accent,
                                minWidth: sessionsCompleted > 0 ? '6px' : '0',
                              }}
                            />
                          </div>
                        </div>

                        {enrollment && canCreateEnrollment && (
                          <div className="mb-4 pb-4 border-b" style={{ borderColor: border.divider }}>
                            <ProgramStatusControl enrollment={enrollment} />
                          </div>
                        )}

                        {/* Details strip: schedule + payment inline */}
                        <div
                          className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-4 pb-4 border-b text-xs"
                          style={{ borderColor: border.divider, color: colors.text.muted }}
                        >
                          {isEnrolled && enrollment && (
                            <>
                              <span className="flex items-center gap-1.5">
                                <CalendarDays size={11} style={{ color: colors.text.dim }} />
                                {enrollment.startDate}{enrollment.endDate ? ` – ${enrollment.endDate}` : ''}
                              </span>
                              <span className="flex items-center gap-1.5">
                                <Clock size={11} style={{ color: colors.text.dim }} />
                                {formatTimeStr(enrollment.startTime)} · {enrollment.sessionDurationMinutes}min
                              </span>
                              {enrollment.sessionDays.length > 0 && enrollment.sessionDays.length < 7 && (
                                <span className="flex items-center gap-1.5">
                                  <CalendarDays size={11} style={{ color: colors.text.dim }} />
                                  {WEEK_DAYS.filter(d => enrollment.sessionDays.includes(d.value)).map(d => d.label).join(', ')}
                                </span>
                              )}
                            </>
                          )}
                          {!isTherapist && (
                            <>
                              <span className="flex items-center gap-1.5">
                                <IndianRupee size={11} style={{ color: colors.text.dim }} />
                                {formatINR(sub.amountPaid)} paid
                                {sub.discountPercent > 0 && ` · ${sub.discountPercent}% off`}
                              </span>
                              {sub.paymentNotes && (
                                <span className="italic">{sub.paymentNotes}</span>
                              )}
                            </>
                          )}
                          {enrollment?.awaitingPayment && (
                            <span className="text-[11.5px] font-bold px-2 py-0.5 rounded-full uppercase"
                              style={paletteStyle('amber', 0.14, 0)}>
                              Payment pending
                            </span>
                          )}
                        </div>

                        <ProgramRunsList runs={(enrollment ?? renewable)?.runs} />

                        {canRecordPayment && !isCancelled && (
                          <PaymentHistory subscription={sub} runs={(enrollment ?? renewable)?.runs} onChanged={() => refetchSubs()} />
                        )}

                        {/* Actions: primary left, destructive right (stacked on mobile) */}
                        {!isCancelled && (
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {canEnroll && (
                                <button
                                  onClick={() => { setEnrollContinuation(false); setEnrollForSub(sub) }}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
                                  style={{ color: '#fff', background: colors.accent }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.opacity = '0.88'}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
                                >
                                  <UserCheck size={12} /> Assign Therapist
                                </button>
                              )}
                              {isEnrolled && enrollment && canCreateEnrollment && !isCancelled && (
                                <button
                                  onClick={() => setChangeTherapistFor(enrollment)}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors"
                                  style={{ color: colors.text.muted, background: surface.filterStrip }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
                                >
                                  <UserCheck size={12} /> Change Therapist
                                </button>
                              )}
                              {isEnrolled && enrollment && canCreateEnrollment && !isCancelled && (
                                <button
                                  onClick={() => setEditScheduleFor(enrollment)}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors"
                                  style={{ color: colors.text.muted, background: surface.filterStrip }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
                                >
                                  <Pencil size={12} /> Edit Schedule
                                </button>
                              )}
                              {renewable && canCreateEnrollment && !isCancelled && !isDischarged && (
                                <button
                                  onClick={() => setRenewFor({ enrollment: renewable, subscription: sub })}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
                                  style={{ color: colors.accent, background: accentAlpha(0.10) }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.opacity = '0.8'}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
                                >
                                  <RefreshCw size={12} /> Renew Program
                                </button>
                              )}
                              {isEnrolled && enrollment && (
                                <Link
                                  to={ROUTES.enrollment(id!, enrollment.id)}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors"
                                  style={{ color: colors.text.muted, background: surface.filterStrip }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
                                >
                                  <ClipboardList size={12} />
                                  View Sessions
                                </Link>
                              )}
                              {isEnrolled && enrollment && <TherapyPlanPdfButton enrollmentId={enrollment.id} />}
                              {isEnrolled && enrollment && canCreateEnrollment && (
                                <button
                                  onClick={() => setBookSessionFor(enrollment)}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors"
                                  style={{ color: colors.text.muted, background: surface.filterStrip }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
                                >
                                  <CalendarPlus size={12} />
                                  Book Session
                                </button>
                              )}
                              {canRecordPayment && !isPaid && (
                                <button
                                  onClick={() => { setPaymentContinuation(false); setPaymentTarget(sub) }}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
                                  style={{ color: '#fff', background: colors.accent }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.opacity = '0.88'}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
                                >
                                  <IndianRupee size={12} /> Record Payment
                                </button>
                              )}
                              {isParent && !isPaid && !isDischarged && (
                                <button
                                  onClick={() => setMockPayTarget(sub)}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
                                  style={{ color: '#fff', background: colors.accent }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.opacity = '0.88'}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
                                >
                                  <CreditCard size={12} /> Pay Now
                                </button>
                              )}
                            </div>
                            {canManageSubs && !isDischarged && (
                              <div className="flex items-center gap-1 flex-wrap">
                                {isEnrolled && enrollment && (
                                  <button
                                    onClick={() => cancelEnrollmentMutation.mutate(enrollment.id)}
                                    disabled={cancelEnrollmentMutation.isPending}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
                                    style={{ color: colors.status.error }}
                                    onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'dangerAlpha(0.08)'}
                                    onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                  >
                                    Cancel Enrollment
                                  </button>
                                )}
                                <button
                                  onClick={() => cancelSubMutation.mutate(sub.id)}
                                  disabled={cancelSubMutation.isPending}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
                                  style={{ color: colors.status.error }}
                                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'dangerAlpha(0.08)'}
                                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                >
                                  Cancel Plan
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        </>
                        )}
                      </div>

                      {/* Review meetings — available for any ongoing plan */}
                      {isExpanded && isEnrolled && enrollment && (
                        <div style={{ borderTop: `1px solid ${border.divider}` }}>
                          <ReviewMeetingsPanel
                            enrollmentId={enrollment.id}
                            enrollmentStartDate={enrollment.startDate}
                            enrollmentEndDate={enrollment.endDate}
                            therapistId={enrollment.therapistId}
                            currentUserId={user?.id ?? ''}
                            canSchedule={canCreateEnrollment}
                            canSeeFeedback={canSeeReviewFeedback}
                            canWriteClinicHeadRemarks={canWriteReviewFeedback}
                            isParent={isParent}
                            readOnly={isDischarged}
                          />
                        </div>
                      )}

                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ── IEP tab ──────────────────────────────────────────────────────── */}
      {activeTab === 'IEP' && <IEPTab patientId={id!} therapists={patient?.therapists ?? []} readOnly={isDischarged} />}

      {activeTab === 'Activities' && <ActivitiesTab patientId={id!} readOnly={isDischarged} />}

      {activeTab === 'Assessments' && (
        <AssessmentsTab patientId={id!} readOnly={isDischarged} />
      )}

      {activeTab === 'Baseline Report' && (
        <BaselineReportTab patientId={id!} readOnly={isDischarged} />
      )}

      {activeTab === 'Media & Notes' && <SharedMediaTab patientId={id!} readOnly={isDischarged} />}

      {activeTab === 'Activity Log' && <ActivityLogPanel subjectType="CASE" subjectId={id!} />}

      {/* ── Modals ───────────────────────────────────────────────────────── */}
      <Modal open={conditionModal} onClose={() => { setConditionModal(false); setSelectedConditionIds([]); conditionForm.reset() }} title="Add Condition" error={conditionError}>
        <form
          onSubmit={conditionForm.handleSubmit((d) => {
            setConditionError(null)
            addConditionMutation.mutate({ conditionIds: selectedConditionIds, diagnosedAt: d.diagnosedAt, notes: d.notes })
          })}
          className="space-y-4"
        >
          <div>
            <label className="form-label">Conditions</label>
            {conditionOptions.length === 0 ? (
              <p className="text-sm" style={{ color: colors.text.dim }}>All conditions already added.</p>
            ) : (
              <div className="flex flex-wrap gap-2 mt-1">
                {conditionOptions.map(opt => {
                  const selected = selectedConditionIds.includes(opt.value)
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSelectedConditionIds(prev =>
                        selected ? prev.filter(id => id !== opt.value) : [...prev, opt.value]
                      )}
                      className="px-3 py-1.5 rounded-full text-sm font-medium transition-all"
                      style={selected
                        ? { background: 'var(--color-accent)', color: '#fff' }
                        : { background: surface.card, color: colors.text.primary, border: `1px solid ${border.control}` }
                      }
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            )}
            {selectedConditionIds.length > 0 && (
              <p className="text-xs mt-1.5" style={{ color: colors.text.dim }}>
                {selectedConditionIds.length} selected
              </p>
            )}
          </div>
          <Input label="Diagnosed on (optional)" type="date" {...conditionForm.register('diagnosedAt')} />
          <div>
            <label className="form-label">Notes</label>
            <textarea className="form-input resize-none min-h-[80px]" {...conditionForm.register('notes')} />
          </div>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => { setConditionModal(false); setSelectedConditionIds([]); conditionForm.reset() }}>Cancel</Button>
            <Button type="submit" loading={addConditionMutation.isPending} disabled={selectedConditionIds.length === 0}>Add</Button>
          </div>
        </form>
      </Modal>

      <Modal open={parentModal} onClose={closeParentModal} title="Link a Parent" error={parentError}>
        <div className="space-y-4">
          {!inviteLink && !existingUserFound && (
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                style={parentMode === 'existing' ? styles.filterTabActive : styles.filterTabInactive}
                onClick={() => setParentMode('existing')}
              >
                Existing account
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                style={parentMode === 'invite' ? styles.filterTabActive : styles.filterTabInactive}
                onClick={() => setParentMode('invite')}
              >
                Invite by email
              </button>
            </div>
          )}

          {parentMode === 'existing' ? (
            <>
              <UserSearchPicker
                role="PARENT"
                selected={selectedParent}
                onSelect={setSelectedParent}
                onClear={() => setSelectedParent(null)}
                label="Search parent by name or email"
                placeholder="e.g. Jane or jane@example.com"
              />
              {!selectedParent && (
                <p className="text-xs" style={{ color: colors.text.dim }}>
                  The person must already have an account with the <strong>Parent</strong> role in your organisation.
                </p>
              )}
              <div className="flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={closeParentModal}>Cancel</Button>
                <Button
                  disabled={!selectedParent}
                  loading={linkParentMutation.isPending}
                  onClick={() => { setParentError(null); selectedParent && linkParentMutation.mutate({ parentId: selectedParent.id }) }}
                >
                  Link Parent
                </Button>
              </div>
            </>
          ) : inviteLink ? (
            <>
              <CopyLinkBox
                link={inviteLink}
                title="Sign-up link — share this with the parent"
                footer="Valid for 72 hours. Once they sign up, they'll be linked to this patient automatically."
              />
              <div className="flex justify-end">
                <Button type="button" onClick={closeParentModal}>Done</Button>
              </div>
            </>
          ) : existingUserFound ? (
            <>
              <div className="rounded-xl p-4" style={{ background: surface.filterStrip }}>
                <p className="text-sm" style={{ color: colors.text.primary }}>
                  <strong>{existingUserFound.firstName} {existingUserFound.lastName}</strong> already has an
                  account in your organisation ({roleLabel(existingUserFound.role, existingUserFound.customRole)}).
                </p>
                <p className="text-xs mt-1.5" style={{ color: colors.text.muted }}>
                  Link them as a parent of this case too? Their {roleLabel(existingUserFound.role)} access is
                  unaffected — they'll just also be able to see this case as a parent.
                </p>
              </div>
              <div className="flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={() => setExistingUserFound(null)}>Cancel</Button>
                <Button
                  loading={linkExistingUserMutation.isPending}
                  onClick={() => { setParentError(null); linkExistingUserMutation.mutate(existingUserFound.id) }}
                >
                  Link as Parent
                </Button>
              </div>
            </>
          ) : (
            <>
              <Input
                label="Parent's email"
                type="email"
                placeholder="e.g. jane@example.com"
                value={inviteEmail}
                onChange={e => setInviteEmail(e.target.value)}
              />
              <p className="text-xs" style={{ color: colors.text.dim }}>
                We'll email them a sign-up link. Once they accept, they're linked to this patient automatically.
              </p>
              <div className="flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={closeParentModal}>Cancel</Button>
                <Button
                  disabled={!inviteEmail.trim()}
                  loading={inviteParentMutation.isPending}
                  onClick={() => { setParentError(null); inviteParentMutation.mutate(inviteEmail.trim()) }}
                >
                  <Mail size={14} /> Send Invite
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal open={therapistModal} onClose={() => { setTherapistModal(false); setSelectedTherapist(null) }} title="Assign a Therapist" error={therapistError}>
        <div className="space-y-4">
          <UserSearchPicker
            role="THERAPIST"
            selected={selectedTherapist}
            onSelect={setSelectedTherapist}
            onClear={() => setSelectedTherapist(null)}
            label="Search therapist by name or email"
            placeholder="e.g. John or john@clinic.com"
          />
          {!selectedTherapist && (
            <p className="text-xs" style={{ color: colors.text.dim }}>
              The person must already have an account with the <strong>Therapist</strong> role in your organisation.
            </p>
          )}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => { setTherapistModal(false); setSelectedTherapist(null) }}>Cancel</Button>
            <Button
              disabled={!selectedTherapist}
              loading={assignTherapistMutation.isPending}
              onClick={() => { setTherapistError(null); selectedTherapist && assignTherapistMutation.mutate({ therapistId: selectedTherapist.id }) }}
            >
              Assign Therapist
            </Button>
          </div>
        </div>
      </Modal>

      {/* Enrollment modal */}
      {enrollForSub && (
        <EnrollmentModal
          subscriptions={subscriptions}
          patientId={id!}
          preselectedSub={enrollForSub}
          continuedFromPayment={enrollContinuation}
          onClose={() => { setEnrollForSub(null); setEnrollContinuation(false) }}
          onCreated={(enrollment) => {
            refetchEnrollments()
            refetchSubs()
            // A discharged patient is reactivated server-side by this same call (see
            // EnrollmentController#create) — refetch so isDischarged flips false and the
            // rest of the profile (IEP, activities, etc.) unlocks without a page reload.
            refresh()
            toast('Enrollment created — sessions generated', 'success')
            setEnrollForSub(null)
            setEnrollContinuation(false)
            if (canCreateEnrollment) { setReviewContinuation(true); setScheduleReviewFor(enrollment) }
          }}
        />
      )}

      {/* Schedule review meetings — offered as its own step right after enrollment,
          same modal as "Add meeting" on an existing plan's Therapy tab. */}
      {scheduleReviewFor && (
        <ScheduleModal
          enrollmentId={scheduleReviewFor.id}
          enrollmentStartDate={scheduleReviewFor.startDate}
          enrollmentEndDate={scheduleReviewFor.endDate}
          defaultRepeat
          continuedFromEnrollment={reviewContinuation}
          onClose={() => { setScheduleReviewFor(null); setReviewContinuation(false) }}
          onDone={() => {
            queryClient.invalidateQueries({ queryKey: ['review-meetings'] })
            toast('Review meetings scheduled — invites sent', 'success')
            setScheduleReviewFor(null)
            setReviewContinuation(false)
          }}
        />
      )}

      {/* Create subscription modal — for staff who can also record payment/schedule
          (Business Owner, Clinic Head, Office Admin), this walks straight into those next
          steps instead of dropping them back at the list each time. Each step can still be
          closed on its own — nothing forces the rest of the flow. */}
      {subModal && (
        <CreateSubscriptionModal
          patientId={id!}
          onClose={() => setSubModal(false)}
          onCreated={(sub) => {
            refetchSubs()
            toast('Subscription created', 'success')
            setSubModal(false)
            if (canRecordPayment) { setPaymentContinuation(true); setPaymentTarget(sub) }
          }}
        />
      )}

      {/* Record payment modal (staff) */}
      {paymentTarget && (
        <RecordPaymentModal
          subscription={paymentTarget}
          continuedFromCreate={paymentContinuation}
          onClose={() => { setPaymentTarget(null); setPaymentContinuation(false) }}
          onSaved={(sub) => {
            refetchSubs()
            toast('Payment recorded', 'success')
            setPaymentTarget(null)
            setPaymentContinuation(false)
            if (paymentContinuation && canCreateEnrollment && sub.paymentStatus === 'PAID') {
              setEnrollContinuation(true)
              setEnrollForSub(sub)
            }
          }}
        />
      )}

      {/* Mock Razorpay modal (PARENT) */}
      {mockPayTarget && (
        <MockRazorpayModal
          subscription={mockPayTarget}
          onClose={() => setMockPayTarget(null)}
          onSaved={() => { refetchSubs(); refetchEnrollments() }}
        />
      )}

      {/* Change the therapist on an ongoing plan */}
      {changeTherapistFor && (
        <ChangeTherapistModal
          enrollment={changeTherapistFor}
          onClose={() => setChangeTherapistFor(null)}
          onSaved={() => {
            refetchEnrollments()
            queryClient.invalidateQueries({ queryKey: ['therapy-sessions-enrollment'] })
            queryClient.invalidateQueries({ queryKey: ['review-meetings'] })
            toast('Therapist changed — upcoming sessions moved across', 'success')
            setChangeTherapistFor(null)
          }}
        />
      )}

      {renewFor && (
        <RenewProgramModal
          enrollment={renewFor.enrollment}
          subscription={renewFor.subscription}
          onClose={() => setRenewFor(null)}
          onRenewed={() => {
            refetchSubs()
            refetchEnrollments()
            queryClient.invalidateQueries({ queryKey: ['therapy-sessions-enrollment'] })
            queryClient.invalidateQueries({ queryKey: ['therapy-sessions-cal'] })
            setRenewFor(null)
          }}
        />
      )}

      {editScheduleFor && (
        <EditScheduleModal
          enrollment={editScheduleFor}
          onClose={() => setEditScheduleFor(null)}
          onSaved={() => {
            refetchEnrollments()
            queryClient.invalidateQueries({ queryKey: ['therapy-sessions-enrollment'] })
            queryClient.invalidateQueries({ queryKey: ['review-meetings'] })
            toast('Schedule updated', 'success')
            setEditScheduleFor(null)
          }}
        />
      )}

      {/* Book a one-off session on this plan — same modal the Calendar's drag-to-book uses */}
      {bookSessionFor && patient && (
        <AdHocSessionModal
          fixedPlan={{
            enrollmentId: bookSessionFor.id,
            patientName: `${patient.firstName} ${patient.lastName}`,
            programName: bookSessionFor.programName,
            therapistId: bookSessionFor.therapistId,
            therapistFirstName: bookSessionFor.therapistFirstName,
            therapistLastName: bookSessionFor.therapistLastName,
          }}
          onClose={() => setBookSessionFor(null)}
          onDone={() => {
            refetchEnrollments()
            queryClient.invalidateQueries({ queryKey: ['sessions', 'enrollment'] })
            toast('Session booked', 'success')
            setBookSessionFor(null)
          }}
        />
      )}

      {/* Edit patient details modal */}
      <Modal open={editModal} onClose={() => setEditModal(false)} title="Edit Case Details" error={editError}>
        <form
          onSubmit={editForm.handleSubmit((data) => { setEditError(null); updatePatientMutation.mutate(data) })}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="First name"
              {...editForm.register('firstName', { required: 'Required' })}
              error={editForm.formState.errors.firstName?.message}
            />
            <Input
              label="Last name"
              {...editForm.register('lastName')}
              error={editForm.formState.errors.lastName?.message}
            />
            <Input
              label="Date of birth"
              type="date"
              {...editForm.register('dateOfBirth')}
            />
            <Select
              label="Gender"
              placeholder="Select…"
              options={[
                { value: 'MALE',   label: 'Male' },
                { value: 'FEMALE', label: 'Female' },
                { value: 'OTHER',  label: 'Other' },
              ]}
              {...editForm.register('gender')}
            />
          </div>
          <div>
            <label className="form-label">Notes</label>
            <textarea
              className="form-input resize-none min-h-[80px]"
              placeholder="Any additional notes…"
              {...editForm.register('notes')}
            />
          </div>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setEditModal(false)}>Cancel</Button>
            <Button type="submit" loading={updatePatientMutation.isPending}>Save changes</Button>
          </div>
        </form>
      </Modal>

      {/* Delete patient confirmation */}
      <Modal open={deleteConfirm} onClose={() => setDeleteConfirm(false)} title="Delete Case" error={deleteError}>
        <div className="space-y-4">
          <p className="text-sm" style={{ color: colors.text.primary }}>
            Are you sure you want to permanently delete <strong>{patient.firstName} {patient.lastName}</strong>?
            This will remove all their conditions, parent links, therapist assignments, and cannot be undone.
          </p>
          <div className="flex gap-3">
            <Button variant="danger" onClick={() => { setDeleteError(null); deletePatientMut.mutate() }} loading={deletePatientMut.isPending}>
              <Trash2 size={14} /> Delete permanently
            </Button>
            <Button variant="secondary" onClick={() => setDeleteConfirm(false)}>Cancel</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}


// ── Change therapist on an ongoing plan ───────────────────────────────────────

export function ChangeTherapistModal({
  enrollment, onClose, onSaved,
}: {
  enrollment: EnrollmentResponse
  onClose: () => void
  onSaved: () => void
}) {
  const [therapistId, setTherapistId] = useState('')
  const [reason, setReason]           = useState('')
  const [error, setError]             = useState('')

  const { data: therapists = [], isLoading } = useQuery({
    queryKey: ['therapists'],
    queryFn:  () => usersApi.listTherapists(),
  })

  const options = therapists
    .filter((t: UserResponse) => t.id !== enrollment.therapistId)
    .map((t: UserResponse) => ({
      value: t.id,
      label: `${t.firstName} ${t.lastName}`,
    }))

  const mut = useMutation({
    mutationFn: () => enrollmentsApi.changeTherapist(enrollment.id, therapistId, reason.trim() || undefined),
    onSuccess: onSaved,
    onError: (err: unknown) => setError(getApiError(err, 'Could not change the therapist')),
  })

  return (
    <Modal open title="Change therapist" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl px-3 py-2.5 text-sm"
          style={{ background: surface.rowHover, color: colors.text.muted }}>
          Currently with{' '}
          <span style={{ color: colors.text.primary, fontWeight: 600 }}>
            {enrollment.therapistFirstName} {enrollment.therapistLastName}
          </span>
        </div>

        <Select
          label="New therapist"
          value={therapistId}
          onChange={e => setTherapistId(e.target.value)}
          placeholder={isLoading ? 'Loading…' : 'Select a therapist'}
          options={options}
        />

        <Input
          label="Reason (optional)"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Therapist on extended leave"
        />

        <p className="text-xs" style={{ color: colors.text.dim }}>
          Sessions and review meetings still ahead move to the new therapist. Anything already
          completed keeps the therapist who took it, so the history stays accurate.
        </p>

        {error && <p className="form-error">{error}</p>}
      </div>

      <div className="flex gap-2 justify-end mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          loading={mut.isPending}
          onClick={() => {
            if (!therapistId) { setError('Pick a therapist'); return }
            setError('')
            mut.mutate()
          }}
        >
          Change therapist
        </Button>
      </div>
    </Modal>
  )
}

// ── Edit an ongoing plan's schedule ───────────────────────────────────────────

export function EditScheduleModal({
  enrollment, onClose, onSaved,
}: {
  enrollment: EnrollmentResponse
  onClose: () => void
  onSaved: () => void
}) {
  const [effectiveDate, setEffectiveDate] = useState(todayStr())
  const [startTime, setStartTime]         = useState(enrollment.startTime)
  const [sessionDays, setSessionDays]     = useState<DayOfWeek[]>(
    enrollment.sessionDays.length > 0 ? enrollment.sessionDays : WEEK_DAYS.map(d => d.value))
  const [therapistId, setTherapistId]     = useState(enrollment.therapistId)
  const [reason, setReason]               = useState('')
  const [error, setError]                 = useState('')

  const { data: weeklyOffDays = [] } = useQuery({
    queryKey: ['organisation', 'weekly-off-days'],
    queryFn: organisationApi.getWeeklyOffDays,
  })
  const { data: therapists = [], isLoading: loadingTherapists } = useQuery({
    queryKey: ['therapists'],
    queryFn:  () => usersApi.listTherapists(),
  })

  const toggleSessionDay = (day: DayOfWeek) =>
    setSessionDays(prev => prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day])

  const mut = useMutation({
    mutationFn: () => enrollmentsApi.updateSchedule(enrollment.id, {
      effectiveDate,
      startTime,
      sessionDays,
      therapistId,
      reason: reason.trim() || undefined,
    }),
    onSuccess: onSaved,
    onError: (err: unknown) => setError(getApiError(err, 'Could not update the schedule')),
  })

  return (
    <Modal open title="Edit schedule" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div>
          <label className="form-label">Effective from</label>
          <input type="date" value={effectiveDate} min={todayStr()}
            onChange={e => setEffectiveDate(e.target.value)} className="form-input w-full" />
          <p className="text-[12.65px] mt-1" style={{ color: colors.text.dim }}>
            Sessions before this date are untouched; sessions on or after it move to the new time/days below.
          </p>
        </div>

        <TimePicker label="New time" value={startTime} onChange={setStartTime} />

        <div>
          <label className="form-label">Session Days</label>
          <div className="flex flex-wrap gap-1.5">
            {WEEK_DAYS.map(d => {
              const active = sessionDays.includes(d.value)
              const isWeeklyOff = weeklyOffDays.includes(d.value)
              return (
                <button
                  key={d.value}
                  type="button"
                  disabled={isWeeklyOff}
                  onClick={() => toggleSessionDay(d.value)}
                  title={isWeeklyOff ? 'Weekly off day for this organisation' : undefined}
                  className="rounded-full px-3 py-1.5 text-xs font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  style={active ? styles.filterTabActive : styles.filterTabInactive}
                >
                  {d.label}
                </button>
              )
            })}
          </div>
        </div>

        <Select
          label="Therapist"
          value={therapistId}
          onChange={e => setTherapistId(e.target.value)}
          placeholder={loadingTherapists ? 'Loading…' : 'Select a therapist'}
          options={therapists.map((t: UserResponse) => ({ value: t.id, label: `${t.firstName} ${t.lastName}` }))}
        />

        <Input
          label="Reason (optional)"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Parent requested a later slot"
        />

        <p className="text-xs" style={{ color: colors.text.dim }}>
          Sessions from the effective date onward move to the new time/days (and therapist, if
          changed) — the total session count stays the same. Anything before that date, and
          anything already completed, cancelled, or mid-reschedule, is untouched.
        </p>

        {error && <p className="form-error">{error}</p>}
      </div>

      <div className="flex gap-2 justify-end mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          loading={mut.isPending}
          onClick={() => {
            if (sessionDays.length === 0) { setError('Pick at least one session day'); return }
            if (!therapistId) { setError('Pick a therapist'); return }
            setError('')
            mut.mutate()
          }}
        >
          Save schedule
        </Button>
      </div>
    </Modal>
  )
}
