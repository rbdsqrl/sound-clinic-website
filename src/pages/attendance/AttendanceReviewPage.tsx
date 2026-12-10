import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { XCircle, ArrowLeft } from 'lucide-react'
import { CheckInReviewPanel } from './CheckInReview'
import { attendanceApi } from '../../api/attendance'
import { Card } from '../../components/ui/Card'
import { PageLoader } from '../../components/ui/Spinner'
import { EmptyState } from '../../components/ui/EmptyState'
import { formatTime } from '../../lib/format'
import { ROUTES } from '../../lib/routes'
import { colors } from '../../theme'

/** Where the "Review & Verify Check-In" button in the unverified check-in email lands. */
export default function AttendanceReviewPage() {
  const { id = '' } = useParams()
  const { data: r, isLoading, isError } = useQuery({
    queryKey: ['attendance', 'review', id],
    queryFn: () => attendanceApi.getOne(id),
    enabled: !!id,
  })

  if (isLoading) return <PageLoader />
  if (isError || !r) {
    return (
      <EmptyState icon={<XCircle size={22} />} title="Check-in not found"
        description="This record doesn’t exist, or you don’t have permission to review it. Only the Business Owner can review check-ins." />
    )
  }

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

        <div className="mt-4"><CheckInReviewPanel record={r} /></div>
      </Card>
    </div>
  )
}
