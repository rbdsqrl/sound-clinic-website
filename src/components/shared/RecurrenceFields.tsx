import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { colors, accentAlpha } from '../../theme'
import { WEEKDAYS, WEEK_POSITIONS } from '../../lib/recurrence'
import type { DayOfWeek, RecurrenceFrequency, RecurrenceRequest } from '../../types'

export type RepeatChoice = 'NONE' | RecurrenceFrequency

export interface RecurrenceDraft {
  repeat: RepeatChoice
  weekdays: DayOfWeek[]
  weekPositions: number[]
  endDate: string
}

export const EMPTY_RECURRENCE: RecurrenceDraft = { repeat: 'NONE', weekdays: [], weekPositions: [], endDate: '' }

/** Why the draft can't be saved yet, or null when it's fine (or the task doesn't repeat). */
export function recurrenceProblem(d: RecurrenceDraft, firstDue: string): string | null {
  if (d.repeat === 'NONE') return null
  if (!firstDue) return 'Pick a due date — it is the first occurrence'
  if ((d.repeat === 'WEEKLY' || d.repeat === 'MONTHLY_WEEKDAY') && d.weekdays.length === 0) return 'Choose at least one day of the week'
  if (d.repeat === 'MONTHLY_WEEKDAY' && d.weekPositions.length === 0) return 'Choose which of those days in the month (1st, 2nd, 3rd, 4th or last)'
  if (d.endDate && d.endDate < firstDue) return 'The end date can’t be before the first due date'
  return null
}

/** The API shape for a draft; undefined when the task doesn't repeat. Monthly-on-a-date uses the first due date's day. */
export function toRecurrenceRequest(d: RecurrenceDraft): RecurrenceRequest | undefined {
  if (d.repeat === 'NONE') return undefined
  return {
    frequency: d.repeat,
    weekdays: d.repeat === 'WEEKLY' || d.repeat === 'MONTHLY_WEEKDAY' ? d.weekdays : undefined,
    weekPositions: d.repeat === 'MONTHLY_WEEKDAY' ? d.weekPositions : undefined,
    endDate: d.endDate || undefined,
  }
}

function Chips<T extends string | number>({ options, selected, onToggle, label }: {
  options: { value: T; label: string }[]
  selected: T[]
  onToggle: (v: T) => void
  label: string
}) {
  return (
    <div>
      <span className="form-label">{label}</span>
      <div className="flex flex-wrap gap-1.5 mt-1">
        {options.map(o => {
          const on = selected.includes(o.value)
          return (
            <button key={String(o.value)} type="button" aria-pressed={on} onClick={() => onToggle(o.value)}
              className="text-xs rounded-full px-3 py-1.5 font-medium transition-colors"
              style={{
                background: on ? colors.accent : accentAlpha(0.06),
                color: on ? '#fff' : colors.text.primary,
              }}>
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])

/**
 * "Repeats" section of the New Task form: every day, chosen days of the week, the same date each month, or chosen
 * weekdays of the month (like the 1st and 3rd Wednesday). The task's due date is the first occurrence.
 */
export function RecurrenceFields({ value, onChange, firstDue }: {
  value: RecurrenceDraft
  onChange: (v: RecurrenceDraft) => void
  firstDue: string
}) {
  const set = (patch: Partial<RecurrenceDraft>) => onChange({ ...value, ...patch })
  const dayOfMonth = firstDue ? Number(firstDue.slice(8, 10)) : null

  return (
    <div className="flex flex-col gap-3">
      <Select label="Repeats" value={value.repeat} onChange={e => set({ repeat: e.target.value as RepeatChoice })}
        options={[
          { value: 'NONE', label: 'Does not repeat' },
          { value: 'DAILY', label: 'Every day' },
          { value: 'WEEKLY', label: 'Weekly, on chosen days' },
          { value: 'MONTHLY_DATE', label: 'Monthly, on the same date' },
          { value: 'MONTHLY_WEEKDAY', label: 'Monthly, on chosen days (e.g. 1st & 3rd Wednesday)' },
        ]} />

      {(value.repeat === 'WEEKLY' || value.repeat === 'MONTHLY_WEEKDAY') && (
        <Chips label={value.repeat === 'WEEKLY' ? 'On these days' : 'Which day'} options={WEEKDAYS.map(w => ({ value: w.value, label: w.short }))}
          selected={value.weekdays} onToggle={d => set({ weekdays: toggle(value.weekdays, d) })} />
      )}
      {value.repeat === 'MONTHLY_WEEKDAY' && (
        <Chips label="Which ones in the month" options={WEEK_POSITIONS} selected={value.weekPositions}
          onToggle={p => set({ weekPositions: toggle(value.weekPositions, p) })} />
      )}
      {value.repeat === 'MONTHLY_DATE' && (
        <p className="text-xs" style={{ color: colors.text.dim }}>
          {dayOfMonth ? `On day ${dayOfMonth} of every month (the last day in shorter months).` : 'Pick a due date — its day of the month is used.'}
        </p>
      )}

      {value.repeat !== 'NONE' && (
        <>
          <Input label="Repeat until (optional)" type="date" value={value.endDate} min={firstDue || undefined}
            onChange={e => set({ endDate: e.target.value })} />
          <p className="text-xs" style={{ color: colors.text.dim }}>
            The due date above is the first occurrence. Each later one is created as a new task on its day, with the same people assigned.
          </p>
        </>
      )}
    </div>
  )
}
