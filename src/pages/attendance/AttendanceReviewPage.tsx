import { useParams, Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, XCircle, MapPin, ArrowLeft, ShieldCheck } from 'lucide-react'
import { attendanceApi } from '../../api/attendance'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { PageLoader } from '../../components/ui/Spinner'
import { EmptyState } from '../../components/ui/EmptyState'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { formatTime } from '../../lib/format'
import { ROUTES } from '../../lib/routes'
import { colors, border, successAlpha, dangerAlpha, warningAlpha } from '../../theme'

/** Where the "Review & Verify Check-In" button in the unverified check-in email lands. */
export default function AttendanceReviewPage() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const { toast } = useToast()

  const { data: r, isLoading, isError } = useQuery({
    queryKey: ['attendance', 'review', id],
    queryFn: () => attendanceApi.getOne(id),
    enabled: !!id,
  })

  const mut = useMutation({
    mutationFn: (approved: boolean) => attendanceApi.reviewOverride(id, approved),
    onSuccess: (updated) => {
      qc.setQueryData(['attendance', 'review', id], updated)
      qc.invalidateQueries({ queryKey: ['attendance'] })
      toast(updated.overrideApproved ? 'Check-in marked as verified' : 'Check-in rejected', 'success')
    },
    onError: err => toast(getApiError(err, 'Could not save your review'), 'error'),
  })

  if (isLoading) return <PageLoader />
  if (isError || !r) {
    return (
      <EmptyState icon={<XCircle size={22} />} title="Check-in not found"
        description="This record doesn’t exist, or you don’t have permission to review it. Only the Business Owner can review check-ins." />
    )
  }

  const hasLoc = r.checkInLatitude != null && r.checkInLongitude != null
  const lat = r.checkInLatitude ?? 0, lon = r.checkInLongitude ?? 0
  const d = 0.004
  const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}`
  const reviewed = r.overrideApproved !== null && r.overrideApproved !== undefined
  const dist = r.checkInDistanceMeters
  const distLabel = dist == null ? null : dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to={ROUTES.workforce} className="inline-flex items-center gap-1 text-sm" style={{ color: colors.text.muted }}>
        <ArrowLeft size={14} /> Workforce
      </Link>

      <Card>
        <h1 className="text-lg font-semibold" style={{ color: colors.text.heading }}>
          Review check-in — {r.userFirstName} {r.userLastName}
        </h1>
        <p className="text-sm mt-1" style={{ color: colors.text.muted }}>
          {new Date(r.attendanceDate + 'T00:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          {' · '}{formatTime(r.checkInTime)}{' · '}{r.clinicName}
        </p>

        <div className="mt-4 rounded-xl px-4 py-3 text-sm"
          style={{ background: dangerAlpha(0.06), border: `1px solid ${dangerAlpha(0.2)}`, color: colors.text.primary }}>
          <p className="font-semibold" style={{ color: colors.status.error }}>Why the face check failed</p>
          <p className="mt-1">{r.faceFailureReason ?? 'The face did not match the registered face.'}</p>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: colors.text.dim }}>Photo taken at check-in</p>
            {r.faceFailureImage ? (
              <img src={r.faceFailureImage} alt="Face captured at check-in" className="w-full rounded-xl object-cover"
                style={{ border: `1px solid ${border.divider}` }} />
            ) : (
              <p className="text-sm" style={{ color: colors.text.dim }}>No photo was captured.</p>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: colors.text.dim }}>Where they checked in</p>
            {hasLoc ? (
              <>
                <iframe title="Check-in location" src={mapSrc} className="w-full rounded-xl"
                  style={{ height: 180, border: `1px solid ${border.divider}` }} loading="lazy" />
                <a href={`https://www.google.com/maps?q=${lat},${lon}`} target="_blank" rel="noopener noreferrer"
                  className="mt-2 flex items-center gap-1 text-xs"
                  style={{ color: r.geoVerified ? colors.accent : colors.status.warning }}>
                  <MapPin size={12} />
                  {distLabel ? `${distLabel} from ${r.clinicName}` : 'Open in maps'}
                  {!r.geoVerified && ' · outside the geo-fence'}
                </a>
              </>
            ) : (
              <p className="text-sm" style={{ color: colors.status.warning }}>Location was not captured.</p>
            )}
          </div>
        </div>

        <div className="mt-6 pt-4" style={{ borderTop: `1px solid ${border.divider}` }}>
          {reviewed ? (
            <div className="flex items-center gap-2 rounded-xl px-4 py-3 text-sm"
              style={r.overrideApproved
                ? { background: successAlpha(0.1), color: colors.status.success }
                : { background: warningAlpha(0.1), color: colors.status.warning }}>
              {r.overrideApproved ? <ShieldCheck size={16} /> : <XCircle size={16} />}
              {r.overrideApproved ? 'Verified check-in' : 'Rejected'}
              {r.overrideReviewedByName ? ` by ${r.overrideReviewedByName}` : ''}
            </div>
          ) : (
            <>
              <p className="text-sm mb-3" style={{ color: colors.text.muted }}>
                If the photo shows {r.userFirstName} and the location is right, confirm to mark this as a verified check-in.
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button onClick={() => mut.mutate(true)} loading={mut.isPending && mut.variables === true} disabled={mut.isPending}>
                  <CheckCircle size={15} /> Confirm — mark as verified
                </Button>
                <Button variant="secondary" onClick={() => mut.mutate(false)}
                  loading={mut.isPending && mut.variables === false} disabled={mut.isPending}>
                  <XCircle size={15} /> Reject
                </Button>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}
