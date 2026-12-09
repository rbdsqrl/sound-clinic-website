import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Users, Trash2 } from 'lucide-react'
import { leavePolicyApi } from '../../api/leavePolicy'
import { Card, CardHeader } from '../ui/Card'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { Badge, roleLabel } from '../ui/Badge'
import { VALIDITY_LABEL } from '../../lib/leaveBalance'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { colors, border } from '../../theme'
import type { LeaveCategory, LeaveRoleRule, LeaveValidity } from '../../types'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * Leave policy: the kinds of leave (Casual, Sick…), how many working days of each a person gets per
 * leave year, and when that year starts. With no categories set up, leave works as it always has —
 * requested and approved with no quota. Individual allocations are adjusted from the Leave Requests
 * page, so a person can have more or fewer days than the default.
 */
export function LeavePolicyCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const { data: categories = [] } = useQuery({ queryKey: ['leave-policy', 'categories', 'all'], queryFn: () => leavePolicyApi.categories(true) })
  const { data: settings } = useQuery({ queryKey: ['leave-policy', 'settings'], queryFn: leavePolicyApi.getSettings })

  const [name, setName] = useState('')
  const [days, setDays] = useState('')
  const [editing, setEditing] = useState<LeaveCategory | null>(null)
  const [editName, setEditName] = useState('')
  const [editDays, setEditDays] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [rolesFor, setRolesFor] = useState<LeaveCategory | null>(null)
  const [validity, setValidity] = useState<LeaveValidity>('CYCLE_END')
  const [cycle, setCycle] = useState('')
  const [editValidity, setEditValidity] = useState<LeaveValidity>('CYCLE_END')
  const [editCycle, setEditCycle] = useState('')
  const [deleting, setDeleting] = useState<LeaveCategory | null>(null)
  const [rules, setRules] = useState<LeaveRoleRule[]>([])

  const refresh = () => qc.invalidateQueries({ queryKey: ['leave-policy'] })
  const fail = (err: unknown) => setError(getApiError(err, 'Could not save the change'))

  const addMut = useMutation({
    mutationFn: () => leavePolicyApi.createCategory({
      name: name.trim(), annualDays: days.trim() === '' ? undefined : Number(days),
      validity, cycleMonths: validity === 'CUSTOM_CYCLE' ? Number(cycle) : undefined,
    }),
    onSuccess: () => { refresh(); setName(''); setDays(''); setValidity('CYCLE_END'); setCycle(''); setError(null); toast('Leave type added', 'success') },
    onError: fail,
  })
  const saveMut = useMutation({
    mutationFn: () => leavePolicyApi.updateCategory(editing!.id, {
      ...(editDays.trim() === '' ? { name: editName.trim(), clearAnnualDays: true } : { name: editName.trim(), annualDays: Number(editDays) }),
      validity: editValidity,
      cycleMonths: editValidity === 'CUSTOM_CYCLE' ? Number(editCycle) : undefined,
    }),
    onSuccess: () => { refresh(); setEditing(null); toast('Leave type updated', 'success') },
    onError: fail,
  })
  const deleteMut = useMutation({
    mutationFn: (id: string) => leavePolicyApi.deleteCategory(id),
    onSuccess: () => { refresh(); setDeleting(null); setError(null); toast('Leave type deleted', 'success') },
    onError: fail,
  })
  const rolesMut = useMutation({
    mutationFn: () => leavePolicyApi.updateRoleRules(rolesFor!.id, rules),
    onSuccess: () => { refresh(); setRolesFor(null); toast('Role settings saved', 'success') },
    onError: fail,
  })
  const activeMut = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => leavePolicyApi.updateCategory(id, { active }),
    onSuccess: refresh,
    onError: fail,
  })
  const monthMut = useMutation({
    mutationFn: (m: number) => leavePolicyApi.updateSettings(m),
    onSuccess: () => { refresh(); toast('Leave year updated', 'success') },
    onError: fail,
  })

  const cycleValid = (v: LeaveValidity, m: string) => v !== 'CUSTOM_CYCLE' || (Number.isInteger(Number(m)) && Number(m) >= 1 && Number(m) <= 24)
  const daysValid = (v: string) => v.trim() === '' || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 366)
  const openRoles = (c: LeaveCategory) => { setRolesFor(c); setRules(c.roleRules.map(r => ({ ...r }))); setError(null) }
  const setRule = (role: LeaveRoleRule['role'], patch: Partial<LeaveRoleRule>) =>
    setRules(rs => rs.map(r => r.role === role ? { ...r, ...patch } : r))
  /** Short line for the list: which roles can't use it, and which have their own number of days. */
  const roleSummary = (c: LeaveCategory) => {
    const off = c.roleRules.filter(r => !r.enabled).map(r => roleLabel(r.role))
    const own = c.roleRules.filter(r => r.enabled && r.annualDays !== null).map(r => `${roleLabel(r.role)} ${r.annualDays}`)
    return [off.length ? `Not available to: ${off.join(', ')}` : '', own.length ? `Own days — ${own.join(', ')}` : ''].filter(Boolean).join(' · ')
  }
  const openEdit = (c: LeaveCategory) => { setEditing(c); setEditName(c.name); setEditDays(c.annualDays === null ? '' : String(c.annualDays))
    setEditValidity(c.validity); setEditCycle(c.cycleMonths === null ? '' : String(c.cycleMonths)); setError(null) }

  return (
    <Card>
      <CardHeader
        title="Leave Policy"
        subtitle="The kinds of leave, the working days each person gets per year, and when the leave year starts"
      />

      <div className="max-w-xs mb-5">
        <Select
          label="Leave year starts in"
          value={String(settings?.yearStartMonth ?? 1)}
          disabled={!canEdit}
          onChange={e => monthMut.mutate(Number(e.target.value))}
          options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
        />
      </div>

      {categories.length === 0 ? (
        <p className="text-sm mb-4" style={{ color: colors.text.dim }}>
          No leave types yet. Until you add one, leave is requested and approved with no quota, as before.
        </p>
      ) : (
        <div className="mb-4">
          {categories.map(c => (
            <div key={c.id} className="flex items-center justify-between gap-3 py-2.5" style={{ borderTop: `1px solid ${border.divider}` }}>
              <div className="min-w-0">
                <p className="text-sm font-medium flex items-center gap-2 flex-wrap" style={{ color: c.active ? colors.text.primary : colors.text.dim }}>
                  {c.name} {!c.active && <Badge variant="slate">Inactive</Badge>}
                </p>
                <p className="text-xs" style={{ color: colors.text.dim }}>
                  {c.annualDays === null ? 'No yearly limit' : `${c.annualDays} working day${c.annualDays === 1 ? '' : 's'} per year`}
                </p>
                <p className="text-xs mt-0.5" style={{ color: colors.text.dim }}>
                  {c.validity === 'CARRY_OVER' ? 'Unused days carry over to the next year'
                    : c.validity === 'CUSTOM_CYCLE' ? `Renews every ${c.cycleMonths} month${c.cycleMonths === 1 ? '' : 's'}`
                    : 'Unused days expire at the end of the leave year'}
                </p>
                {roleSummary(c) && <p className="text-xs mt-0.5" style={{ color: colors.text.dim }}>{roleSummary(c)}</p>}
              </div>
              {canEdit && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Button size="sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => openEdit(c)}><Pencil size={13} /></Button>
                  <Button size="sm" variant="secondary" aria-label={`Choose which roles can use ${c.name}`} onClick={() => openRoles(c)}>
                    <Users size={13} /> Roles
                  </Button>
                  <Button size="sm" variant="secondary" loading={activeMut.isPending && activeMut.variables?.id === c.id}
                    onClick={() => activeMut.mutate({ id: c.id, active: !c.active })}>
                    {c.active ? 'Deactivate' : 'Activate'}
                  </Button>
                  {!c.active && (
                    <Button size="sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => { setError(null); setDeleting(c) }}>
                      <Trash2 size={13} style={{ color: colors.status.danger }} />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {canEdit && (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-3 items-end pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
          <Input label="New leave type" placeholder="e.g. Casual Leave" value={name} onChange={e => setName(e.target.value)} />
          <Input label="Days per year" type="number" min={0} max={366} placeholder="No limit" value={days} onChange={e => setDays(e.target.value)} />
          <Button onClick={() => { setError(null); addMut.mutate() }} disabled={!name.trim() || !daysValid(days) || !cycleValid(validity, cycle)} loading={addMut.isPending}>
            <Plus size={14} /> Add
          </Button>
          <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-[1fr_180px] gap-3">
            <Select label="Unused days" value={validity} onChange={e => setValidity(e.target.value as LeaveValidity)}
              options={(Object.keys(VALIDITY_LABEL) as LeaveValidity[]).map(v => ({ value: v, label: VALIDITY_LABEL[v] }))} />
            {validity === 'CUSTOM_CYCLE' && (
              <Input label="Cycle length (months)" type="number" min={1} max={24} placeholder="e.g. 6" value={cycle} onChange={e => setCycle(e.target.value)} />
            )}
          </div>
        </div>
      )}
      {error && !editing && !rolesFor && !deleting && <p className="text-sm mt-3" style={{ color: colors.status.danger }}>{error}</p>}

      <Modal
        open={!!rolesFor}
        onClose={() => setRolesFor(null)}
        title={rolesFor ? `Who can use ${rolesFor.name}` : 'Roles'}
        size="md"
        error={error}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRolesFor(null)}>Cancel</Button>
            <Button onClick={() => { setError(null); rolesMut.mutate() }}
              disabled={rules.some(r => r.annualDays !== null && !(Number.isInteger(r.annualDays) && r.annualDays >= 0 && r.annualDays <= 366))}
              loading={rolesMut.isPending}>Save</Button>
          </div>
        }
      >
        <p className="text-xs mb-3" style={{ color: colors.text.dim }}>
          Turn a role off to hide this leave type from them and stop them applying for it. Set days to give a role its own yearly
          allowance; leave it blank to use the default{rolesFor && rolesFor.annualDays !== null ? ` (${rolesFor.annualDays})` : ' (no limit)'}.
          A person's own allocation, set from Leave Requests, still takes priority.
        </p>
        <div className="space-y-2">
          {rules.map(r => (
            <div key={r.role} className="grid grid-cols-[1fr_auto_110px] items-center gap-3 py-2" style={{ borderTop: `1px solid ${border.divider}` }}>
              <p className="text-sm font-medium" style={{ color: r.enabled ? colors.text.primary : colors.text.dim }}>{roleLabel(r.role)}</p>
              <Button size="sm" variant={r.enabled ? 'secondary' : 'ghost'} onClick={() => setRule(r.role, { enabled: !r.enabled })}>
                {r.enabled ? 'Enabled' : 'Disabled'}
              </Button>
              <Input
                aria-label={`${roleLabel(r.role)} days per year`}
                type="number" min={0} max={366} placeholder="Default"
                disabled={!r.enabled}
                value={r.annualDays === null ? '' : String(r.annualDays)}
                onChange={e => setRule(r.role, { annualDays: e.target.value.trim() === '' ? null : Number(e.target.value) })}
              />
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete leave type"
        size="sm"
        error={error}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" loading={deleteMut.isPending} onClick={() => { setError(null); deleting && deleteMut.mutate(deleting.id) }}>Delete</Button>
          </div>
        }
      >
        <p className="text-sm" style={{ color: colors.text.primary }}>
          Delete <strong>{deleting?.name}</strong> permanently? This can't be undone.
        </p>
        <p className="text-xs mt-2" style={{ color: colors.text.dim }}>
          Its role settings and anyone's own allocations for it are removed. Leave already taken under it keeps its dates but will no longer show a leave type.
        </p>
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit leave type"
        size="sm"
        error={error}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={() => { setError(null); saveMut.mutate() }} disabled={!editName.trim() || !daysValid(editDays) || !cycleValid(editValidity, editCycle)} loading={saveMut.isPending}>Save</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input label="Name" value={editName} onChange={e => setEditName(e.target.value)} />
          <Input label="Days per year" type="number" min={0} max={366} placeholder="No limit" value={editDays} onChange={e => setEditDays(e.target.value)} />
          <Select label="Unused days" value={editValidity} onChange={e => setEditValidity(e.target.value as LeaveValidity)}
            options={(Object.keys(VALIDITY_LABEL) as LeaveValidity[]).map(v => ({ value: v, label: VALIDITY_LABEL[v] }))} />
          {editValidity === 'CUSTOM_CYCLE' && (
            <Input label="Cycle length (months)" type="number" min={1} max={24} placeholder="e.g. 6" value={editCycle} onChange={e => setEditCycle(e.target.value)} />
          )}
          <p className="text-xs" style={{ color: colors.text.dim }}>
            Changing the default applies to everyone without their own allocation. Leave already taken keeps its label.
          </p>
        </div>
      </Modal>
    </Card>
  )
}
