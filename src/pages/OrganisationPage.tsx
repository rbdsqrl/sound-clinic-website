import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import {
  Building2, CalendarOff, ChevronDown, ChevronLeft, ChevronRight, Clock, FileUp, MapPin, Pencil, Plus, Trash2, X,
  ToggleLeft, ToggleRight, IndianRupee, HeartPulse, Receipt, Sparkles,
  Target, Languages as LanguagesIcon, Box, ClipboardCheck,
} from 'lucide-react'
import ProgramFeedbackTemplateModal, { FeedbackDraftModal } from './programs/ProgramFeedbackTemplateModal'
import { feedbackQuestionsValid, toQuestionInputs, type EditableQuestion } from './programs/FeedbackTemplateEditor'
import { format, parseISO } from 'date-fns'
import { organisationApi } from '../api/organisation'
import { publicHolidaysApi } from '../api/publicHolidays'
import { calendarBlocksApi } from '../api/calendarBlocks'
import { programsApi } from '../api/programs'
import { conditionsApi } from '../api/conditions'
import { taxesApi } from '../api/taxes'
import { clinicsApi } from '../api/clinics'
import { usersApi } from '../api/users'
import { reviewMeetingsApi } from '../api/reviewMeetings'
import { skillsApi, languagesApi, propsApi } from '../api/activityLookups'
import IEPLibraryTab from './patients/IEPLibraryTab'
import { DefaultClinicCard } from '../components/shared/DefaultClinicCard'
import { EvidenceSettingsCard } from '../components/shared/EvidenceSettingsCard'
import { CustomRolesCard } from '../components/shared/CustomRolesCard'
import { useUrlTab } from '../hooks/useUrlTab'
import { LeavePolicyCard } from '../components/shared/LeavePolicyCard'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { LocationPickerModal } from '../components/ui/LocationPickerModal'
import { Select } from '../components/ui/Select'
import { EmptyState } from '../components/ui/EmptyState'
import { PageLoader } from '../components/ui/Spinner'
import { useToast } from '../hooks/useToast'
import { getApiError } from '../lib/apiError'
import { formatDateStr, formatTimeStr } from '../lib/format'
import { useAuth } from '../contexts/AuthContext'
import { TIMEZONES } from '../lib/timezones'
import { colors, border, surface, styles, accentAlpha, dangerAlpha, successAlpha } from '../theme'
import type {
  UpdateOrganisationRequest, CreatePublicHolidayRequest, CreateClinicRequest,
  ProgramResponse, TaxResponse, UpdateProgramRequest, AiProvider, DayOfWeek,
  CreateOrgCalendarBlockRequest, OrgCalendarBlockResponse, ProgramFeedbackQuestionInput,
} from '../types'

type Tab = 'information' | 'clinics' | 'manage' | 'settings' | 'activity-library' | 'iep-library'

const WEEK_DAYS: { value: DayOfWeek; label: string }[] = [
  { value: 'MONDAY', label: 'Mon' },
  { value: 'TUESDAY', label: 'Tue' },
  { value: 'WEDNESDAY', label: 'Wed' },
  { value: 'THURSDAY', label: 'Thu' },
  { value: 'FRIDAY', label: 'Fri' },
  { value: 'SATURDAY', label: 'Sat' },
  { value: 'SUNDAY', label: 'Sun' },
]

const TIMEZONE_GROUPS = Array.from(
  TIMEZONES.reduce((map, tz) => {
    if (!map.has(tz.region)) map.set(tz.region, [])
    map.get(tz.region)!.push({ value: tz.value, label: tz.label })
    return map
  }, new Map<string, { value: string; label: string }[]>()),
  ([group, options]) => ({ group, options })
)

// ── CSV parser ─────────────────────────────────────────────────────────────────
function parseCsv(text: string): { holidayDate: string; name: string }[] {
  const rows = text.trim().split(/\r?\n/).filter(Boolean)
  const results: { holidayDate: string; name: string }[] = []
  for (const row of rows) {
    const parts = row.split(/,|;/).map(p => p.trim().replace(/^"|"$/g, ''))
    const [col0, ...rest] = parts
    const name = rest.join(',').trim()
    if (/^date$/i.test(col0)) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(col0)) continue
    if (!name) continue
    results.push({ holidayDate: col0, name })
  }
  return results
}

type CsvRow = { holidayDate: string; name: string }

// ── Reusable item row (name + delete button) ──────────────────────────────────
function ItemRow({ name, onDelete, canDelete = true }: { name: string; onDelete?: () => void; canDelete?: boolean }) {
  return (
    <div
      className="flex items-center justify-between py-3 px-1 border-b last:border-b-0"
      style={{ borderColor: border.divider }}
    >
      <span className="text-sm" style={{ color: colors.text.primary }}>{name}</span>
      {canDelete && onDelete && (
        <button
          onClick={onDelete}
          className="p-1.5 rounded-lg transition-colors hover:opacity-75"
          style={{ color: colors.text.dim }}
        >
          <Trash2 size={14} />
        </button>
      )}
    </div>
  )
}

// ── Paginated item list (5 per page, with prev/next arrows) ────────────────────
// Shared by every plain name+delete lookup list on this page (Conditions, Taxes, and the
// Activity Library's Skills/Languages/Props) — any of them can grow long enough that
// showing every row at once pushes the "add" input far down the card.
function PaginatedItemList<T extends { id: string }>({
  items, name, onDelete, canDelete = true, emptyMessage, pageSize = 5,
}: {
  items: T[]
  /** Row label — usually `item.name`, or a derived string for something like "GST — 18%". */
  name: (item: T) => string
  onDelete?: (item: T) => void
  /** Per-item override (e.g. seeded conditions without an orgId can't be deleted). */
  canDelete?: boolean | ((item: T) => boolean)
  emptyMessage: string
  pageSize?: number
}) {
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  // Clamp back onto a valid page after a delete empties out the last one.
  useEffect(() => { if (page > pageCount - 1) setPage(pageCount - 1) }, [page, pageCount])

  if (items.length === 0) {
    return <p className="text-sm py-2" style={{ color: colors.text.dim }}>{emptyMessage}</p>
  }

  const start = page * pageSize
  const visible = items.slice(start, start + pageSize)
  // A short last page (e.g. "6-7 of 7") would otherwise render fewer rows and shrink the
  // card — pad it back out to a full page of blank rows so height stays constant while paging.
  const fillerCount = pageCount > 1 ? pageSize - visible.length : 0

  return (
    <div>
      {visible.map(item => (
        <ItemRow
          key={item.id}
          name={name(item)}
          onDelete={onDelete ? () => onDelete(item) : undefined}
          canDelete={typeof canDelete === 'function' ? canDelete(item) : canDelete}
        />
      ))}
      {Array.from({ length: fillerCount }).map((_, i) => (
        <div key={`filler-${i}`} className="py-3 px-1 border-b last:border-b-0"
          style={{ borderColor: border.divider }} aria-hidden="true">
          &nbsp;
        </div>
      ))}
      <PagerBar page={page} pageCount={pageCount} start={start}
        end={Math.min(items.length, start + pageSize)} total={items.length} onPage={setPage} />
    </div>
  )
}

