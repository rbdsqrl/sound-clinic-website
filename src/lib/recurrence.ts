import { format, parseISO } from 'date-fns'
import type { DayOfWeek, TaskRecurrence } from '../types'

export const WEEKDAYS: { value: DayOfWeek; short: string; long: string }[] = [
  { value: 'MONDAY',    short: 'Mon', long: 'Monday' },
  { value: 'TUESDAY',   short: 'Tue', long: 'Tuesday' },
  { value: 'WEDNESDAY', short: 'Wed', long: 'Wednesday' },
  { value: 'THURSDAY',  short: 'Thu', long: 'Thursday' },
  { value: 'FRIDAY',    short: 'Fri', long: 'Friday' },
  { value: 'SATURDAY',  short: 'Sat', long: 'Saturday' },
  { value: 'SUNDAY',    short: 'Sun', long: 'Sunday' },
]

/** Which of a weekday in the month: 1st … 4th, or -1 for the last. */
export const WEEK_POSITIONS: { value: number; label: string }[] = [
  { value: 1, label: '1st' }, { value: 2, label: '2nd' }, { value: 3, label: '3rd' }, { value: 4, label: '4th' }, { value: -1, label: 'Last' },
]

const ordinal = (n: number) => {
  const v = n % 100
  if (v >= 11 && v <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}
const positionLabel = (p: number) => (p === -1 ? 'last' : ordinal(p))
const joinList = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`)

/** "Every day", "Every Mon, Wed & Fri", "Monthly on the 1st & 15th", "Monthly on the 1st & 3rd Wednesday" — plus "until 31 Dec 2026". */
export function describeRecurrence(r: TaskRecurrence): string {
  const dayName = (d: DayOfWeek) => WEEKDAYS.find(w => w.value === d)?.long ?? d
  const dayShort = (d: DayOfWeek) => WEEKDAYS.find(w => w.value === d)?.short ?? d
  let base: string
  switch (r.frequency) {
    case 'DAILY': base = 'Every day'; break
    case 'WEEKLY': base = `Every ${joinList(r.weekdays.map(dayShort))}`; break
    case 'MONTHLY_DATE': base = `Monthly on the ${joinList(r.monthDays.map(ordinal))}`; break
    case 'MONTHLY_WEEKDAY': base = `Monthly on the ${joinList(r.weekPositions.map(positionLabel))} ${joinList(r.weekdays.map(dayName))}`; break
    default: base = 'Repeats'
  }
  return r.endDate ? `${base} · until ${format(parseISO(r.endDate), 'd MMM yyyy')}` : base
}
