import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle, XCircle, ClipboardList, AlertTriangle, Clock,
  CalendarCheck, CalendarX, Fingerprint, Timer, ArrowLeft, ChevronLeft, ChevronRight, Pencil, MapPin, Download, Building2, ScanFace,
} from 'lucide-react'
import { eachDayOfInterval, format as formatDate, parseISO } from 'date-fns'
import { attendanceApi } from '../../api/attendance'
import { usersApi } from '../../api/users'
import { clinicsApi } from '../../api/clinics'
import { organisationApi } from '../../api/organisation'
import { publicHolidaysApi } from '../../api/publicHolidays'
import { leavesApi } from '../../api/leaves'
import { Card, StatCard } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { PageLoader } from '../../components/ui/Spinner'
import { EmptyState } from '../../components/ui/EmptyState'
import { Avatar } from '../../components/shared/Avatar'
import AttendanceHoursChart, { type AttendanceHoursDay } from '../../components/charts/AttendanceHoursChart'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { formatTime, formatDateTimeStr } from '../../lib/format'
import { CheckInReviewPanel, needsReview } from './CheckInReview'
import { exportRowsAsCsv, type CsvColumn } from '../../lib/exportCsv'
import { roleLabel } from '../../components/ui/Badge'
import { colors, styles, border, surface, accentAlpha, warningAlpha, successAlpha, dangerAlpha } from '../../theme'
import type { AttendanceEditEntry, AttendanceResponse, DayOfWeek, LeaveResponse, Role, StaffMemberResponse } from '../../types'

/** The office roles this page reports on — parents and children are never part of staff attendance. */
const STAFF_ROLES: Role[] = ['THERAPIST', 'OFFICE_ADMIN', 'CLINIC_HEAD', 'BUSINESS_OWNER']
const holdsRole = (m: StaffMemberResponse, role: Role) => m.role === role || (m.additionalRoles ?? []).includes(role)

const JS_TO_DOW: DayOfWeek[] = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']

function VerifyIcon({ ok }: { ok: boolean }) {
  return ok
    ? <CheckCircle size={14} style={{ color: colors.status.success }} />
    : <XCircle    size={14} style={{ color: colors.status.error }} />
}

function OverrideBadge({ approved }: { approved: boolean | null }) {
  if (approved === null) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
        style={{ background: warningAlpha(0.12), color: colors.status.warning }}
      >
        <Clock size={10} />
        Pending
      </span>
    )
  }
  return approved ? (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: successAlpha(0.12), color: colors.status.success }}
    >
      <CheckCircle size={10} />
      Approved
    </span>
  ) : (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: dangerAlpha(0.1), color: colors.status.error }}
    >
      <XCircle size={10} />
      Rejected
    </span>
  )
}

/** Why a check-in's face check failed, with the photo taken at that moment. Renders nothing when there is nothing to show. */
function FaceFailureDetails({ record }: { record: AttendanceResponse }) {
  if (!record.faceFailureReason && !record.faceFailureImage) return null
  return (
    <div className="mt-2 flex items-start gap-3 rounded-lg px-3 py-2"
      style={{ background: dangerAlpha(0.06), border: `1px solid ${dangerAlpha(0.2)}` }}>
      {record.faceFailureImage && (
        <img src={record.faceFailureImage} alt="Face captured at check-in" className="rounded-md object-cover flex-shrink-0"
          style={{ width: 96, height: 72 }} />
      )}
      <div className="text-xs min-w-0">
        <p className="font-semibold" style={{ color: colors.status.error }}>Face check failed</p>
        {record.faceFailureReason && <p className="mt-0.5" style={{ color: colors.text.primary }}>{record.faceFailureReason}</p>}
      </div>
    </div>
  )
}

// ── Per-employee aggregation ────────────────────────────────────────────────

interface EmployeeStats {
  member: StaffMemberResponse
  records: AttendanceResponse[]
  present: number
  absent: number
  verified: number
  avgHours: number | null
}

/** "120 m" / "3.4 km" — how far the check-in was from the clinic. */
const formatDistance = (meters: number) =>
  meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`

/**
 * How far from the clinic (or organisation) the employee was when they checked in; hovering shows the raw coordinates
 * and the link opens the spot on a map. When the check-in fell outside the geo-fence it is flagged in the warning colour.
 * Falls back to the coordinates when the place has no location configured to measure against.
 */
function CheckInLocation({ lat, lon, distanceMeters, place, mismatch = false }: {
  lat: number | null; lon: number | null; distanceMeters?: number | null; place?: string; mismatch?: boolean
}) {
  if (lat == null || lon == null) {
    return (
      <span className="flex items-center gap-1" style={{ color: mismatch ? colors.status.warning : colors.text.dim }}>
        <MapPin size={12} /> {mismatch ? 'Outside geo-fence · location not captured' : 'Location not captured'}
      </span>
    )
  }
  const coords = `${lat.toFixed(5)}, ${lon.toFixed(5)}`
  const label = distanceMeters != null
    ? `${formatDistance(distanceMeters)} from ${place || 'the clinic'}`
    : coords
  return (
    <a
      href={`https://www.google.com/maps?q=${lat},${lon}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex items-center gap-1 transition-colors ${mismatch ? 'font-semibold' : ''}`}
      style={{ color: mismatch ? colors.status.warning : colors.accent }}
      title={`Check-in location: ${coords} — click to open on a map`}
    >
      <MapPin size={12} /> {mismatch ? 'Outside geo-fence · ' : ''}{label}
    </a>
  )
}

/** "HH:mm" in the browser's local time, for a time input. */
const toHHmm = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
const fromMinutes = (mins: number) =>
  `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
/** A time on the record's own day, as the ISO instant the server stores. */
const atDay = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00`).toISOString()

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T/

/**
 * One edit-history entry: who made it and when, then what changed. Login / logout times are stored as exact instants and
 * drawn here in the viewer's own timezone — as a clock time only, unless the day differs from the record's own day.
 * Hours that did not change (or are blank on both sides) are left out.
 */
