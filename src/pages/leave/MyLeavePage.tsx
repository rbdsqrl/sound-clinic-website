import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarOff, Plus, X } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { leavesApi } from '../../api/leaves'
import { leavePolicyApi } from '../../api/leavePolicy'
import { Select } from '../../components/ui/Select'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { PageLoader } from '../../components/ui/Spinner'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { formatDateStr } from '../../lib/format'
import { colors, styles, border, surface, palette } from '../../theme'
import { LeaveStatusBadge, LEAVE_STATUS_META } from '../../components/shared/LeaveStatusBadge'
import { expiryLabel } from '../../lib/leaveBalance'
import type { CreateLeaveRequest, LeaveBalance, LeaveResponse, LeaveStatus } from '../../types'

/** "07 Sep, 2026" for a single day, "07 Sep, 2026 – 12 Sep, 2026" for a range. */
function leaveDateLabel(leave: { leaveDate: string; endDate: string }) {
  const start = formatDateStr(leave.leaveDate)
  if (leave.endDate === leave.leaveDate) return start
  return `${start} – ${formatDateStr(leave.endDate)}`
}

// ── Leave card ─────────────────────────────────────────────────────────────────

function LeaveCard({ leave, onCancel, cancelling }: {
  leave: LeaveResponse
  onCancel: (id: string) => void
  cancelling: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-4 p-4 rounded-xl" style={{ background: surface.sidebarFooter, border: border.card, transform: 'translateZ(0)' }}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-semibold text-sm" style={{ color: colors.text.primary }}>
            {leaveDateLabel(leave)}
          </p>
          <LeaveStatusBadge status={leave.status} />
          {leave.categoryName && <Badge variant="teal">{leave.categoryName}</Badge>}
          {leave.workingDays != null && (
            <span className="text-xs" style={{ color: colors.text.dim }}>
              {leave.workingDays} working day{leave.workingDays === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {leave.reason && (
          <p className="mt-1 text-xs" style={{ color: colors.text.muted }}>
            {leave.reason}
          </p>
        )}

        {leave.status !== 'PENDING' && leave.reviewedByFirstName && (
          <p className="mt-1 text-xs" style={{ color: colors.text.dim }}>
            {leave.status === 'APPROVED' ? 'Approved' : 'Rejected'} by {leave.reviewedByFirstName} {leave.reviewedByLastName}
            {leave.reviewedAt ? ` · ${formatDateStr(leave.reviewedAt)}` : ''}
          </p>
        )}
      </div>

      {leave.status === 'PENDING' && (
        <button
          onClick={() => onCancel(leave.id)}
          disabled={cancelling}
          className="rounded-lg p-1 flex-shrink-0 transition-colors"
          style={{ color: colors.text.dim }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.status.danger}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.dim}
          title="Cancel request"
        >
          <X size={15} />
        </button>
      )}
    </div>
  )
}

// ── Balances ───────────────────────────────────────────────────────────────────

function BalanceCard({ b }: { b: LeaveBalance }) {
  const low = b.remaining !== null && b.remaining <= 0
  return (
    <div className="rounded-xl px-4 py-3 min-w-[150px]" style={{ background: surface.sidebarFooter, border: border.card }}>
      <p className="text-xs mb-1" style={{ color: colors.text.muted }}>{b.categoryName}</p>
      <p className="text-2xl font-bold" style={{ color: low ? colors.status.warning : colors.text.primary }}>
        {b.remaining === null ? '—' : b.remaining}
        <span className="text-xs font-normal ml-1" style={{ color: colors.text.dim }}>
          {b.remaining === null ? 'no limit' : `of ${b.allocated} left`}
        </span>
      </p>
      <p className="text-[11px] mt-0.5" style={{ color: colors.text.dim }}>
        {b.used} used{b.pending > 0 ? ` · ${b.pending} pending` : ''}
      </p>
      {expiryLabel(b) && (
        <p className="text-[11px] mt-0.5" style={{ color: colors.text.muted }}>{expiryLabel(b)}</p>
      )}
    </div>
  )
}

// ── Apply Leave Modal ──────────────────────────────────────────────────────────


function ApplyModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const { toast } = useToast()
  const [formError, setFormError] = useState<string | null>(null)
  const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm<CreateLeaveRequest>()

  const startDate = watch('leaveDate')
  const chosenCategory = watch('categoryId')

  const { data: categories = [] } = useQuery({ queryKey: ['leave-policy', 'categories'], queryFn: () => leavePolicyApi.categories(), enabled: open })
  const { data: myBalances } = useQuery({ queryKey: ['leave-policy', 'my-balances'], queryFn: () => leavePolicyApi.myBalances(), enabled: open && categories.length > 0 })
  const chosenBalance = myBalances?.balances.find(b => b.categoryId === chosenCategory)

  const mut = useMutation({
    mutationFn: (data: CreateLeaveRequest) => leavesApi.apply({ ...data, endDate: data.endDate || data.leaveDate }),
    onSuccess: () => { toast('Leave request submitted', 'success'); reset(); onCreated() },
    onError:   (err) => setFormError(getApiError(err, 'Failed to submit leave request')),
  })

  useEffect(() => { if (open) setFormError(null) }, [open])

  return (
    <Modal open={open} onClose={onClose} title="Apply for Leave" error={formError}>
      <form onSubmit={handleSubmit(d => { setFormError(null); return mut.mutateAsync({ ...d, categoryId: d.categoryId || undefined }) })} className="space-y-4">
        {categories.length > 0 && (
          <div>
            <Select
              label="Leave type"
              placeholder="Select a leave type…"
              options={categories.map(c => ({ value: c.id, label: c.name }))}
              error={errors.categoryId?.message}
              {...register('categoryId', { required: 'Choose a leave type' })}
            />
            {chosenBalance && (
              <p className="text-xs mt-1" style={{ color: colors.text.dim }}>
                {chosenBalance.remaining === null
                  ? 'No limit for this leave type.'
                  : `${chosenBalance.remaining} working day${chosenBalance.remaining === 1 ? '' : 's'} left.`}
                {expiryLabel(chosenBalance) ? ` ${expiryLabel(chosenBalance)}.` : ''}
                {' '}Weekly off days and public holidays aren't counted.
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Start Date"
            type="date"
            error={errors.leaveDate?.message}
            {...register('leaveDate', { required: 'Date is required' })}
          />
          <Input
            label="End Date"
            type="date"
            min={startDate || undefined}
            error={errors.endDate?.message}
            {...register('endDate', {
              validate: v => !v || !startDate || v >= startDate || 'End date can\'t be before the start date',
            })}
          />
        </div>
        <p className="text-xs -mt-2" style={{ color: colors.text.dim }}>
          Leave the end date blank for a single day off.
        </p>

        <div className="space-y-1">
          <label className="form-label">Reason <span style={{ color: colors.text.dim }}>(optional)</span></label>
          <textarea
            placeholder="Briefly describe the reason for leave…"
            rows={3}
            className="form-input resize-none"
            {...register('reason')}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={isSubmitting || mut.isPending}>Submit Request</Button>
        </div>
      </form>
    </Modal>
  )
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function MyLeavePage({ asTab = false }: { asTab?: boolean }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [modalOpen, setModalOpen] = useState(false)
  const [filterStatus, setFilterStatus] = useState<LeaveStatus | ''>('')

  const { data: leaves, isLoading } = useQuery({
    queryKey: ['my-leaves'],
    queryFn: () => leavesApi.listMine(),
  })
  const { data: balances } = useQuery({ queryKey: ['leave-policy', 'my-balances'], queryFn: () => leavePolicyApi.myBalances() })

  const cancelMut = useMutation({
    mutationFn: (id: string) => leavesApi.cancel(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-leaves'] }); qc.invalidateQueries({ queryKey: ['leave-policy'] }); toast('Leave request cancelled', 'success') },
    onError:   (err) => toast(getApiError(err, 'Failed to cancel request'), 'error'),
  })

  const filtered = (leaves ?? []).filter(l => !filterStatus || l.status === filterStatus)
  const pendingCount  = (leaves ?? []).filter(l => l.status === 'PENDING').length
  const approvedCount = (leaves ?? []).filter(l => l.status === 'APPROVED').length

  if (isLoading) return <PageLoader />

  return (
    <div className="space-y-6">
      {/* Header */}
      {asTab ? (
        <div className="flex justify-end">
          <Button onClick={() => setModalOpen(true)}><Plus size={16} /> Apply for Leave</Button>
        </div>
      ) : (
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-bold" style={{ color: colors.text.heading }}>My Leave</h1>
            <p className="mt-1 text-sm" style={{ color: colors.text.dim }}>
              Apply for time off and track your leave requests
            </p>
          </div>
          <Button onClick={() => setModalOpen(true)}>
            <Plus size={16} /> Apply for Leave
          </Button>
        </div>
      )}

      {/* Balances — only when the organisation has set up leave types */}
      {balances && balances.balances.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: colors.text.dim }}>
            Leave balance · {formatDateStr(balances.yearStart)} – {formatDateStr(balances.yearEnd)}
          </p>
          <div className="flex flex-wrap gap-3">
            {balances.balances.map(b => <BalanceCard key={b.categoryId} b={b} />)}
          </div>
        </div>
      )}

      {/* Summary chips */}
      {leaves && leaves.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {[
            { label: 'Pending',  count: pendingCount,  palette: 'yellow' as const },
            { label: 'Approved', count: approvedCount, palette: 'teal'   as const },
          ].map(({ label, count, palette: p }) => (
            <div key={label} className="rounded-xl px-4 py-2.5 flex items-center gap-3" style={{ background: surface.sidebarFooter, border: border.card }}>
              <span className="text-xs" style={{ color: colors.text.muted }}>{label}</span>
              <span className="text-lg font-bold" style={{ color: palette[p].text }}>{count}</span>
            </div>
          ))}
        </div>
      )}

      {/* Filter */}
      {leaves && leaves.length > 0 && (
        <div className="flex items-center gap-1 p-1 rounded-xl w-fit" style={{ background: surface.filterStrip, border: border.card }}>
          {(['', 'PENDING', 'APPROVED', 'REJECTED'] as const).map(s => (
            <button
              key={s}
              onClick={() => setFilterStatus(s)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
              style={filterStatus === s ? styles.filterTabActive : styles.filterTabInactive}
            >
              {s === '' ? 'All' : LEAVE_STATUS_META[s].label}
            </button>
          ))}
        </div>
      )}

      {/* List */}
      {filtered.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center py-12 text-center">
            <div className="rounded-2xl p-5 mb-4" style={styles.emptyIcon}><CalendarOff size={32} /></div>
            <p className="text-base font-semibold" style={{ color: colors.text.primary }}>
              {filterStatus ? 'No leaves with this status' : 'No leave requests yet'}
            </p>
            <p className="mt-1 text-sm" style={{ color: colors.text.muted }}>
              {filterStatus ? 'Try a different filter.' : 'Apply for leave using the button above.'}
            </p>
          </div>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map(l => (
            <LeaveCard
              key={l.id}
              leave={l}
              onCancel={id => cancelMut.mutate(id)}
              cancelling={cancelMut.isPending}
            />
          ))}
        </div>
      )}

      <ApplyModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => { qc.invalidateQueries({ queryKey: ['my-leaves'] }); qc.invalidateQueries({ queryKey: ['leave-policy'] }); setModalOpen(false) }}
      />
    </div>
  )
}
