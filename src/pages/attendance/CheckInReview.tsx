import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, XCircle, MapPin, ShieldCheck } from 'lucide-react'
import { attendanceApi } from '../../api/attendance'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { colors, border, successAlpha, dangerAlpha, warningAlpha } from '../../theme'
import type { AttendanceResponse } from '../../types'

/** Does this record have something a manager should look at (or has it been looked at)? */
export const needsReview = (r: AttendanceResponse) =>
  !!r.checkInTime && (!r.geoVerified || !r.faceVerified || r.overrideApproved !== null && r.overrideApproved !== undefined)

const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)

/**
 * What a manager needs to decide on an unverified check-in — why it failed, the photo taken, where the person was — and the
 * buttons to confirm it as verified or reject it. Used on the email's review page and inside the attendance edit dialog.
 */
export function CheckInReviewPanel({ record, onChange }: { record: AttendanceResponse; onChange?: (r: AttendanceResponse) => void }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [r, setR] = useState(record)

  const mut = useMutation({
    mutationFn: (approved: boolean) => attendanceApi.reviewOverride(r.id, approved),
    onSuccess: (updated) => {
      setR(updated); onChange?.(updated)
      qc.invalidateQueries({ queryKey: ['attendance'] })
      toast(updated.overrideApproved ? 'Check-in marked as verified' : 'Check-in rejected', 'success')
    },
    onError: err => toast(getApiError(err, 'Could not save your review'), 'error'),
  })

  const reviewed = r.overrideApproved !== null && r.overrideApproved !== undefined
  const hasLoc = r.checkInLatitude != null && r.checkInLongitude != null
  const lat = r.checkInLatitude ?? 0, lon = r.checkInLongitude ?? 0
  const d = 0.004
  const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}`

  const problems: string[] = []
  if (!r.faceVerified) problems.push(r.faceFailureReason ?? 'The face was not verified.')
  if (!r.geoVerified) {
    problems.push(hasLoc
      ? `Checked in outside the geo-fence${r.checkInDistanceMeters != null ? ` — ${metres(r.checkInDistanceMeters)} from ${r.clinicName}` : ''}.`
      : 'Checked in outside the geo-fence — location was not captured.')
  }
  // Once approved the flags are true, but what was wrong at the time is still worth showing.
  if (r.faceFailureReason && r.faceVerified) problems.push(r.faceFailureReason)

  return (
    <div className="space-y-4">
      {problems.length > 0 && (
        <div className="rounded-xl px-4 py-3 text-sm"
          style={{ background: dangerAlpha(0.06), border: `1px solid ${dangerAlpha(0.2)}`, color: colors.text.primary }}>
          <p className="font-semibold" style={{ color: colors.status.error }}>Why this check-in is unverified</p>
          <ul className="mt-1 list-disc pl-4 space-y-0.5">{problems.map(p => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: colors.text.dim }}>Photo taken at check-in</p>
          {r.faceFailureImage ? (
            <img src={r.faceFailureImage} alt="Face captured at check-in" className="w-full rounded-xl object-cover"
              style={{ border: `1px solid ${border.divider}` }} />
          ) : (
            <p className="text-sm" style={{ color: colors.text.dim }}>
              {r.faceVerified && !r.faceFailureReason ? 'The face matched, so no photo was kept.' : 'No photo was captured.'}
            </p>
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
                style={{ color: colors.accent }}>
                <MapPin size={12} />
                {r.checkInDistanceMeters != null ? `${metres(r.checkInDistanceMeters)} from ${r.clinicName}` : 'Open in maps'}
              </a>
            </>
          ) : (
            <p className="text-sm" style={{ color: colors.status.warning }}>Location was not captured.</p>
          )}
        </div>
      </div>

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
        <div>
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
        </div>
      )}
    </div>
  )
}