function EditHistoryEntry({ entry, recordDate }: { entry: AttendanceEditEntry; recordDate: string }) {
  const show = (v: string) => {
    if (!ISO_INSTANT.test(v)) return v
    const d = parseISO(v)
    return formatDate(d, formatDate(d, 'yyyy-MM-dd') === recordDate ? 'h:mm a' : 'd MMM, h:mm a')
  }
  const rows = entry.changes.filter(c => c.from !== c.to && !(c.from === '—' && c.to === '—'))
  return (
    <div className="rounded-lg px-3 py-2.5 text-xs flex flex-col gap-1.5" style={{ background: surface.filterStrip }}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold text-[13px]" style={{ color: colors.text.primary }}
          title={entry.editedByEmail ?? undefined}>
          {entry.editedByName ?? 'Unknown user'}
          {entry.editedByRole && <span className="font-normal" style={{ color: colors.text.dim }}> · {entry.editedByRole}</span>}
        </p>
        <p className="flex-shrink-0 whitespace-nowrap" style={{ color: colors.text.dim }}>{formatDateTimeStr(entry.editedAt)}</p>
      </div>
      {rows.map(c => (
        <div key={c.field} className="flex items-baseline gap-3">
          <span className="w-24 flex-shrink-0" style={{ color: colors.text.dim }}>{c.field}</span>
          <span className="tabular-nums" style={{ color: colors.text.dim, textDecoration: c.from === '—' ? undefined : 'line-through' }}>{show(c.from)}</span>
          <span style={{ color: colors.text.dim }}>→</span>
          <span className="tabular-nums font-medium" style={{ color: colors.text.primary }}>{show(c.to)}</span>
        </div>
      ))}
      {entry.note && <p className="italic" style={{ color: colors.text.muted }}>“{entry.note}”</p>}
    </div>
  )
}

/** The manual corrections made to one attendance record, newest first. Opened from the pencil mark in the punch report. */
function EditHistoryModal({ record, onClose }: { record: AttendanceResponse; onClose: () => void }) {
  const { data: history = [], isLoading, isError } = useQuery({
    queryKey: ['attendance-history', record.id],
    queryFn: () => attendanceApi.history(record.id),
  })
  return (
    <Modal open title="Edit history" onClose={onClose}>
      <p className="text-sm mb-3" style={{ color: colors.text.muted }}>
        <span className="font-semibold" style={{ color: colors.text.primary }}>{record.userFirstName} {record.userLastName}</span>
        {' · '}{new Date(record.attendanceDate + 'T00:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      {isLoading ? (
        <p className="text-xs" style={{ color: colors.text.dim }}>Loading…</p>
      ) : isError ? (
        <p className="text-xs" style={{ color: colors.text.dim }}>Could not load the edit history.</p>
      ) : history.length === 0 ? (
        <p className="text-xs" style={{ color: colors.text.dim }}>This record has not been edited.</p>
      ) : (
        <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
          {history.map((h: AttendanceEditEntry) => (
            <EditHistoryEntry key={h.id} entry={h} recordDate={record.attendanceDate} />
          ))}
        </div>
      )}
      <div className="flex justify-end mt-5 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
    </Modal>
  )
}

/**
 * Business Owner only: correct a record's login / logout time or its working hours. The hours and the two times move
 * together (changing the hours moves the logout time). Every save is kept in the record's edit history, shown below.
 */
