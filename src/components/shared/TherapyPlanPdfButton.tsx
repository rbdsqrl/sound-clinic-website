import { useState } from 'react'
import { Download } from 'lucide-react'
import { enrollmentsApi } from '../../api/enrollments'
import { saveBlob } from '../../lib/fileActions'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { colors, surface } from '../../theme'

/** Downloads the therapy's plan (schedule, IEP goals, home activities) as a PDF, regenerated on every click. */
export function TherapyPlanPdfButton({ enrollmentId }: { enrollmentId: string }) {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  const download = async () => {
    setBusy(true)
    try {
      await saveBlob('therapy-plan.pdf', await enrollmentsApi.planPdf(enrollmentId))
    } catch (err) {
      toast(getApiError(err, 'Could not generate the plan PDF'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={download}
      disabled={busy}
      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors disabled:opacity-60"
      style={{ color: colors.text.muted, background: surface.filterStrip }}
      onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = colors.accent}
      onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = colors.text.muted}
    >
      <Download size={12} /> {busy ? 'Preparing…' : 'Plan PDF'}
    </button>
  )
}