// Prev/next pager shared by the paginated lists on this page.
function PagerBar({ page, pageCount, start, end, total, onPage }: {
  page: number; pageCount: number; start: number; end: number; total: number
  onPage: (p: number) => void
}) {
  if (pageCount <= 1) return null
  return (
    <div className="flex items-center justify-between pt-3">
      <button
        onClick={() => onPage(Math.max(0, page - 1))}
        disabled={page === 0}
        className="p-1.5 rounded-lg transition-colors hover:opacity-75 disabled:opacity-30"
        style={{ color: colors.text.dim }}
      >
        <ChevronLeft size={16} />
      </button>
      <span className="text-xs" style={{ color: colors.text.dim }}>
        {start + 1}–{end} of {total}
      </span>
      <button
        onClick={() => onPage(Math.min(pageCount - 1, page + 1))}
        disabled={page === pageCount - 1}
        className="p-1.5 rounded-lg transition-colors hover:opacity-75 disabled:opacity-30"
        style={{ color: colors.text.dim }}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}

// Renders rows via `renderItem`, 5 per page, with the same pager as PaginatedItemList —
// for lists whose rows are richer than a name + delete (e.g. Programs).
function PaginatedRows<T extends { id: string }>({ items, renderItem, pageSize = 5 }: {
  items: T[]
  renderItem: (item: T) => React.ReactNode
  pageSize?: number
}) {
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  useEffect(() => { if (page > pageCount - 1) setPage(pageCount - 1) }, [page, pageCount])
  const start = page * pageSize
  return (
    <div>
      {items.slice(start, start + pageSize).map(renderItem)}
      <PagerBar page={page} pageCount={pageCount} start={start}
        end={Math.min(items.length, start + pageSize)} total={items.length} onPage={setPage} />
    </div>
  )
}

// ── Add row inline input ───────────────────────────────────────────────────────
function AddRow({
  placeholder, onAdd, loading, extraInput,
}: {
  placeholder: string
  onAdd: (value: string, extra?: string) => void
  loading: boolean
  extraInput?: { placeholder: string; label: string }
}) {
  const [val, setVal] = useState('')
  const [extra, setExtra] = useState('')

  const submit = () => {
    if (!val.trim()) return
    onAdd(val.trim(), extra.trim() || undefined)
    setVal('')
    setExtra('')
  }

  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2 mt-3">
      <div className="flex-1">
        <input
          className="form-input w-full text-sm"
          placeholder={placeholder}
          value={val}
          onChange={e => setVal(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && submit()}
        />
      </div>
      {extraInput && (
        <div className="w-full sm:w-28">
          <input
            className="form-input w-full text-sm"
            placeholder={extraInput.placeholder}
            value={extra}
            onChange={e => setExtra(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && submit()}
          />
        </div>
      )}
      <Button size="sm" onClick={submit} loading={loading} disabled={!val.trim()}>
        <Plus size={13} /> Add
      </Button>
    </div>
  )
}

// ── Session feedback form control (shared by Add program and Edit program) ───────
// Summary line + Add/Edit/Remove buttons; opens the same checklist builder (CSV upload, copy
// from another program) as a draft — nothing is sent until the parent saves.
function FeedbackFormControl({ programName, questions, onChange }: {
  programName: string
  questions: EditableQuestion[]
  onChange: (qs: EditableQuestion[]) => void
}) {
  const [open, setOpen] = useState(false)
  const has = questions.length > 0
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg" style={{ background: surface.rowHover }}>
        <ClipboardCheck size={14} style={{ color: colors.accent }} />
        <span className="text-sm font-medium" style={{ color: colors.text.primary }}>Session feedback form</span>
        {has && (
          <span className="text-xs" style={{ color: colors.text.muted }}>
            {questions.length} header{questions.length !== 1 ? 's' : ''} ·{' '}
            {questions.reduce((n, q) => n + q.options.filter(o => o.trim()).length, 0)} options
          </span>
        )}
        <div className="flex items-center gap-2 ml-auto">
          {has && (
            <button type="button" className="text-xs font-medium" style={{ color: colors.text.dim }}
              onClick={() => onChange([])}>
              Remove
            </button>
          )}
          <button type="button" className="text-xs font-semibold px-2.5 py-1.5 rounded-lg"
            style={{ color: colors.accent, background: accentAlpha(0.08) }}
            onClick={() => setOpen(true)}>
            {has ? 'Edit feedback' : '+ Add feedback'}
          </button>
        </div>
      </div>
      {open && (
        <FeedbackDraftModal
          programName={programName}
          initial={questions}
          onClose={() => setOpen(false)}
          onDone={qs => { onChange(qs); setOpen(false) }}
        />
      )}
    </>
  )
}

// ── Program row ───────────────────────────────────────────────────────────────
function ProgramRow({
  program, canManage, taxes, onToggle, onDelete, onEdit,
}: {
  program: ProgramResponse
  canManage: boolean
  taxes: TaxResponse[]
  onToggle: () => void
  onDelete: () => void
  onEdit: (name: string, cost: number, description: string | undefined, taxId: string, priceIncludesTax: boolean) => void
}) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [editing, setEditing] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackDraft, setFeedbackDraft] = useState<EditableQuestion[]>([])
  const [name, setName]       = useState(program.name)
  const [cost, setCost]       = useState(String(program.perSessionCost))
  const [desc, setDesc]       = useState(program.description ?? '')
  const [taxId, setTaxId]     = useState(program.taxId ?? '')
  const [priceIncludesTax, setPriceIncludesTax] = useState(program.priceIncludesTax)

  // Same query key as the template modal, so the list badge and the modal share one cache entry.
  const { data: template } = useQuery({
    queryKey: ['program-feedback-template', program.id],
    queryFn: () => programsApi.getFeedbackTemplate(program.id),
  })
  const savedFeedback: EditableQuestion[] = (template ?? []).map(q => ({
    questionText: q.questionText, options: q.options.map(o => o.optionText),
  }))
  const hasFeedback = savedFeedback.length > 0

  const startEditing = () => { setFeedbackDraft(savedFeedback); setEditing(true) }

  const resetFields = () => {
    setName(program.name); setCost(String(program.perSessionCost)); setDesc(program.description ?? '')
    setTaxId(program.taxId ?? ''); setPriceIncludesTax(program.priceIncludesTax)
  }

  const save = () => {
    const c = parseFloat(cost)
    if (!name.trim() || isNaN(c)) return
    onEdit(name.trim(), c, desc.trim() || undefined, taxId, priceIncludesTax)
    if (JSON.stringify(feedbackDraft) !== JSON.stringify(savedFeedback)) {
      programsApi.updateFeedbackTemplate(program.id, { questions: toQuestionInputs(feedbackDraft) })
        .then(() => {
          qc.invalidateQueries({ queryKey: ['program-feedback-template', program.id] })
          qc.invalidateQueries({ queryKey: ['session-feedback'] })
        })
        .catch(err => toast(getApiError(err, 'Program saved, but the feedback form could not be saved — please try again'), 'error'))
    }
    setEditing(false)
  }

  const selectedTax = taxes.find(t => t.id === taxId)
  const costNum = parseFloat(cost)
  const hasPreview = !!selectedTax && !isNaN(costNum)
  const taxAmount = hasPreview
    ? priceIncludesTax
      ? costNum - costNum / (1 + selectedTax!.rate / 100)
      : costNum * (selectedTax!.rate / 100)
    : 0
  const totalCost = priceIncludesTax ? costNum : costNum + taxAmount

  if (editing) {
    return (
      <div className="py-3 px-1 border-b last:border-b-0 space-y-2" style={{ borderColor: border.divider }}>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            className="form-input flex-1 text-sm"
            placeholder="Program name"
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <input
            className="form-input w-full sm:w-28 text-sm"
            placeholder="₹ price"
            type="number"
            min="0"
            value={cost}
            onChange={e => setCost(e.target.value)}
          />
        </div>
        <input
          className="form-input w-full text-sm"
          placeholder="Description (optional)"
          value={desc}
          onChange={e => setDesc(e.target.value)}
        />

        {taxes.length > 0 && (
          <Select
            className="text-sm"
            placeholder="No tax"
            value={taxId}
            onChange={e => setTaxId(e.target.value)}
            options={taxes.map(t => ({ value: t.id, label: `${t.name} (${t.rate}%)` }))}
          />
        )}

        {selectedTax && (
          <>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                style={priceIncludesTax ? styles.filterTabActive : styles.filterTabInactive}
                onClick={() => setPriceIncludesTax(true)}
              >
                Price includes tax
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                style={!priceIncludesTax ? styles.filterTabActive : styles.filterTabInactive}
                onClick={() => setPriceIncludesTax(false)}
              >
                Tax will be added
              </button>
            </div>
            {hasPreview && (
              <p className="text-xs" style={{ color: colors.text.muted }}>
                {priceIncludesTax
                  ? `₹${costNum.toLocaleString('en-IN')} includes ${selectedTax.name} of ₹${taxAmount.toFixed(2)} (base ₹${(costNum - taxAmount).toFixed(2)})`
                  : `+ ${selectedTax.name} (₹${taxAmount.toFixed(2)}) = ₹${totalCost.toFixed(2)} total`}
              </p>
            )}
          </>
        )}

        <FeedbackFormControl programName={name.trim() || program.name} questions={feedbackDraft} onChange={setFeedbackDraft} />

        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={!name.trim() || !cost || !feedbackQuestionsValid(feedbackDraft)}>Save</Button>
          <Button size="sm" variant="secondary" onClick={() => { setEditing(false); resetFields() }}>Cancel</Button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="py-3 px-1 border-b last:border-b-0"
      style={{ borderColor: border.divider }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium" style={{ color: colors.text.primary }}>
              {program.name}
            </span>
            <span
              className="text-xs font-semibold px-1.5 py-0.5 rounded-full flex items-center gap-0.5"
              style={{ background: accentAlpha(0.08), color: colors.accent }}
            >
              <IndianRupee size={10} />
              {Number(program.perSessionCost).toLocaleString('en-IN')}
            </span>
            {program.taxName && (
              <span className="text-xs" style={{ color: colors.text.muted }}>
                {program.priceIncludesTax
                  ? `incl. ${program.taxName}`
                  : `+ ${program.taxName} = ₹${Number(program.totalCost).toLocaleString('en-IN')}`}
              </span>
            )}
          </div>
          {program.description && (
            <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>{program.description}</p>
          )}
        </div>
        {canManage && (
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              onClick={() => setFeedbackOpen(true)}
              className="p-1.5 rounded-lg hover:opacity-75"
              style={{ color: hasFeedback ? colors.status.success : colors.text.dim }}
              title={hasFeedback ? 'Edit session feedback form' : 'Add session feedback form'}
            >
              <ClipboardCheck size={13} />
            </button>
            <button
              onClick={startEditing}
              className="p-1.5 rounded-lg hover:opacity-75"
              style={{ color: colors.text.dim }}
              title="Edit"
            >
              <Pencil size={13} />
            </button>
            <button onClick={onToggle} title={program.isActive ? 'Disable' : 'Enable'}>
              {program.isActive
                ? <ToggleRight size={20} style={{ color: colors.accent }} />
                : <ToggleLeft size={20} style={{ color: colors.text.dim }} />}
            </button>
            <button
              onClick={onDelete}
              className="p-1.5 rounded-lg hover:opacity-75"
              style={{ color: colors.text.dim }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>
      {feedbackOpen && (
        <ProgramFeedbackTemplateModal
          programId={program.id}
          programName={program.name}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </div>
  )
}

// ── Add program inline ─────────────────────────────────────────────────────────
function AddProgramRow({ onAdd, loading, taxes }: {
  onAdd: (name: string, cost: string, desc: string, taxId: string, priceIncludesTax: boolean, feedbackQuestions: ProgramFeedbackQuestionInput[]) => void
  loading: boolean
  taxes: TaxResponse[]
}) {
  const [name, setName] = useState('')
  const [cost, setCost] = useState('')
  const [desc, setDesc] = useState('')
  const [taxId, setTaxId] = useState('')
  const [priceIncludesTax, setPriceIncludesTax] = useState(true)
  const [open, setOpen] = useState(false)
  const [feedbackQuestions, setFeedbackQuestions] = useState<EditableQuestion[]>([])

  const selectedTax = taxes.find(t => t.id === taxId)
  const costNum = parseFloat(cost)
  const hasPreview = !!selectedTax && !isNaN(costNum)
  const taxAmount = hasPreview
    ? priceIncludesTax
      ? costNum - costNum / (1 + selectedTax!.rate / 100)
      : costNum * (selectedTax!.rate / 100)
    : 0
  const totalCost = priceIncludesTax ? costNum : costNum + taxAmount

  const reset = () => {
    setName(''); setCost(''); setDesc(''); setTaxId(''); setPriceIncludesTax(true); setOpen(false)
    setFeedbackQuestions([])
  }

  const submit = () => {
    if (!name.trim() || !cost || !feedbackQuestionsValid(feedbackQuestions)) return
    onAdd(name.trim(), cost, desc.trim(), taxId, priceIncludesTax, toQuestionInputs(feedbackQuestions))
    reset()
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-3 flex items-center gap-1.5 text-sm font-medium"
        style={{ color: colors.accent }}
      >
        <Plus size={14} /> Add Program
      </button>
    )
  }

  return (
    <div
      className="mt-3 p-3 rounded-xl space-y-2"
      style={{ background: accentAlpha(0.04), border: `1px solid ${border.divider}` }}
    >
      <div className="flex flex-col sm:flex-row gap-2">
        <input className="form-input flex-1 text-sm" placeholder="Program name" value={name} onChange={e => setName(e.target.value)} />
        <input className="form-input w-full sm:w-28 text-sm" placeholder="₹ price" type="number" min="0" value={cost} onChange={e => setCost(e.target.value)} />
      </div>
      <input className="form-input w-full text-sm" placeholder="Description (optional)" value={desc} onChange={e => setDesc(e.target.value)} />

      {taxes.length > 0 && (
        <Select
          className="text-sm"
          placeholder="No tax"
          value={taxId}
          onChange={e => setTaxId(e.target.value)}
          options={taxes.map(t => ({ value: t.id, label: `${t.name} (${t.rate}%)` }))}
        />
      )}

      {selectedTax && (
        <>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
              style={priceIncludesTax ? styles.filterTabActive : styles.filterTabInactive}
              onClick={() => setPriceIncludesTax(true)}
            >
              Price includes tax
            </button>
            <button
              type="button"
              className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
              style={!priceIncludesTax ? styles.filterTabActive : styles.filterTabInactive}
              onClick={() => setPriceIncludesTax(false)}
            >
              Tax will be added
            </button>
          </div>
          {hasPreview && (
            <p className="text-xs" style={{ color: colors.text.muted }}>
              {priceIncludesTax
                ? `₹${costNum.toLocaleString('en-IN')} includes ${selectedTax.name} of ₹${taxAmount.toFixed(2)} (base ₹${(costNum - taxAmount).toFixed(2)})`
                : `+ ${selectedTax.name} (₹${taxAmount.toFixed(2)}) = ₹${totalCost.toFixed(2)} total`}
            </p>
          )}
        </>
      )}

      {/* Optional session feedback form — saved once the program exists. */}
      <FeedbackFormControl programName={name.trim() || 'New program'} questions={feedbackQuestions} onChange={setFeedbackQuestions} />

      <div className="flex gap-2">
        <Button size="sm" onClick={submit} loading={loading}
          disabled={!name.trim() || !cost || !feedbackQuestionsValid(feedbackQuestions)}>
          <Plus size={13} /> Add
        </Button>
        <Button size="sm" variant="secondary" onClick={reset}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

// ── Manage section card ────────────────────────────────────────────────────────
function SectionCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl p-4 md:p-5" style={{ background: surface.card, border: border.card }}>
      <div className="flex items-center gap-2 mb-4">
        <span style={{ color: colors.accent }}>{icon}</span>
        <h2 className="text-base font-semibold" style={{ color: colors.text.heading }}>{title}</h2>
      </div>
      {children}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function OrganisationPage() {
  const [tab, setTab]               = useUrlTab<Tab>(['information', 'clinics', 'manage', 'settings', 'activity-library', 'iep-library'], 'information')
  const [editing, setEditing]       = useState(false)
  const [addingHoliday, setAddingHoliday] = useState(false)
  const [holidaysOpen, setHolidaysOpen] = useState(false)
  const [holidayDate, setHolidayDate] = useState('')
  const [holidayName, setHolidayName] = useState('')
  const [addingBlock, setAddingBlock]   = useState(false)
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null)
  const [blocksOpen, setBlocksOpen]     = useState(false)
  const [blockTitle, setBlockTitle]     = useState('')
  const [blockStartTime, setBlockStartTime] = useState('13:00')
  const [blockEndTime, setBlockEndTime]     = useState('14:00')
  const [blockDays, setBlockDays]       = useState<DayOfWeek[]>(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'])
  const [blockStartDate, setBlockStartDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [blockEndDate, setBlockEndDate]     = useState('')
  const [csvRows, setCsvRows]         = useState<CsvRow[] | null>(null)
  const [csvUploading, setCsvUploading] = useState(false)
  const [showMapPicker, setShowMapPicker] = useState(false)
  const [showClinicModal, setShowClinicModal] = useState(false)
  const [clinicError, setClinicError] = useState<string | null>(null)
  useEffect(() => { if (showClinicModal) setClinicError(null) }, [showClinicModal])
  const [aiEditing, setAiEditing]   = useState(false)
  const [aiProvider, setAiProvider] = useState<AiProvider | ''>('')
  const [aiApiKey, setAiApiKey]     = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { toast } = useToast()
  const qc = useQueryClient()
  const { user } = useAuth()
  // GPS settings (location and geo-fence radius) belong to the Business Owner alone.
  const isOwner = !!user && (user.role === 'BUSINESS_OWNER' || user.additionalRoles.includes('BUSINESS_OWNER'))
  const canManage = user?.role === 'BUSINESS_OWNER' || user?.role === 'CLINIC_HEAD' || user?.role === 'OFFICE_ADMIN'

  // ── Queries ──────────────────────────────────────────────────────────────────
  const { data: org, isLoading } = useQuery({ queryKey: ['organisation'], queryFn: organisationApi.get })

  const { data: holidays = [] } = useQuery({
    queryKey: ['public-holidays'],
    queryFn: publicHolidaysApi.list,
    enabled: tab === 'settings',
  })

  const { data: calendarBlocks = [] } = useQuery({
    queryKey: ['calendar-blocks'],
    queryFn: calendarBlocksApi.list,
    enabled: tab === 'settings',
  })

  const { data: programs = [] } = useQuery({
    queryKey: ['programs'],
    queryFn: () => programsApi.list(),
    enabled: tab === 'manage',
  })

  const { data: conditions = [] } = useQuery({
    queryKey: ['conditions'],
    queryFn: conditionsApi.list,
    enabled: tab === 'manage',
  })

  const { data: taxes = [] } = useQuery({
    queryKey: ['taxes'],
    queryFn: taxesApi.list,
    enabled: tab === 'manage',
  })

  const { data: skills = [] } = useQuery({
    queryKey: ['skills'],
    queryFn: skillsApi.list,
    enabled: tab === 'activity-library',
  })

  const { data: languages = [] } = useQuery({
    queryKey: ['languages'],
    queryFn: languagesApi.list,
    enabled: tab === 'activity-library',
  })

  const { data: propsList = [] } = useQuery({
    queryKey: ['activity-props'],
    queryFn: propsApi.list,
    enabled: tab === 'activity-library',
  })

  const { data: clinics = [] } = useQuery({
    queryKey: ['clinics'],
    queryFn: clinicsApi.list,
    enabled: tab === 'clinics',
  })

  // ── Org form ─────────────────────────────────────────────────────────────────
  const { register, handleSubmit, reset, setValue, watch, formState: { errors, isSubmitting } } = useForm<UpdateOrganisationRequest>()
  const watchedLat = watch('latitude')
  const watchedLng = watch('longitude')

  // ── Clinic form ───────────────────────────────────────────────────────────────
  const {
    register: registerClinic,
    handleSubmit: handleClinicSubmit,
    reset: resetClinic,
    formState: { errors: clinicErrors, isSubmitting: isClinicSubmitting },
  } = useForm<CreateClinicRequest>({
    defaultValues: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
  })

  const orgMut = useMutation({
    mutationFn: organisationApi.update,
    onSuccess: (updated) => {
      qc.setQueryData(['organisation'], updated)
      toast('Organisation updated', 'success')
      setEditing(false)
    },
    onError: (err) => toast(getApiError(err, 'Failed to update organisation'), 'error'),
  })

  const startEdit = () => {
    if (org) reset({
      name: org.name,
      contactEmail: org.contactEmail ?? '',
      contactPhone: org.contactPhone ?? '',
      address: org.address ?? '',
      logoUrl: org.logoUrl ?? '',
      timezone: org.timezone,
      latitude: org.latitude ?? undefined,
      longitude: org.longitude ?? undefined,
      geoFenceRadiusMeters: org.geoFenceRadiusMeters ?? 200,
    })
    setEditing(true)
  }

  const aiMut = useMutation({
    mutationFn: organisationApi.update,
    onSuccess: (updated) => {
      qc.setQueryData(['organisation'], updated)
      toast('AI assistant settings saved', 'success')
      setAiEditing(false)
      setAiApiKey('')
    },
    onError: (err) => toast(getApiError(err, 'Failed to save AI assistant settings'), 'error'),
  })

  const startAiEdit = () => {
    setAiProvider(org?.aiProvider ?? '')
    setAiApiKey('')
    setAiEditing(true)
  }

  const saveAi = () => {
    if (!aiProvider) { toast('Choose a provider first', 'error'); return }
    aiMut.mutate({ aiProvider, ...(aiApiKey ? { aiApiKey } : {}) })
  }

  const clearAi = () => {
    if (!window.confirm('Turn off the AI assistant for this organisation? Magic Fill will no longer be available in Activities.')) return
    aiMut.mutate({ aiApiKey: '' })
  }

  // ── Weekly off days ──────────────────────────────────────────────────────────
  const weeklyOffMut = useMutation({
    mutationFn: organisationApi.update,
    onSuccess: (updated) => {
      qc.setQueryData(['organisation'], updated)
      toast('Weekly off days updated', 'success')
    },
    onError: (err) => toast(getApiError(err, 'Failed to update weekly off days'), 'error'),
  })

  const toggleWeeklyOffDay = (day: DayOfWeek) => {
    if (!org) return
    const current = org.weeklyOffDays ?? []
    const next = current.includes(day) ? current.filter(d => d !== day) : [...current, day]
    weeklyOffMut.mutate({ weeklyOffDays: next })
  }

  // ── Review Session slot grid ──────────────────────────────────────────────────
  const [newSlotTime, setNewSlotTime] = useState('')
  const reviewSlotsMut = useMutation({
    mutationFn: organisationApi.update,
    onSuccess: (updated) => {
      qc.setQueryData(['organisation'], updated)
      toast('Review Session slots updated', 'success')
      setNewSlotTime('')
    },
    onError: (err) => toast(getApiError(err, 'Failed to update Review Session slots'), 'error'),
  })

  const addReviewSlot = () => {
    if (!org || !newSlotTime) return
    const current = org.reviewSlotTimes ?? []
    if (current.some(t => t.slice(0, 5) === newSlotTime)) { setNewSlotTime(''); return }
    reviewSlotsMut.mutate({ reviewSlotTimes: [...current, newSlotTime] })
  }

  const removeReviewSlot = (time: string) => {
    if (!org) return
    const next = (org.reviewSlotTimes ?? []).filter(t => t !== time)
    if (next.length === 0) { toast('At least one Review Session slot is required', 'error'); return }
    reviewSlotsMut.mutate({ reviewSlotTimes: next })
  }

  // ── Review Session slot grid — per Clinic Head override ──────────────────────
  const [selectedClinicHeadId, setSelectedClinicHeadId] = useState('')
  const [newHeadSlotTime, setNewHeadSlotTime] = useState('')

  const { data: clinicHeads = [] } = useQuery({
    queryKey: ['assignable', 'clinic-head'],
    queryFn: () => usersApi.listAssignable(false, 'CLINIC_HEAD'),
    enabled: tab === 'settings',
  })

  const { data: clinicHeadSlots } = useQuery({
    queryKey: ['review-meetings', 'clinic-head-slot-times', selectedClinicHeadId],
    queryFn: () => reviewMeetingsApi.getClinicHeadSlotTimes(selectedClinicHeadId),
    enabled: !!selectedClinicHeadId,
  })

  const clinicHeadSlotsMut = useMutation({
    mutationFn: (times: string[]) => reviewMeetingsApi.updateClinicHeadSlotTimes(selectedClinicHeadId, times),
    onSuccess: (updated) => {
      qc.setQueryData(['review-meetings', 'clinic-head-slot-times', selectedClinicHeadId], updated)
      toast('Clinic Head slots updated', 'success')
      setNewHeadSlotTime('')
    },
    onError: (err) => toast(getApiError(err, 'Failed to update Clinic Head slots'), 'error'),
  })

  const addClinicHeadSlot = () => {
    if (!clinicHeadSlots || !newHeadSlotTime) return
    // clinicHeadSlots.times is always the effective list, org default or personal — adding
    // while still on the default forks a personal copy of it plus the new time, rather than
    // discarding everything else they were seeing.
    const base = clinicHeadSlots.times
    if (base.some(t => t.slice(0, 5) === newHeadSlotTime)) { setNewHeadSlotTime(''); return }
    clinicHeadSlotsMut.mutate([...base, newHeadSlotTime])
  }

  const resetClinicHeadToOrgDefault = () => {
    clinicHeadSlotsMut.mutate([])
  }

  const removeClinicHeadSlot = (time: string) => {
    if (!clinicHeadSlots) return
    clinicHeadSlotsMut.mutate(clinicHeadSlots.times.filter(t => t !== time))
  }

  // ── Holiday mutations ────────────────────────────────────────────────────────
  const createHolidayMut = useMutation({
    mutationFn: (data: CreatePublicHolidayRequest) => publicHolidaysApi.create(data),
    onSuccess: (h) => {
      qc.invalidateQueries({ queryKey: ['public-holidays'] })
      const msg = h.sessionsAffected > 0
        ? `Holiday added — ${h.sessionsAffected} session${h.sessionsAffected !== 1 ? 's' : ''} flagged`
        : 'Holiday added'
      toast(msg, 'success')
      setAddingHoliday(false); setHolidayDate(''); setHolidayName('')
    },
    onError: (err) => toast(getApiError(err, 'Failed to add holiday'), 'error'),
  })

  const deleteHolidayMut = useMutation({
    mutationFn: publicHolidaysApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['public-holidays'] }); toast('Holiday removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove holiday'), 'error'),
  })

  // ── Calendar block mutations ─────────────────────────────────────────────────
  const resetBlockForm = () => {
    setAddingBlock(false); setEditingBlockId(null)
    setBlockTitle(''); setBlockEndDate('')
  }

  const createBlockMut = useMutation({
    mutationFn: (data: CreateOrgCalendarBlockRequest) => calendarBlocksApi.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar-blocks'] })
      toast('Calendar block added', 'success')
      resetBlockForm()
    },
    onError: (err) => toast(getApiError(err, 'Failed to add calendar block'), 'error'),
  })

  const updateBlockMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: CreateOrgCalendarBlockRequest }) => calendarBlocksApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar-blocks'] })
      toast('Calendar block updated', 'success')
      resetBlockForm()
    },
    onError: (err) => toast(getApiError(err, 'Failed to update calendar block'), 'error'),
  })

  const deleteBlockMut = useMutation({
    mutationFn: calendarBlocksApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['calendar-blocks'] }); toast('Calendar block removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove calendar block'), 'error'),
  })

  const toggleBlockDay = (day: DayOfWeek) => {
    setBlockDays(current => current.includes(day) ? current.filter(d => d !== day) : [...current, day])
  }

  const startEditBlock = (b: OrgCalendarBlockResponse) => {
    setEditingBlockId(b.id)
    setBlockTitle(b.title)
    setBlockStartTime(b.startTime.slice(0, 5))
    setBlockEndTime(b.endTime.slice(0, 5))
    setBlockDays(b.daysOfWeek)
    setBlockStartDate(b.startDate)
    setBlockEndDate(b.endDate ?? '')
    setAddingBlock(true)
    setBlocksOpen(true)
  }

  function blockDaysLabel(days: DayOfWeek[]): string {
    if (days.length === 7) return 'Every day'
    const weekdays: DayOfWeek[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY']
    if (days.length === 5 && weekdays.every(d => days.includes(d))) return 'Weekdays'
    return WEEK_DAYS.filter(d => days.includes(d.value)).map(d => d.label).join(', ')
  }

  function formatTimeRange(start: string, end: string): string {
    return `${formatTimeStr(start.slice(0, 5))} – ${formatTimeStr(end.slice(0, 5))}`
  }

  // ── Programs mutations ───────────────────────────────────────────────────────
  const createProgramMut = useMutation({
    mutationFn: async ({ feedbackQuestions, ...p }: { name: string; description?: string; perSessionCost: number; taxId?: string; priceIncludesTax?: boolean; feedbackQuestions: ProgramFeedbackQuestionInput[] }) => {
      const created = await programsApi.create(p)
      // The checklist is saved against the new program's id, so it can only follow the create.
      // If it fails the program still exists — report that rather than losing the program.
      if (feedbackQuestions.length > 0) {
        try {
          await programsApi.updateFeedbackTemplate(created.id, { questions: feedbackQuestions })
        } catch {
          return { created, feedbackFailed: true }
        }
      }
      return { created, feedbackFailed: false }
    },
    onSuccess: ({ feedbackFailed }) => {
      qc.invalidateQueries({ queryKey: ['programs'] })
      if (feedbackFailed) toast('Program added, but the feedback form could not be saved — add it from the clipboard icon', 'error')
      else toast('Program added', 'success')
    },
    onError: (err) => toast(getApiError(err, 'Failed to add program'), 'error'),
  })

  const toggleProgramMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => programsApi.update(id, { isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['programs'] }),
    onError: (err) => toast(getApiError(err, 'Failed to update program'), 'error'),
  })

  const updateProgramMut = useMutation({
    mutationFn: ({ id, ...data }: { id: string } & UpdateProgramRequest) =>
      programsApi.update(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['programs'] }); toast('Program updated', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to update program'), 'error'),
  })

  const deleteProgramMut = useMutation({
    mutationFn: programsApi.deactivate,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['programs'] }); toast('Program removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove program'), 'error'),
  })

  // ── Conditions mutations ─────────────────────────────────────────────────────
  const createConditionMut = useMutation({
    mutationFn: conditionsApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['conditions'] }); toast('Condition added', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to add condition'), 'error'),
  })

  const deleteConditionMut = useMutation({
    mutationFn: conditionsApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['conditions'] }); toast('Condition removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove condition'), 'error'),
  })

  // ── Activity library mutations (Skills / Languages / Props) ──────────────────
  const createSkillMut = useMutation({
    mutationFn: skillsApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['skills'] }); toast('Skill added', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to add skill'), 'error'),
  })
  const deleteSkillMut = useMutation({
    mutationFn: skillsApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['skills'] }); toast('Skill removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove skill'), 'error'),
  })

  const createLanguageMut = useMutation({
    mutationFn: languagesApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['languages'] }); toast('Language added', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to add language'), 'error'),
  })
  const deleteLanguageMut = useMutation({
    mutationFn: languagesApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['languages'] }); toast('Language removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove language'), 'error'),
  })

  const createPropMut = useMutation({
    mutationFn: propsApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['activity-props'] }); toast('Prop added', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to add prop'), 'error'),
  })
  const deletePropMut = useMutation({
    mutationFn: propsApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['activity-props'] }); toast('Prop removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove prop'), 'error'),
  })

  // ── Taxes mutations ──────────────────────────────────────────────────────────
  const createTaxMut = useMutation({
    mutationFn: ({ name, rate }: { name: string; rate: number }) => taxesApi.create(name, rate),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['taxes'] }); toast('Tax rate added', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to add tax'), 'error'),
  })

  const deleteTaxMut = useMutation({
    mutationFn: taxesApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['taxes'] }); toast('Tax rate removed', 'success') },
    onError: (err) => toast(getApiError(err, 'Failed to remove tax'), 'error'),
  })

  // ── Clinic mutations ──────────────────────────────────────────────────────────
  const createClinicMut = useMutation({
    mutationFn: clinicsApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clinics'] })
      toast('Clinic created', 'success')
      setShowClinicModal(false)
      resetClinic()
    },
    onError: (err) => setClinicError(getApiError(err, 'Failed to create clinic')),
  })

  // ── CSV handlers ─────────────────────────────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const parsed = parseCsv(ev.target?.result as string)
      if (parsed.length === 0) { toast('No valid rows found. Expected: date (YYYY-MM-DD), name', 'error'); return }
      setCsvRows(parsed)
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleCsvImport = async () => {
    if (!csvRows) return
    setCsvUploading(true)
    let added = 0, skipped = 0, totalAffected = 0
    for (const row of csvRows) {
      try { const r = await publicHolidaysApi.create({ holidayDate: row.holidayDate, name: row.name }); added++; totalAffected += r.sessionsAffected }
      catch { skipped++ }
    }
    qc.invalidateQueries({ queryKey: ['public-holidays'] })
    const parts = [`${added} holiday${added !== 1 ? 's' : ''} added`]
    if (totalAffected > 0) parts.push(`${totalAffected} session${totalAffected !== 1 ? 's' : ''} flagged`)
    if (skipped > 0) parts.push(`${skipped} skipped`)
    toast(parts.join(' · '), added > 0 ? 'success' : 'error')
    setCsvRows(null); setCsvUploading(false)
  }

  if (isLoading) return <PageLoader />

  const TABS: { key: Tab; label: string }[] = [
    { key: 'information', label: 'Information' },
    { key: 'clinics',     label: 'Clinics' },
    { key: 'manage',           label: 'Manage' },
    { key: 'settings',         label: 'Settings' },
    { key: 'activity-library', label: 'Activity Settings' },
    { key: 'iep-library',      label: 'IEP Library' },
  ]

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-lg md:text-xl font-bold" style={{ color: colors.text.heading }}>Organisation</h1>
        <p className="text-sm mt-0.5" style={{ color: colors.text.muted }}>Profile and service configuration</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-2 border-b overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0" style={{ borderColor: border.divider }}>
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className="px-4 py-2.5 text-sm font-medium -mb-px transition-colors flex-shrink-0 whitespace-nowrap"
            style={tab === t.key ? styles.tabActive : styles.tabInactive}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Information tab ─────────────────────────────────────────────────── */}
      {tab === 'information' && (
        <>
          <Card>
            <CardHeader
              title="Profile"
              subtitle="Manage your organisation's details"
              action={!editing ? (
                <Button variant="secondary" size="sm" onClick={startEdit}><Pencil size={14} /> Edit</Button>
              ) : undefined}
            />
            {!editing ? (
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {[['Name', org?.name], ['Email', org?.contactEmail],
                  ['Phone', org?.contactPhone], ['Timezone', org?.timezone], ['Address', org?.address],
                  ...(isOwner ? [
                    ['Latitude', org?.latitude != null ? String(org.latitude) : null],
                    ['Longitude', org?.longitude != null ? String(org.longitude) : null],
                    ['Geo-fence Radius (m)', org?.geoFenceRadiusMeters != null ? String(org.geoFenceRadiusMeters) : null],
                  ] : []),
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <dt className="text-xs font-medium uppercase tracking-wider" style={{ color: colors.text.dim }}>{label}</dt>
                    <dd className="mt-1 text-sm" style={{ color: colors.text.primary }}>{value || <span style={{ color: colors.text.dim }}>—</span>}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <form onSubmit={handleSubmit((d) => orgMut.mutate(isOwner ? d : { ...d, latitude: undefined, longitude: undefined, geoFenceRadiusMeters: undefined }))} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input label="Name" error={errors.name?.message} {...register('name')} />
                  <Input label="Contact Email" type="email" {...register('contactEmail')} />
                  <Input label="Contact Phone" {...register('contactPhone')} />
                  <Input label="Timezone" {...register('timezone')} />
                  {isOwner && (<>
                  <Input label="Latitude"  type="number" step="any" placeholder="e.g. 12.9716" {...register('latitude', { valueAsNumber: true })} />
                  <Input label="Longitude" type="number" step="any" placeholder="e.g. 77.5946" {...register('longitude', { valueAsNumber: true })} />
                  <div className="sm:col-span-2 flex items-center gap-3">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setShowMapPicker(true)}>
                      <MapPin size={14} /> Pick on Map
                    </Button>
                    <span className="text-xs" style={{ color: colors.text.dim }}>
                      or type coordinates manually above — used to check a Business Owner's attendance against the org's own address
                    </span>
                  </div>
                  <Input label="Geo-fence Radius (metres)" type="number" placeholder="200" {...register('geoFenceRadiusMeters', { valueAsNumber: true })} />
                  </>)}
                </div>
                <Input label="Address" {...register('address')} />
                <Input label="Logo URL" type="url" {...register('logoUrl')} />
                <div className="flex gap-3">
                  <Button type="submit" loading={isSubmitting || orgMut.isPending}>Save changes</Button>
                  <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
                </div>
              </form>
            )}
          </Card>

          <LocationPickerModal
            open={showMapPicker}
            onClose={() => setShowMapPicker(false)}
            initialLat={watchedLat || undefined}
            initialLng={watchedLng || undefined}
            onConfirm={(lat, lng) => {
              setValue('latitude', lat, { shouldDirty: true })
              setValue('longitude', lng, { shouldDirty: true })
            }}
          />
        </>
      )}

      {/* ── Settings tab ────────────────────────────────────────────────────── */}
      {tab === 'settings' && (
        <>
          <DefaultClinicCard canEdit={canManage} />
          <EvidenceSettingsCard canEdit={canManage} />
          <LeavePolicyCard canEdit={canManage} />
          <CustomRolesCard canEdit={canManage} />

          {/* Public Holidays — collapsed by default; the list can run long and there's rarely
              a reason to look at it beyond adding/importing a new one. */}
          <Card>
            <CardHeader
              title="Public Holidays"
              subtitle={holidaysOpen
                ? 'Sessions scheduled on these dates are flagged for rescheduling'
                : `${holidays.length} holiday${holidays.length !== 1 ? 's' : ''} configured`}
              action={
                <div className="flex items-center gap-2">
                  {canManage && (
                    <>
                      <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileChange} />
                      <Button variant="secondary" size="sm" onClick={() => { fileInputRef.current?.click(); setHolidaysOpen(true) }}>
                        <FileUp size={14} /><span className="hidden sm:inline"> Upload CSV</span>
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => { setAddingHoliday(v => !v); setHolidaysOpen(true) }}>
                        <Plus size={14} /><span className="hidden sm:inline"> Add</span>
                      </Button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setHolidaysOpen(v => !v)}
                    aria-expanded={holidaysOpen}
                    aria-label={holidaysOpen ? 'Collapse public holidays' : 'Expand public holidays'}
                    className="p-1.5 rounded-lg transition-colors"
                    style={{ color: colors.text.dim }}
                  >
                    <ChevronDown size={16} className="transition-transform" style={{ transform: holidaysOpen ? 'rotate(180deg)' : 'none' }} />
                  </button>
                </div>
              }
            />
            {holidaysOpen && (
              <>
                {canManage && <p className="text-xs mb-4" style={{ color: colors.text.dim }}>CSV format: <code className="font-mono">date,name</code> — date as <code className="font-mono">YYYY-MM-DD</code>.</p>}
                {csvRows && (
                  <div className="mb-4 rounded-xl overflow-hidden" style={{ border: `1px solid ${border.divider}` }}>
                    <div className="flex items-center justify-between px-4 py-2.5" style={{ background: accentAlpha(0.06), borderBottom: `1px solid ${border.divider}` }}>
                      <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{csvRows.length} holiday{csvRows.length !== 1 ? 's' : ''} ready to import</p>
                      <button onClick={() => setCsvRows(null)} style={{ color: colors.text.dim }}><X size={16} /></button>
                    </div>
                    <div className="max-h-60 overflow-y-auto">
                      {csvRows.map((row, i) => (
                        <div key={i} className="flex items-center gap-4 px-4 py-2.5 text-sm" style={{ borderBottom: i < csvRows.length - 1 ? `1px solid ${border.divider}` : undefined }}>
                          <span className="font-mono text-xs w-28 flex-shrink-0" style={{ color: colors.text.muted }}>{formatDateStr(row.holidayDate)}</span>
                          <span style={{ color: colors.text.primary }}>{row.name}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end gap-2 px-4 py-3" style={{ borderTop: `1px solid ${border.divider}` }}>
                      <Button variant="secondary" size="sm" onClick={() => setCsvRows(null)}>Cancel</Button>
                      <Button size="sm" loading={csvUploading} onClick={handleCsvImport}>Import {csvRows.length} holiday{csvRows.length !== 1 ? 's' : ''}</Button>
                    </div>
                  </div>
                )}
                {addingHoliday && (
                  <div className="mb-4 p-4 rounded-xl flex flex-col sm:flex-row gap-3 items-end" style={{ background: accentAlpha(0.04), border: `1px solid ${border.divider}` }}>
                    <Input label="Date" type="date" value={holidayDate} onChange={e => setHolidayDate(e.target.value)} />
                    <div className="flex-1"><Input label="Holiday name" placeholder="e.g. Republic Day" value={holidayName} onChange={e => setHolidayName(e.target.value)} /></div>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={!holidayDate || !holidayName.trim()} loading={createHolidayMut.isPending} onClick={() => createHolidayMut.mutate({ holidayDate, name: holidayName.trim() })}>Add</Button>
                      <Button size="sm" variant="secondary" onClick={() => { setAddingHoliday(false); setHolidayDate(''); setHolidayName('') }}>Cancel</Button>
                    </div>
                  </div>
                )}
                {holidays.length === 0 ? (
                  <div className="flex items-center gap-3 py-6 justify-center">
                    <CalendarOff size={20} style={{ color: colors.text.dim }} />
                    <p className="text-sm" style={{ color: colors.text.muted }}>No public holidays defined yet</p>
                  </div>
                ) : (
                  <div className="divide-subtle">
                    {holidays.map(h => (
                      <div key={h.id} className="flex items-center justify-between py-3">
                        <div>
                          <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{h.name}</p>
                          <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>{formatDateStr(h.holidayDate)}</p>
                        </div>
                        {canManage && (
                          <button onClick={() => deleteHolidayMut.mutate(h.id)} className="p-2 rounded-lg" style={{ color: colors.text.dim }}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </Card>

          {/* Weekly Off Days */}
          <Card>
            <CardHeader
              title="Weekly Off Days"
              subtitle="Autoscheduling skips these days every week — ad-hoc sessions can still be booked on them"
            />
            <div className="flex flex-wrap gap-2">
              {WEEK_DAYS.map(d => {
                const active = (org?.weeklyOffDays ?? []).includes(d.value)
                return (
                  <button
                    key={d.value}
                    type="button"
                    disabled={!canManage || weeklyOffMut.isPending}
                    onClick={() => toggleWeeklyOffDay(d.value)}
                    className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                    style={active ? styles.filterTabActive : styles.filterTabInactive}
                  >
                    {d.label}
                  </button>
                )
              })}
            </div>
          </Card>

          {/* Review Session slot grid — org-wide default (see ReviewSlotPicker). A Clinic Head
              can set their own list instead, in the card below — this is the fallback for any
              Clinic Head who hasn't. Editing this never touches already-scheduled meetings,
              only what's offerable going forward. */}
          <Card>
            <CardHeader
              title="Review Session Slots — Org Default"
              subtitle="The times a Review Session can be booked into each day — add as many as you need. Applies to any Clinic Head who hasn't set their own below."
            />
            <div className="flex flex-wrap gap-2 mb-3">
              {(org?.reviewSlotTimes ?? []).map(t => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
                  style={styles.filterTabActive}
                >
                  {formatTimeStr(t.slice(0, 5))}
                  {canManage && (
                    <button onClick={() => removeReviewSlot(t)} disabled={reviewSlotsMut.isPending}>
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
            {canManage && (
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={newSlotTime}
                  onChange={e => setNewSlotTime(e.target.value)}
                  className="form-input"
                />
                <Button size="sm" onClick={addReviewSlot} loading={reviewSlotsMut.isPending} disabled={!newSlotTime}>
                  <Plus size={13} /> Add slot
                </Button>
              </div>
            )}
          </Card>

          {/* Review Session slot grid — per Clinic Head override. Each Clinic Head can set
              their own list of times instead of the org default above, so e.g. one who only
              works mornings isn't offered evening slots at all. */}
          <Card>
            <CardHeader
              title="Review Session Slots — Per Clinic Head"
              subtitle="Give a specific Clinic Head their own grid instead of the org default"
            />
            <Select
              label="Clinic Head"
              placeholder="Select a Clinic Head…"
              value={selectedClinicHeadId}
              onChange={e => setSelectedClinicHeadId(e.target.value)}
              options={clinicHeads.map(u => ({ value: u.id, label: `${u.firstName} ${u.lastName}` }))}
            />
            {selectedClinicHeadId && clinicHeadSlots && (
              <div className="mt-4">
                {clinicHeadSlots.usingOrgDefault && (
                  <p className="text-xs mb-2" style={{ color: colors.text.dim }}>
                    Currently using the org default shown above.
                  </p>
                )}
                <div className="flex flex-wrap gap-2 mb-3">
                  {clinicHeadSlots.times.map(t => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
                      style={styles.filterTabActive}
                    >
                      {formatTimeStr(t.slice(0, 5))}
                      {canManage && (
                        <button onClick={() => removeClinicHeadSlot(t)} disabled={clinicHeadSlotsMut.isPending}>
                          <X size={12} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                {canManage && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={newHeadSlotTime}
                      onChange={e => setNewHeadSlotTime(e.target.value)}
                      className="form-input"
                    />
                    <Button size="sm" onClick={addClinicHeadSlot} loading={clinicHeadSlotsMut.isPending} disabled={!newHeadSlotTime}>
                      <Plus size={13} /> Add slot
                    </Button>
                    {!clinicHeadSlots.usingOrgDefault && (
                      <Button size="sm" variant="secondary" onClick={resetClinicHeadToOrgDefault} loading={clinicHeadSlotsMut.isPending}>
                        Reset to org default
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Org-wide recurring calendar blocks (e.g. "Lunch Break") — shown on every user's
              calendar automatically. Unlike a Meeting there's no participant list to pick, and
              unlike a Public Holiday it doesn't block session/review-meeting autoscheduling. */}
          <Card>
            <CardHeader
              title="Calendar Blocks"
              subtitle={blocksOpen
                ? 'Recurring blocks shown on everyone’s calendar (e.g. Lunch Break) — does not affect scheduling'
                : `${calendarBlocks.length} block${calendarBlocks.length !== 1 ? 's' : ''} configured`}
              action={
                <div className="flex items-center gap-2">
                  {canManage && (
                    <Button variant="secondary" size="sm" onClick={() => {
                      if (addingBlock) resetBlockForm()
                      else { setAddingBlock(true); setBlocksOpen(true) }
                    }}>
                      <Plus size={14} /><span className="hidden sm:inline"> Add</span>
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBlocksOpen(v => !v)}
                    aria-expanded={blocksOpen}
                    aria-label={blocksOpen ? 'Collapse calendar blocks' : 'Expand calendar blocks'}
                    className="p-1.5 rounded-lg transition-colors"
                    style={{ color: colors.text.dim }}
                  >
                    <ChevronDown size={16} className="transition-transform" style={{ transform: blocksOpen ? 'rotate(180deg)' : 'none' }} />
                  </button>
                </div>
              }
            />
            {blocksOpen && (
              <>
                {addingBlock && (
                  <div className="mb-4 p-4 rounded-xl flex flex-col gap-3" style={{ background: accentAlpha(0.04), border: `1px solid ${border.divider}` }}>
                    <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: colors.text.dim }}>
                      {editingBlockId ? 'Edit block' : 'New block'}
                    </p>
                    <Input label="Title" placeholder="e.g. Lunch Break" value={blockTitle} onChange={e => setBlockTitle(e.target.value)} />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input label="Start time" type="time" value={blockStartTime} onChange={e => setBlockStartTime(e.target.value)} />
                      <Input label="End time" type="time" value={blockEndTime} onChange={e => setBlockEndTime(e.target.value)} />
                    </div>
                    <div>
                      <label className="form-label">Repeats on</label>
                      <div className="flex flex-wrap gap-2 mt-1">
                        {WEEK_DAYS.map(d => (
                          <button
                            key={d.value}
                            type="button"
                            onClick={() => toggleBlockDay(d.value)}
                            className="rounded-full px-3 py-1.5 text-xs font-medium transition-all"
                            style={blockDays.includes(d.value) ? styles.filterTabActive : styles.filterTabInactive}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input label="Start date" type="date" value={blockStartDate} onChange={e => setBlockStartDate(e.target.value)} />
                      <Input label="End date (optional)" type="date" value={blockEndDate} onChange={e => setBlockEndDate(e.target.value)} />
                    </div>
                    <div className="flex gap-2 justify-end">
                      <Button size="sm" variant="secondary" onClick={resetBlockForm}>Cancel</Button>
                      <Button
                        size="sm"
                        disabled={!blockTitle.trim() || blockDays.length === 0 || !blockStartTime || !blockEndTime || !blockStartDate}
                        loading={createBlockMut.isPending || updateBlockMut.isPending}
                        onClick={() => {
                          const data: CreateOrgCalendarBlockRequest = {
                            title: blockTitle.trim(),
                            startTime: blockStartTime,
                            endTime: blockEndTime,
                            daysOfWeek: blockDays,
                            startDate: blockStartDate,
                            endDate: blockEndDate || null,
                          }
                          if (editingBlockId) updateBlockMut.mutate({ id: editingBlockId, data })
                          else createBlockMut.mutate(data)
                        }}
                      >
                        {editingBlockId ? 'Save changes' : 'Add'}
                      </Button>
                    </div>
                  </div>
                )}
                {calendarBlocks.length === 0 ? (
                  <div className="flex items-center gap-3 py-6 justify-center">
                    <Clock size={20} style={{ color: colors.text.dim }} />
                    <p className="text-sm" style={{ color: colors.text.muted }}>No recurring calendar blocks defined yet</p>
                  </div>
                ) : (
                  <div className="divide-subtle">
                    {calendarBlocks.map(b => (
                      <div key={b.id} className="flex items-center justify-between py-3">
                        <div>
                          <p className="text-sm font-medium" style={{ color: colors.text.primary }}>{b.title}</p>
                          <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>
                            {formatTimeRange(b.startTime, b.endTime)} · {blockDaysLabel(b.daysOfWeek)}
                            {b.endDate ? ` · through ${formatDateStr(b.endDate)}` : ' · ongoing'}
                          </p>
                        </div>
                        {canManage && (
                          <div className="flex items-center gap-1">
                            <button onClick={() => startEditBlock(b)} className="p-2 rounded-lg" style={{ color: colors.text.dim }}>
                              <Pencil size={15} />
                            </button>
                            <button onClick={() => deleteBlockMut.mutate(b.id)} className="p-2 rounded-lg" style={{ color: colors.text.dim }}>
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </Card>
        </>
      )}

      {/* ── Clinics tab ─────────────────────────────────────────────────────── */}
      {tab === 'clinics' && (
        <>
          <div className="flex items-center justify-between">
            <p className="text-sm" style={{ color: colors.text.muted }}>
              {clinics.length} clinic{clinics.length !== 1 ? 's' : ''} in your organisation
            </p>
            {canManage && (
              <Button onClick={() => setShowClinicModal(true)}>
                <Plus size={16} /> New Clinic
              </Button>
            )}
          </div>

          {clinics.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Building2 size={32} />}
                title="No clinics yet"
                description="Create your first clinic to start managing cases and therapists."
                action={canManage ? { label: 'Create clinic', onClick: () => setShowClinicModal(true) } : undefined}
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {clinics.map(clinic => (
                <Link key={clinic.id} to={`/clinics/${clinic.id}`}>
                  <div
                    className="rounded-2xl p-5 cursor-pointer transition-all"
                    style={styles.card}
                    onMouseEnter={e => (e.currentTarget as HTMLElement).style.boxShadow = `0 0 0 1px var(--color-accent), 0 4px 16px ${accentAlpha(0.12)}`}
                    onMouseLeave={e => (e.currentTarget as HTMLElement).style.boxShadow = (styles.card as React.CSSProperties).boxShadow as string ?? ''}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="rounded-xl p-2.5" style={{ background: accentAlpha(0.10), color: colors.accent }}>
                          <Building2 size={20} />
                        </div>
                        <div>
                          <p className="font-semibold" style={{ color: colors.text.primary }}>{clinic.name}</p>
                          <p className="text-xs mt-0.5" style={{ color: colors.text.muted }}>{clinic.email ?? 'No email'}</p>
                        </div>
                      </div>
                      <ChevronRight size={16} style={{ color: colors.text.dim }} />
                    </div>
                    {clinic.address && (
                      <p className="mt-3 text-xs truncate" style={{ color: colors.text.muted }}>{clinic.address}</p>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <span
                        className="inline-flex rounded-full px-2 py-0.5 text-xs font-medium"
                        style={clinic.isActive
                          ? { background: successAlpha(0.10), color: colors.status.success }
                          : { background: dangerAlpha(0.10),  color: colors.status.danger }}
                      >
                        {clinic.isActive ? 'Active' : 'Inactive'}
                      </span>
                      <span className="text-xs" style={{ color: colors.text.dim }}>{clinic.timezone}</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}

          <Modal open={showClinicModal} onClose={() => { setShowClinicModal(false); resetClinic() }} title="Create new clinic" error={clinicError}>
            <form onSubmit={handleClinicSubmit(d => { setClinicError(null); createClinicMut.mutate(d) })} className="space-y-4">
              <Input label="Clinic name" placeholder="Downtown Branch" error={clinicErrors.name?.message}
                {...registerClinic('name', { required: 'Clinic name is required' })} />
              <Input label="Email" type="email" placeholder="clinic@example.com" {...registerClinic('email')} />
              <Input label="Phone" placeholder="+1 555 0123" {...registerClinic('phone')} />
              <Input label="Address" placeholder="123 Main St, City" {...registerClinic('address')} />
              <Select label="Timezone" placeholder="Select timezone…" options={TIMEZONE_GROUPS} {...registerClinic('timezone')} />
              <div className="flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={() => { setShowClinicModal(false); resetClinic() }}>Cancel</Button>
                <Button type="submit" loading={isClinicSubmitting || createClinicMut.isPending}>Create</Button>
              </div>
            </form>
          </Modal>
        </>
      )}

      {/* ── Manage tab ──────────────────────────────────────────────────────── */}
      {tab === 'manage' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

          {/* Programs */}
          <SectionCard title="Programs" icon={<IndianRupee size={18} />}>
            {programs.length === 0 && (
              <p className="text-sm py-2" style={{ color: colors.text.dim }}>No programs yet.</p>
            )}
            <PaginatedRows items={programs} renderItem={p => (
              <ProgramRow
                key={p.id}
                program={p}
                canManage={canManage}
                taxes={taxes}
                onToggle={() => canManage && toggleProgramMut.mutate({ id: p.id, isActive: !p.isActive })}
                onDelete={() => canManage && deleteProgramMut.mutate(p.id)}
                onEdit={(name, cost, desc, taxId, priceIncludesTax) => canManage && updateProgramMut.mutate({
                  id: p.id,
                  name,
                  perSessionCost: cost,
                  description: desc,
                  ...(taxId
                    ? { taxId, priceIncludesTax }
                    : (p.taxId ? { removeTax: true } : {})),
                })}
              />
            )} />
            {canManage && (
              <AddProgramRow
                loading={createProgramMut.isPending}
                taxes={taxes}
                onAdd={(name, cost, desc, taxId, priceIncludesTax, feedbackQuestions) => createProgramMut.mutate({
                  name,
                  description: desc || undefined,
                  perSessionCost: parseFloat(cost),
                  taxId: taxId || undefined,
                  priceIncludesTax: taxId ? priceIncludesTax : undefined,
                  feedbackQuestions,
                })}
              />
            )}
          </SectionCard>

          {/* Conditions */}
          <SectionCard title="Conditions" icon={<HeartPulse size={18} />}>
            <PaginatedItemList
              items={conditions}
              name={c => c.name}
              onDelete={c => deleteConditionMut.mutate(c.id)}
              canDelete={c => canManage && !!(c as any).orgId}
              emptyMessage="No conditions yet."
            />
            {canManage && (
              <AddRow
                placeholder="e.g. Autism, ADHD…"
                loading={createConditionMut.isPending}
                onAdd={(name) => createConditionMut.mutate(name)}
              />
            )}
          </SectionCard>

          {/* Taxes */}
          <SectionCard title="Taxes" icon={<Receipt size={18} />}>
            <PaginatedItemList
              items={taxes}
              name={t => `${t.name} — ${t.rate}%`}
              onDelete={t => deleteTaxMut.mutate(t.id)}
              canDelete={canManage}
              emptyMessage="No tax rates defined."
            />
            {canManage && (
              <AddRow
                placeholder="e.g. GST"
                loading={createTaxMut.isPending}
                extraInput={{ placeholder: 'Rate %', label: 'Rate' }}
                onAdd={(name, rate) => createTaxMut.mutate({ name, rate: parseFloat(rate ?? '0') })}
              />
            )}
          </SectionCard>

        </div>
      )}

      {/* ── Activity Settings tab ───────────────────────────────────────────── */}
      {tab === 'activity-library' && (
        <div className="space-y-5">
          {(user?.role === 'BUSINESS_OWNER' || user?.role === 'OFFICE_ADMIN') && (
            <Card>
              <CardHeader
                title="AI Assistant (Magic Fill)"
                subtitle="Lets staff auto-draft Activity instructions and checklists. Off until a provider and key are set here."
                action={!aiEditing ? (
                  <Button variant="secondary" size="sm" onClick={startAiEdit}><Pencil size={14} /> {org?.aiKeyConfigured ? 'Change' : 'Set up'}</Button>
                ) : undefined}
              />
              {!aiEditing ? (
                <div className="flex items-center gap-2">
                  <Sparkles size={16} style={{ color: org?.aiKeyConfigured ? colors.text.primary : colors.text.dim }} />
                  {org?.aiKeyConfigured ? (
                    <p className="text-sm" style={{ color: colors.text.primary }}>
                      Enabled — using <span className="font-medium">{org?.aiProvider}</span>. The API key is hidden once saved.
                    </p>
                  ) : (
                    <p className="text-sm" style={{ color: colors.text.dim }}>Not configured — Magic Fill is hidden in Activities.</p>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Select
                      label="Provider"
                      placeholder="Select a provider…"
                      value={aiProvider}
                      onChange={(e) => setAiProvider(e.target.value as AiProvider)}
                      options={[
                        { value: 'ANTHROPIC', label: 'Anthropic (Claude)' },
                        { value: 'OPENAI', label: 'OpenAI (ChatGPT)' },
                        { value: 'GEMINI', label: 'Google (Gemini)' },
                      ]}
                    />
                    <Input
                      label="API Key"
                      type="password"
                      autoComplete="off"
                      placeholder={org?.aiKeyConfigured ? 'Leave blank to keep the current key' : 'Paste the provider API key'}
                      value={aiApiKey}
                      onChange={(e) => setAiApiKey(e.target.value)}
                    />
                  </div>
                  <p className="text-xs" style={{ color: colors.text.dim }}>
                    The key is stored server-side only — it is never shown again after saving.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Button onClick={saveAi} loading={aiMut.isPending}>Save</Button>
                    <Button variant="secondary" onClick={() => setAiEditing(false)}>Cancel</Button>
                    {org?.aiKeyConfigured && (
                      <Button variant="danger" onClick={clearAi} loading={aiMut.isPending}>Turn off</Button>
                    )}
                  </div>
                </div>
              )}
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

          {/* Activity Skills */}
          <SectionCard title="Activity Skills" icon={<Target size={18} />}>
            <PaginatedItemList
              items={skills}
              name={s => s.name}
              onDelete={s => deleteSkillMut.mutate(s.id)}
              canDelete={canManage}
              emptyMessage="No skills yet."
            />
            {canManage && (
              <AddRow
                placeholder="e.g. Fine Motor, Attention…"
                loading={createSkillMut.isPending}
                onAdd={(name) => createSkillMut.mutate(name)}
              />
            )}
          </SectionCard>

          {/* Activity Languages */}
          <SectionCard title="Activity Languages" icon={<LanguagesIcon size={18} />}>
            <PaginatedItemList
              items={languages}
              name={l => l.name}
              onDelete={l => deleteLanguageMut.mutate(l.id)}
              canDelete={canManage}
              emptyMessage="No languages yet."
            />
            {canManage && (
              <AddRow
                placeholder="e.g. English, Hindi…"
                loading={createLanguageMut.isPending}
                onAdd={(name) => createLanguageMut.mutate(name)}
              />
            )}
          </SectionCard>

          {/* Activity Props */}
          <SectionCard title="Activity Props Required" icon={<Box size={18} />}>
            <PaginatedItemList
              items={propsList}
              name={p => p.name}
              onDelete={p => deletePropMut.mutate(p.id)}
              canDelete={canManage}
              emptyMessage="No props yet."
            />
            {canManage && (
              <AddRow
                placeholder="e.g. Building Blocks, Flashcards…"
                loading={createPropMut.isPending}
                onAdd={(name) => createPropMut.mutate(name)}
              />
            )}
          </SectionCard>
          </div>
        </div>
      )}

      {/* ── IEP Library tab ──────────────────────────────────────────────── */}
      {tab === 'iep-library' && <IEPLibraryTab />}
    </div>
  )
}