function EditAttendanceModal({ record, onClose }: { record: AttendanceResponse; onClose: () => void }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [inTime, setInTime]   = useState(toHHmm(record.checkInTime))
  const [outTime, setOutTime] = useState(toHHmm(record.checkOutTime))
  const hoursOf = (i: string, o: string) => (i && o && minutesOf(o) > minutesOf(i) ? ((minutesOf(o) - minutesOf(i)) / 60).toFixed(2) : '')
  const [hours, setHours]     = useState(hoursOf(toHHmm(record.checkInTime), toHHmm(record.checkOutTime)))
  const [note, setNote]       = useState('')
  const [error, setError]     = useState('')

  const { data: history = [], isLoading: historyLoading } = useQuery({
    queryKey: ['attendance-history', record.id],
    queryFn: () => attendanceApi.history(record.id),
  })

  const changeIn = (v: string) => { setInTime(v); setHours(hoursOf(v, outTime)) }
  const changeOut = (v: string) => { setOutTime(v); setHours(hoursOf(inTime, v)) }
  const changeHours = (v: string) => {
    setHours(v)
    const h = parseFloat(v)
    if (inTime && !isNaN(h) && h > 0) {
      const out = minutesOf(inTime) + Math.round(h * 60)
      if (out < 24 * 60) setOutTime(fromMinutes(out))
    }
  }

  const mut = useMutation({
    mutationFn: () => attendanceApi.editTimes(record.id, {
      checkInTime: atDay(record.attendanceDate, inTime),
      checkOutTime: outTime ? atDay(record.attendanceDate, outTime) : null,
      note: note.trim() || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance'] })
      qc.invalidateQueries({ queryKey: ['attendance-history', record.id] })
      toast('Attendance corrected', 'success')
      onClose()
    },
    onError: (err) => setError(getApiError(err, 'Could not save the correction')),
  })

  const unchanged = inTime === toHHmm(record.checkInTime) && outTime === toHHmm(record.checkOutTime)

  return (
    <Modal open title={needsReview(record) ? 'Review & correct attendance' : 'Correct attendance'} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {needsReview(record) && (
          <div className="pb-4" style={{ borderBottom: `1px solid ${border.divider}` }}>
            <p className="text-[11px] font-semibold uppercase tracking-wider mb-2" style={{ color: colors.text.dim }}>Review check-in</p>
            <CheckInReviewPanel record={record} />
          </div>
        )}
        <p className="text-sm" style={{ color: colors.text.muted }}>
          <span className="font-semibold" style={{ color: colors.text.primary }}>{record.userFirstName} {record.userLastName}</span>
          {' · '}{new Date(record.attendanceDate + 'T00:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input label="Login time" type="time" value={inTime} onChange={e => changeIn(e.target.value)} />
          <Input label="Logout time" type="time" value={outTime} onChange={e => changeOut(e.target.value)} />
          <Input label="Working hours" type="number" min="0" step="0.25" value={hours} onChange={e => changeHours(e.target.value)} />
        </div>
        <p className="text-xs -mt-2" style={{ color: colors.text.dim }}>
          Change the login or logout time and the hours follow; change the hours and the logout time moves. Leave the logout
          time empty if the employee has not logged out.
        </p>

        <Input label="Reason (optional)" value={note} onChange={e => setNote(e.target.value)}
          placeholder="Forgot to log out; left at 6 PM" />

        {error && <p className="form-error">{error}</p>}

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: colors.text.dim }}>Edit history</p>
          {historyLoading ? (
            <p className="text-xs" style={{ color: colors.text.dim }}>Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-xs" style={{ color: colors.text.dim }}>This record has not been edited.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-48 overflow-y-auto">
              {history.map((h: AttendanceEditEntry) => (
                <EditHistoryEntry key={h.id} entry={h} recordDate={record.attendanceDate} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-2 justify-end mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          loading={mut.isPending}
          onClick={() => {
            if (!inTime) { setError('Enter the login time'); return }
            if (outTime && minutesOf(outTime) <= minutesOf(inTime)) { setError('The logout time must be after the login time'); return }
            if (unchanged) { setError('Change the login time, the logout time or the working hours'); return }
            setError('')
            mut.mutate()
          }}
        >
          Save correction
        </Button>
      </div>
    </Modal>
  )
}

function hoursWorked(r: AttendanceResponse): number | null {
  if (!r.checkInTime || !r.checkOutTime) return null
  return (new Date(r.checkOutTime).getTime() - new Date(r.checkInTime).getTime()) / 3_600_000
}

// ── CSV reports ───────────────────────────────────────────────────────────────

interface ReportRow {
  employee: string
  role: string
  date: string
  status: string
  record: AttendanceResponse | null
}

/**
 * One row per calendar day in the range for one employee: the day's record when they checked in, otherwise why there
 * is none — public holiday, the organisation's weekly off, approved leave, or Absent. Rows for days with no record
 * are what make the file usable for payroll, where the days not worked matter as much as the hours.
 */
function reportRows(
  member: StaffMemberResponse, records: AttendanceResponse[], leaves: LeaveResponse[],
  from: string, to: string, weeklyOffSet: Set<string>, holidayNames: Map<string, string>,
): ReportRow[] {
  const byDate = new Map(records.map(r => [r.attendanceDate, r]))
  const name = `${member.firstName} ${member.lastName}`.trim()
  return eachDayOfInterval({ start: parseISO(from), end: parseISO(to) }).map(d => {
    const date = formatDate(d, 'yyyy-MM-dd')
    const record = byDate.get(date) ?? null
    let status: string
    if (record?.checkInTime) {
      // A past day with a login but no logout is flagged — the hours can't be worked out for it.
      status = !record.checkOutTime && date < formatDate(new Date(), 'yyyy-MM-dd') ? 'Present - no logout recorded' : 'Present'
    }
    else if (holidayNames.has(date)) status = `Holiday - ${holidayNames.get(date)}`
    else if (weeklyOffSet.has(JS_TO_DOW[d.getDay()])) status = 'Weekly off'
    else if (leaves.some(l => l.leaveDate <= date && date <= l.endDate)) status = 'Leave'
    else status = 'Absent'
    return { employee: name, role: roleLabel(member.role, member.customRole), date, status, record }
  })
}

const REPORT_COLUMNS: CsvColumn<ReportRow>[] = [
  { header: 'Employee', value: r => r.employee },
  { header: 'Role', value: r => r.role },
  { header: 'Date', value: r => r.date },
  { header: 'Day', value: r => formatDate(parseISO(r.date), 'EEE') },
  { header: 'Status', value: r => r.status },
  { header: 'Clinic / Location', value: r => r.record?.clinicName },
  { header: 'Login time', value: r => toHHmm(r.record?.checkInTime ?? null) },
  { header: 'Logout time', value: r => toHHmm(r.record?.checkOutTime ?? null) },
  { header: 'Working hours', value: r => {
    const h = r.record ? hoursWorked(r.record) : null
    return h === null ? '' : h.toFixed(2)
  } },
  { header: 'Geo verified', value: r => (r.record?.checkInTime ? (r.record.geoVerified ? 'Yes' : 'No') : '') },
  { header: 'Face verified', value: r => (r.record?.checkInTime ? (r.record.faceVerified ? 'Yes' : 'No') : '') },
  { header: 'Check-in latitude', value: r => r.record?.checkInLatitude },
  { header: 'Check-in longitude', value: r => r.record?.checkInLongitude },
  { header: 'Manually edited', value: r => (r.record?.manuallyEdited ? 'Yes' : '') },
]

const fileSafe = (s: string) => s.trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')

// ── Employee detail panel ────────────────────────────────────────────────────
// Rendered in place of the employee list (not a modal/drawer) — same pattern as
// Analytics > Cases: select one row, the list gets out of the way, an "All
// employees" link brings it back. Keeps the loaded detail directly where you were
// looking instead of appended below a list that can run long.

function EmployeeDetailPanel({ stats, from, to, clinicName, weeklyOffSet, holidayNames, leaves, onBack }: {
  stats: EmployeeStats; from: string; to: string; clinicName: string
  weeklyOffSet: Set<string>; holidayNames: Map<string, string>; leaves: LeaveResponse[]; onBack: () => void
}) {
  const { member, records, present, absent, verified, avgHours } = stats
  const [editingRecord, setEditingRecord] = useState<AttendanceResponse | null>(null)

  const dayRange = useMemo(
    () => eachDayOfInterval({ start: parseISO(from), end: parseISO(to) }),
    [from, to]
  )
  const recordsByDate = useMemo(
    () => new Map(records.map(r => [r.attendanceDate, r])),
    [records]
  )

  // Daily records are paged a week at a time, newest week first. Weeks are 7-day blocks counted back from the end
  // of the chosen range, so the default "last seven days" view is exactly one page.
  const [weekIdx, setWeekIdx] = useState(0)
  useEffect(() => { setWeekIdx(0) }, [from, to])
  const weeks = useMemo(() => {
    const out: { start: string; end: string }[] = []
    for (let i = dayRange.length - 1; i >= 0; i -= 7) {
      out.push({
        start: formatDate(dayRange[Math.max(0, i - 6)], 'yyyy-MM-dd'),
        end: formatDate(dayRange[i], 'yyyy-MM-dd'),
      })
    }
    return out
  }, [dayRange])
  const week = weeks[Math.min(weekIdx, weeks.length - 1)]
  const weekRecords = week
    ? [...records].reverse().filter(r => r.attendanceDate >= week.start && r.attendanceDate <= week.end)
    : []

  // One bar per calendar day. A day that isn't an ordinary working day is tagged so the chart can shade it:
  // a public holiday first, then the org's weekly off day, then this person's approved leave.
  const hoursDays: AttendanceHoursDay[] = dayRange.map(d => {
    const key = formatDate(d, 'yyyy-MM-dd')
    const r = recordsByDate.get(key)
    const leave = leaves.find(l => l.leaveDate <= key && key <= l.endDate)
    const holiday = holidayNames.get(key)
    const kind: AttendanceHoursDay['kind'] =
      holiday !== undefined ? 'holiday' : weeklyOffSet.has(JS_TO_DOW[d.getDay()]) ? 'weeklyOff' : leave ? 'leave' : null
    return {
      date: key, label: formatDate(d, 'd MMM'),
      hours: r ? hoursWorked(r) : null,
      checkIn: r?.checkInTime ?? null,
      checkOut: r?.checkOutTime ?? null,
      kind,
      kindNote: kind === 'holiday' ? holiday : kind === 'leave' ? (leave?.categoryName ?? undefined) : undefined,
    }
  })

  return (
    <Card>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm font-medium mb-4 transition-colors"
        style={{ color: colors.text.muted }}
        onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
        onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
      >
        <ArrowLeft size={14} /> All employees
      </button>

      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <Avatar
            initials={`${member.firstName[0] ?? ''}${member.lastName[0] ?? ''}`}
            name={`${member.firstName} ${member.lastName}`}
            size="xl" bold
          />
          <div className="min-w-0">
            <p className="font-semibold truncate" style={{ color: colors.text.heading }}>
              {member.firstName} {member.lastName}
            </p>
            <p className="text-sm truncate" style={{ color: colors.text.muted }}>
              {roleLabel(member.role, member.customRole)}{clinicName && ` · ${clinicName}`}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="ml-auto flex-shrink-0"
            onClick={() => exportRowsAsCsv(
              `attendance_${fileSafe(`${member.firstName} ${member.lastName}`)}_${from}_to_${to}.csv`,
              reportRows(member, records, leaves, from, to, weeklyOffSet, holidayNames),
              REPORT_COLUMNS,
            )}
          >
            <Download size={14} /> Download report
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3">
          <StatCard label="Present"            value={present}  icon={<CalendarCheck size={18} />} color="green" />
          <StatCard label="Absent"              value={absent}   icon={<CalendarX size={18} />}     color="purple" />
          <StatCard label="Biometric Verified"  value={verified} icon={<Fingerprint size={18} />}    color="blue" />
          <StatCard
            label="Avg Hours / Day"
            value={avgHours === null ? '—' : avgHours.toFixed(1)}
            icon={<Timer size={18} />}
            color="teal"
          />
        </div>

        {/* Hours worked per day — histogram; hover shows check-in/out too */}
        <div>
          <h3 className="text-sm font-semibold mb-2" style={{ color: colors.text.heading }}>Hours worked per day</h3>
          <AttendanceHoursChart days={hoursDays} />
        </div>

        {/* Daily records */}
        <div>
          <h3 className="text-sm font-semibold mb-2" style={{ color: colors.text.heading }}>Daily records</h3>
          {records.length === 0 ? (
            <p className="text-sm" style={{ color: colors.text.dim }}>No attendance records in this period.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {weeks.length > 1 && week && (
                <div className="flex items-center justify-between gap-2 mb-1">
                  <p className="text-xs" style={{ color: colors.text.dim }}>
                    Week {weekIdx + 1} of {weeks.length} · {formatDate(parseISO(week.start), 'd MMM')} – {formatDate(parseISO(week.end), 'd MMM')}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setWeekIdx(i => Math.max(0, i - 1))}
                      disabled={weekIdx === 0}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-40"
                      style={{ border: border.card, color: colors.text.primary }}
                    >
                      <ChevronLeft size={14} /> Newer
                    </button>
                    <button
                      onClick={() => setWeekIdx(i => Math.min(weeks.length - 1, i + 1))}
                      disabled={weekIdx >= weeks.length - 1}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-40"
                      style={{ border: border.card, color: colors.text.primary }}
                    >
                      Older <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
              {weekRecords.length === 0 && (
                <p className="text-sm" style={{ color: colors.text.dim }}>No attendance records this week.</p>
              )}
              {weekRecords.map(r => (
                <div key={r.id} className="rounded-xl p-3" style={styles.card}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium" style={{ color: colors.text.primary }}>
                      {new Date(r.attendanceDate + 'T00:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                    </p>
                    <div className="flex items-center gap-2">
                      {r.manuallyEdited && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: warningAlpha(0.12), color: colors.status.warning }}>
                          Edited
                        </span>
                      )}
                      {r.faceOverride && <OverrideBadge approved={r.overrideApproved} />}
                      <button
                        type="button"
                        onClick={() => setEditingRecord(r)}
                        className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg transition-colors"
                        style={{ color: colors.accent, background: accentAlpha(0.08) }}
                        title="Correct the login / logout time or working hours"
                      >
                        <Pencil size={11} /> {needsReview(r) ? 'Review / Edit' : 'Edit'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-xs" style={{ color: colors.text.muted }}>
                    <span>In {formatTime(r.checkInTime)}</span>
                    {r.checkInTime && !r.checkOutTime ? (
                      // No logout: on a past day that is a gap to fix (Edit above); today it just means they are still in.
                      r.attendanceDate < formatDate(new Date(), 'yyyy-MM-dd') ? (
                        <span className="flex items-center gap-1 font-semibold" style={{ color: colors.status.warning }}>
                          <AlertTriangle size={12} /> No logout recorded
                        </span>
                      ) : (
                        <span style={{ color: colors.text.dim }}>Out — still checked in</span>
                      )
                    ) : (
                      <span>Out {formatTime(r.checkOutTime)}</span>
                    )}
                    <span className="flex items-center gap-1"><VerifyIcon ok={r.geoVerified} /> Geo</span>
                    <span className="flex items-center gap-1" title={r.faceDistance != null ? `Face distance ${r.faceDistance.toFixed(2)} — lower is closer — it matches when under the configured threshold` : undefined}><VerifyIcon ok={r.faceVerified} /> Face</span>
                    {r.checkInTime && (
                      <span className="flex items-center gap-1" style={{ color: colors.text.primary }}>
                        <Building2 size={12} style={{ color: colors.text.dim }} /> {r.clinicName || '—'}
                      </span>
                    )}
                    <CheckInLocation lat={r.checkInLatitude} lon={r.checkInLongitude} distanceMeters={r.checkInDistanceMeters} place={r.clinicName} mismatch={!!r.checkInTime && !r.geoVerified} />
                  </div>
                  <FaceFailureDetails record={r} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {editingRecord && <EditAttendanceModal record={editingRecord} onClose={() => setEditingRecord(null)} />}
    </Card>
  )
}

// ── Daily punch report (the employee × day matrix) ───────────────────────────

const PUNCH_FMT = 'hh:mm a'
const punchTime = (iso: string) => formatDate(new Date(iso), PUNCH_FMT)

/**
 * One row per employee, one column per day in the range, each cell the login time above the logout time. A past day
 * with a login but no logout is shaded with a warning mark; a geo mismatch and a manual edit get their own marks. A day
 * with no record says why — holiday, weekly off, leave — or shows a dash for absent. The employee and role columns stay
 * put while the days scroll sideways; clicking a time opens that record to correct, clicking the name opens the employee.
 */
function PunchReport({ rows, from, to, weeklyOffSet, holidayNames, leaves, clinicMap, onOpenEmployee, onEditRecord, onViewHistory }: {
  rows: EmployeeStats[]
  from: string
  to: string
  weeklyOffSet: Set<string>
  holidayNames: Map<string, string>
  leaves: LeaveResponse[]
  clinicMap: Record<string, string>
  onOpenEmployee: (memberId: string) => void
  onEditRecord: (record: AttendanceResponse) => void
  onViewHistory: (record: AttendanceResponse) => void
}) {
  const days = useMemo(() => eachDayOfInterval({ start: parseISO(from), end: parseISO(to) }).reverse(), [from, to])
  const todayKey = formatDate(new Date(), 'yyyy-MM-dd')
  const leavesByUser = useMemo(() => {
    const m = new Map<string, LeaveResponse[]>()
    for (const l of leaves) m.set(l.therapistId, [...(m.get(l.therapistId) ?? []), l])
    return m
  }, [leaves])

  const stickyBase: React.CSSProperties = { position: 'sticky', backgroundColor: surface.card, zIndex: 1 }
  // The header tint is translucent, so the sticky headers get a solid card colour underneath it — otherwise the date
  // headers scrolling beneath them show straight through.
  const headCell: React.CSSProperties = {
    backgroundColor: surface.card,
    backgroundImage: `linear-gradient(${surface.filterStrip}, ${surface.filterStrip})`,
    borderBottom: `1px solid ${border.divider}`,
  }
  const NAME_W = 190

  return (
    <div className="rounded-xl overflow-hidden" style={styles.card}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2" style={{ borderBottom: `1px solid ${border.divider}` }}>
        <h2 className="text-base font-semibold" style={{ color: colors.text.heading }}>Daily Punch Report</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: colors.text.muted }}>
          <span className="flex items-center gap-1"><AlertTriangle size={11} style={{ color: colors.status.warning }} /> No logout recorded</span>
          <span className="flex items-center gap-1"><MapPin size={11} style={{ color: colors.status.warning }} /> Outside geo-fence</span>
          <span className="flex items-center gap-1"><ScanFace size={11} style={{ color: colors.status.warning }} /> Face not matched</span>
          <span className="flex items-center gap-1"><Pencil size={10} style={{ color: colors.text.dim }} /> Edited</span>
          <span style={{ color: colors.text.dim }}>Click a time to correct it</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="text-sm" style={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: '100%' }}>
          <thead>
            <tr>
              <th className="text-left py-2.5 px-4 text-xs font-semibold" style={{ ...stickyBase, ...headCell, left: 0, minWidth: NAME_W, width: NAME_W, zIndex: 2, color: colors.text.heading }}>
                Employee
              </th>
              <th className="hidden md:table-cell text-left py-2.5 px-4 text-xs font-semibold"
                style={{ ...stickyBase, ...headCell, left: NAME_W, minWidth: 190, zIndex: 2, color: colors.text.heading, borderRight: `1px solid ${border.divider}` }}>
                Role
              </th>
              {days.map(d => (
                <th key={d.toISOString()} className="text-left py-2.5 px-3 text-xs font-semibold whitespace-nowrap" style={{ ...headCell, minWidth: 112, color: colors.text.heading }}>
                  <div>{formatDate(d, 'dd-MM-yyyy')}</div>
                  <div className="font-normal" style={{ color: colors.text.muted }}>{formatDate(d, 'EEEE')}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(stats => {
              const m = stats.member
              const byDate = new Map(stats.records.map(r => [r.attendanceDate, r]))
              const myLeaves = leavesByUser.get(m.id) ?? []
              return (
                <tr key={m.id}>
                  <td className="py-2.5 px-4 align-top" style={{ ...stickyBase, left: 0, minWidth: NAME_W, width: NAME_W, borderBottom: `1px solid ${border.divider}` }}>
                    <button type="button" onClick={() => onOpenEmployee(m.id)} className="text-left" title="Open this employee's attendance">
                      <p className="font-semibold text-sm" style={{ color: colors.text.primary }}>{m.firstName} {m.lastName}</p>
                    </button>
                    <p className="text-[11px] mt-0.5" style={{ color: colors.text.dim }}>
                      <span style={{ color: colors.status.success }}>{stats.present} present</span>
                      {' · '}<span style={{ color: stats.absent > 0 ? colors.status.error : colors.text.dim }}>{stats.absent} absent</span>
                      {stats.avgHours !== null && <> · {stats.avgHours.toFixed(1)}h avg</>}
                    </p>
                    <p className="md:hidden text-[11px]" style={{ color: colors.text.muted }}>{roleLabel(m.role, m.customRole)}</p>
                  </td>
                  <td className="hidden md:table-cell py-2.5 px-4 align-top"
                    style={{ ...stickyBase, left: NAME_W, minWidth: 190, borderBottom: `1px solid ${border.divider}`, borderRight: `1px solid ${border.divider}` }}>
                    <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{roleLabel(m.role, m.customRole)}</p>
                    {m.clinicId && <p className="text-[11px]" style={{ color: colors.text.dim }}>{clinicMap[m.clinicId] ?? ''}</p>}
                  </td>
                  {days.map(d => {
                    const date = formatDate(d, 'yyyy-MM-dd')
                    const rec = byDate.get(date)
                    const cellStyle: React.CSSProperties = { borderBottom: `1px solid ${border.divider}`, minWidth: 112 }

                    if (rec?.checkInTime) {
                      const missingOut = !rec.checkOutTime && date < todayKey
                      const offGeo = !rec.geoVerified
                      const faceMismatch = !rec.faceVerified
                      return (
                        <td key={date} className="p-0 align-top" style={{ ...cellStyle, background: (missingOut || offGeo || faceMismatch) ? warningAlpha(0.10) : rec.manuallyEdited ? accentAlpha(0.10) : undefined }}>
                          <button
                            type="button"
                            onClick={() => onEditRecord(rec)}
                            className="w-full text-left px-3 py-2.5 transition-colors"
                            title={[
                              rec.clinicName,
                              missingOut ? 'No logout recorded' : undefined,
                              offGeo ? 'Check-in was outside the geo-fence' : undefined,
                              faceMismatch ? 'Face did not match' : undefined,
                              rec.manuallyEdited ? 'Times were corrected by hand' : undefined,
                              'Click to correct',
                            ].filter(Boolean).join(' · ')}
                            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = accentAlpha(0.06)}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                          >
                            <span className="flex items-center gap-1.5 text-xs tabular-nums underline" style={{ color: colors.text.primary }}>
                              {punchTime(rec.checkInTime)}
                              {missingOut && <AlertTriangle size={13} style={{ color: colors.status.warning }} />}
                              {offGeo && <MapPin size={12} style={{ color: colors.status.warning }} />}
                              {faceMismatch && <ScanFace size={12} style={{ color: colors.status.warning }} />}
                              {rec.manuallyEdited && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  title="View edit history"
                                  aria-label="View edit history"
                                  onClick={e => { e.stopPropagation(); onViewHistory(rec) }}
                                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onViewHistory(rec) } }}
                                  className="inline-flex items-center justify-center rounded p-1 -m-0.5 cursor-pointer no-underline transition-colors hover:bg-white/10"
                                  style={{ color: colors.accent, background: accentAlpha(0.12) }}
                                >
                                  <Pencil size={11} />
                                </span>
                              )}
                            </span>
                            {rec.checkOutTime ? (
                              <span className="block text-xs tabular-nums underline mt-0.5" style={{ color: colors.text.primary }}>{punchTime(rec.checkOutTime)}</span>
                            ) : !missingOut ? (
                              <span className="block text-[11px] mt-0.5" style={{ color: colors.text.dim }}>still in</span>
                            ) : null}
                          </button>
                        </td>
                      )
                    }

                    // No record: say why, or a dash for absent.
                    const holiday = holidayNames.get(date)
                    const weeklyOff = weeklyOffSet.has(JS_TO_DOW[d.getDay()])
                    const onLeave = myLeaves.some(l => l.leaveDate <= date && date <= l.endDate)
                    const [text, color, bg] = holiday !== undefined ? ['Holiday', colors.status.warning, warningAlpha(0.06)]
                      : weeklyOff ? ['Off', colors.text.dim, surface.filterStrip]
                      : onLeave ? ['Leave', 'rgb(var(--color-purple-raw))', 'rgba(var(--color-purple-raw), 0.10)']
                      : ['–', colors.text.dim, undefined]
                    return (
                      <td key={date} className="px-3 py-2.5 align-top text-xs" style={{ ...cellStyle, color, background: bg }}
                        title={holiday ?? (weeklyOff ? 'Weekly off' : onLeave ? 'On approved leave' : 'No attendance recorded')}>
                        {text}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AttendanceManagementPage({ asTab = false }: { asTab?: boolean }) {
  const today = new Date().toISOString().split('T')[0]
  // Default to the last seven days inclusive of today — a single-day window
  // opened on an empty table before anyone had checked in.
  const sevenDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)
    .toISOString().split('T')[0]
  // The native date input fires onChange for every intermediate field it commits (year, then
  // month, then day) while its own popup is still open — driving the query straight off that
  // reloads the page mid-selection. `from`/`to` (what the query keys off) only catch up to the
  // draft values a moment after typing/clicking stops, so the picker stays put until you're done.
  const [fromDraft, setFromDraft] = useState(sevenDaysAgo)
  const [toDraft, setToDraft]     = useState(today)
  const [from, setFrom] = useState(sevenDaysAgo)
  const [to, setTo]     = useState(today)
  // The open employee lives in the address (?employee=…), so the browser's Back button returns from an employee to the
  // list — a plain piece of state would send Back out of the Workforce page altogether.
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const selectedId = searchParams.get('employee')
  const setSelectedId = (id: string | null) => {
    const next = new URLSearchParams(searchParams)
    if (id) {
      next.set('employee', id)
      setSearchParams(next, { state: { fromList: true } })        // a new history entry, so Back comes back to the list
    } else if ((location.state as { fromList?: boolean } | null)?.fromList) {
      navigate(-1)                                                  // opened from the list in this visit: step back
    } else {
      next.delete('employee')                                       // opened from a link: just drop it
      setSearchParams(next, { replace: true })
    }
  }
  const [branchId, setBranchId]     = useState('')
  // Therapists by default — the group whose attendance is checked most; '' shows every office role.
  const [roleFilter, setRoleFilter] = useState<Role | ''>('THERAPIST')
  const [editingRecord, setEditingRecord] = useState<AttendanceResponse | null>(null)
  const [historyRecord, setHistoryRecord] = useState<AttendanceResponse | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setFrom(fromDraft), 600)
    return () => clearTimeout(t)
  }, [fromDraft])

  useEffect(() => {
    const t = setTimeout(() => setTo(toDraft), 600)
    return () => clearTimeout(t)
  }, [toDraft])

  const { toast } = useToast()
  const qc = useQueryClient()

  const { data: records = [], isLoading: recordsLoading } = useQuery({
    queryKey: ['attendance', 'all', from, to],
    queryFn: () => attendanceApi.listAll(from, to),
    // Keep the outgoing range's records on screen while a new range loads, instead of
    // blanking the whole page (and the date filters with it) on every date change.
    placeholderData: (previousData) => previousData,
  })

  const { data: members = [], isLoading: membersLoading } = useQuery({
    queryKey: ['members'],
    queryFn: () => usersApi.listMembers(),
  })

  const { data: clinics = [] } = useQuery({ queryKey: ['clinics'], queryFn: clinicsApi.list })
  const clinicMap = useMemo(() => Object.fromEntries(clinics.map(c => [c.id, c.name])), [clinics])

  const { data: weeklyOffDays = [] } = useQuery({
    queryKey: ['organisation', 'weekly-off-days'],
    queryFn: organisationApi.getWeeklyOffDays,
  })
  const { data: holidays = [] } = useQuery({
    queryKey: ['public-holidays'],
    queryFn: publicHolidaysApi.list,
  })
  const holidayDates = useMemo(() => new Set(holidays.map(h => h.holidayDate)), [holidays])
  const holidayNames = useMemo(() => new Map(holidays.map(h => [h.holidayDate, h.name] as [string, string])), [holidays])
  const weeklyOffSet = useMemo(() => new Set(weeklyOffDays), [weeklyOffDays])

  // Approved leave — marks leave days in the punch report and in an employee's detail chart.
  const { data: approvedLeaves = [] } = useQuery({
    queryKey: ['leaves', 'APPROVED'],
    queryFn: () => leavesApi.list('APPROVED'),
  })

  const reviewMut = useMutation({
    mutationFn: ({ id, approved }: { id: string; approved: boolean }) =>
      attendanceApi.reviewOverride(id, approved),
    onSuccess: (updated) => {
      qc.setQueryData(['attendance', 'all', from, to], (prev: AttendanceResponse[] | undefined) =>
        (prev ?? []).map(r => r.id === updated.id ? updated : r)
      )
      toast(updated.overrideApproved ? 'Check-in approved' : 'Check-in rejected', 'success')
    },
    onError: (err) => toast(getApiError(err, 'Review failed'), 'error'),
  })

  // Working days in the selected range — excludes the org's weekly-off days (e.g. Sundays)
  // and public holidays, so those don't inflate everyone's "Absent" count.
  const workingDaysInRange = useMemo(() => {
    const days = eachDayOfInterval({ start: parseISO(from), end: parseISO(to) })
    const working = days.filter(d => {
      const key = formatDate(d, 'yyyy-MM-dd')
      return !weeklyOffSet.has(JS_TO_DOW[d.getDay()]) && !holidayDates.has(key)
    })
    return Math.max(1, working.length)
  }, [from, to, weeklyOffSet, holidayDates])

  const employeeStats = useMemo<EmployeeStats[]>(() => {
    const byUser = new Map<string, AttendanceResponse[]>()
    for (const r of records) {
      const list = byUser.get(r.userId) ?? []
      list.push(r)
      byUser.set(r.userId, list)
    }
    return members
      .filter(m => m.isActive && STAFF_ROLES.some(r => holdsRole(m, r)))
      .map(member => {
        const recs = (byUser.get(member.id) ?? []).slice().sort((a, b) => a.attendanceDate.localeCompare(b.attendanceDate))
        const present = recs.filter(r => r.checkInTime).length
        const verified = recs.filter(r => r.geoVerified && r.faceVerified).length
        const hours = recs.map(hoursWorked).filter((h): h is number => h !== null)
        return {
          member, records: recs, present,
          absent: Math.max(0, workingDaysInRange - present),
          verified,
          avgHours: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
        }
      })
      .sort((a, b) => `${a.member.firstName} ${a.member.lastName}`.localeCompare(`${b.member.firstName} ${b.member.lastName}`))
  }, [records, members, workingDaysInRange])

  const selectedStats = employeeStats.find(e => e.member.id === selectedId) ?? null

  // Role filter (office roles only), then branch: staff based at the chosen clinic plus anyone who checked in there.
  const visibleStats = useMemo(
    () => employeeStats
      .filter(e => !roleFilter || holdsRole(e.member, roleFilter))
      .filter(e => !branchId || e.member.clinicId === branchId || e.records.some(r => r.clinicId === branchId)),
    [employeeStats, branchId, roleFilter],
  )

  // Org-wide report: every employee shown (all branches, or the chosen one), every day in the range. Approved leave is
  // read through the query cache so a leave day isn't reported as Absent.
  const [downloading, setDownloading] = useState(false)
  const downloadAll = async () => {
    setDownloading(true)
    try {
      let leaves: LeaveResponse[] = []
      try {
        leaves = await qc.fetchQuery({ queryKey: ['leaves', 'APPROVED'], queryFn: () => leavesApi.list('APPROVED'), staleTime: 60_000 })
      } catch {
        toast('Leave days could not be loaded — they will show as Absent in this file', 'error')
      }
      const rows = visibleStats.flatMap(e =>
        reportRows(e.member, e.records, leaves.filter(l => l.therapistId === e.member.id), from, to, weeklyOffSet, holidayNames))
      exportRowsAsCsv(`attendance_all-staff_${from}_to_${to}.csv`, rows, REPORT_COLUMNS)
    } finally {
      setDownloading(false)
    }
  }

  const pendingOverrides = records.filter(r => r.faceOverride && r.overrideApproved === null)

  // Only the roster gates the full-page loader — records use placeholderData above, so a date
  // change refetches quietly in the background instead of unmounting the filters mid-use.
  const isLoading = membersLoading

  if (isLoading) return <PageLoader />

  const DateFilters = (
    <div className="flex flex-wrap items-center gap-2">
      <Input label="" type="date" value={fromDraft} onChange={e => setFromDraft(e.target.value)} className="text-sm" />
      <span className="text-sm" style={{ color: colors.text.muted }}>to</span>
      <Input label="" type="date" value={toDraft} onChange={e => setToDraft(e.target.value)} className="text-sm" />
      <Select
        label=""
        value={roleFilter}
        onChange={e => setRoleFilter(e.target.value as Role | '')}
        placeholder="All office roles"
        options={STAFF_ROLES.map(r => ({ value: r, label: roleLabel(r) }))}
      />
      <Select
        label=""
        value={branchId}
        onChange={e => setBranchId(e.target.value)}
        placeholder="All branches"
        options={clinics.map(c => ({ value: c.id, label: c.name }))}
      />
      <Button variant="secondary" onClick={downloadAll} loading={downloading} disabled={visibleStats.length === 0}>
        <Download size={14} /> Download staff report
      </Button>
    </div>
  )

  return (
    <div className={asTab ? 'space-y-6' : 'p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6'}>

      {/* ── Header ── */}
      {asTab ? (
        <div className="flex justify-end">{DateFilters}</div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg md:text-xl font-bold" style={{ color: colors.text.heading }}>
              Attendance Management
            </h1>
            <p className="text-sm mt-1" style={{ color: colors.text.muted }}>
              View and monitor staff attendance
            </p>
          </div>
          {DateFilters}
        </div>
      )}

      {/* ── Pending override reviews ── */}
      {pendingOverrides.length > 0 && (
        <Card>
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle size={16} style={{ color: colors.status.warning }} />
            <h2 className="text-base font-semibold" style={{ color: colors.text.heading }}>
              Pending Review
            </h2>
            <span
              className="inline-flex items-center justify-center rounded-full text-xs font-bold w-5 h-5"
              style={{ background: warningAlpha(0.15), color: colors.status.warning }}
            >
              {pendingOverrides.length}
            </span>
          </div>
          <p className="text-sm mb-4" style={{ color: colors.text.muted }}>
            These staff members checked in with a face mismatch — their face didn’t match the one they registered. Review each check-in and mark it as valid or invalid.
          </p>
          <div className="flex flex-col gap-3">
            {pendingOverrides.map(r => (
              <div
                key={r.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl px-4 py-3"
                style={{ background: warningAlpha(0.06), border: `1px solid ${warningAlpha(0.2)}` }}
              >
                <div>
                  <p className="font-semibold text-sm" style={{ color: colors.text.primary }}>
                    {r.userFirstName} {r.userLastName}
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
                    {r.clinicName} · {new Date(r.attendanceDate).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(r.checkInTime)}
                  </p>
                  <div className="text-xs mt-1"><CheckInLocation lat={r.checkInLatitude} lon={r.checkInLongitude} distanceMeters={r.checkInDistanceMeters} place={r.clinicName} mismatch={!r.geoVerified} /></div>
                  <FaceFailureDetails record={r} />
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <Button
                    variant="secondary"
                    onClick={() => reviewMut.mutate({ id: r.id, approved: true })}
                    loading={reviewMut.isPending && reviewMut.variables?.id === r.id && reviewMut.variables?.approved === true}
                    disabled={reviewMut.isPending}
                  >
                    <CheckCircle size={14} />
                    Approve
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => reviewMut.mutate({ id: r.id, approved: false })}
                    loading={reviewMut.isPending && reviewMut.variables?.id === r.id && reviewMut.variables?.approved === false}
                    disabled={reviewMut.isPending}
                  >
                    <XCircle size={14} />
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* ── Employees ──
          Selecting one replaces the list with its detail panel — like Analytics > Cases,
          but collapsing the list instead of appending the detail below it, so a long
          roster never buries the thing you just clicked on. */}
      {selectedStats ? (
        <EmployeeDetailPanel
          stats={selectedStats}
          from={from}
          to={to}
          clinicName={selectedStats.member.clinicId ? (clinicMap[selectedStats.member.clinicId] ?? '') : ''}
          weeklyOffSet={weeklyOffSet}
          holidayNames={holidayNames}
          leaves={approvedLeaves.filter(l => l.therapistId === selectedStats.member.id)}
          onBack={() => setSelectedId(null)}
        />
      ) : visibleStats.length === 0 ? (
        <EmptyState icon={<ClipboardList size={32} />}
          title={employeeStats.length === 0 ? 'No active staff' : 'No staff match these filters'}
          description={employeeStats.length === 0 ? 'No active staff members to show attendance for' : 'Try another role or branch.'} />
      ) : (
        <PunchReport
          rows={visibleStats}
          from={from}
          to={to}
          weeklyOffSet={weeklyOffSet}
          holidayNames={holidayNames}
          leaves={approvedLeaves}
          clinicMap={clinicMap}
          onOpenEmployee={setSelectedId}
          onEditRecord={setEditingRecord}
          onViewHistory={setHistoryRecord}
        />
      )}

      {editingRecord && <EditAttendanceModal record={editingRecord} onClose={() => setEditingRecord(null)} />}
      {historyRecord && <EditHistoryModal record={historyRecord} onClose={() => setHistoryRecord(null)} />}
    </div>
  )
}
