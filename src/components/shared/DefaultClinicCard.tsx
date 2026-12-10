import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clinicsApi } from '../../api/clinics'
import { organisationApi } from '../../api/organisation'
import { Card, CardHeader } from '../ui/Card'
import { Select } from '../ui/Select'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'

/**
 * The organisation's default clinic. Staff who aren't assigned to a clinic (e.g. a Business Owner) check in
 * here; with no default set, the first clinic in the list is used instead.
 */
export function DefaultClinicCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient()
  const { toast } = useToast()

  const { data: clinics = [] } = useQuery({ queryKey: ['clinics'], queryFn: () => clinicsApi.list() })
  const { data: defaultClinicId = null } = useQuery({
    queryKey: ['organisation', 'default-clinic'],
    queryFn: organisationApi.getDefaultClinicId,
  })

  const saveMut = useMutation({
    mutationFn: (clinicId: string) =>
      organisationApi.update(clinicId ? { defaultClinicId: clinicId } : { clearDefaultClinic: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['organisation'] })
      toast('Default clinic saved', 'success')
    },
    onError: err => toast(getApiError(err, 'Could not save the default clinic'), 'error'),
  })

  return (
    <Card>
      <CardHeader
        title="Default Clinic"
        subtitle="Where staff without an assigned clinic check in. If none is set, the first clinic in the list is used"
      />
      <Select
        label="Clinic"
        value={defaultClinicId ?? ''}
        onChange={e => saveMut.mutate(e.target.value)}
        disabled={!canEdit || saveMut.isPending}
        options={[{ value: '', label: 'None (first clinic in the list)' }, ...clinics.map(c => ({ value: c.id, label: c.name }))]}
      />
    </Card>
  )
}
