import { useState } from 'react'
import { Navigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { format, subDays } from 'date-fns'
import { HeartHandshake, Users, Home, Clapperboard, MessageSquare } from 'lucide-react'
import { analyticsApi } from '../api/analytics'
import { useAuth } from '../contexts/AuthContext'
import { Card, StatCard } from '../components/ui/Card'
import { DateInput } from '../components/ui/DateInput'
import { EmptyState } from '../components/ui/EmptyState'
import { PageLoader } from '../components/ui/Spinner'
import { formatDateTimeStr } from '../lib/format'
import { ROUTES } from '../lib/routes'
import { colors, border, styles } from '../theme'

const COLUMNS = [
  'Case', 'Parents', 'Home plan assigned', 'Home plan completed',
  'Practice logged by parent', 'Media shared', 'Session feedback', 'Concerns raised', 'Review meeting feedback', 'Last parent activity',
]

/** A count that links to the place on the case page where those interactions can be seen. */
function countLink(patientId: string, n: number, tab: string) {
  if (n === 0) return n
  return (
    <Link to={`${ROUTES.patient(patientId)}${tab ? `?tab=${tab}` : ''}`}
      className="font-semibold hover:underline" style={{ color: colors.accent }}
      title="View on the case page">{n}</Link>
  )
}

export default function ParentParticipationPage() {
  const { user, activeRole } = useAuth()
  const today = format(new Date(), 'yyyy-MM-dd')
  const [from, setFrom] = useState(format(subDays(new Date(), 29), 'yyyy-MM-dd'))
  const [to, setTo] = useState(today)

  const isOwner = (activeRole ?? user?.role) === 'BUSINESS_OWNER'

  const { data, isLoading } = useQuery({
    queryKey: ['parent-participation', from, to],
    queryFn: () => analyticsApi.parentParticipation(from, to),
    enabled: isOwner && !!from && !!to && from <= to,
  })

  if (!isOwner) return <Navigate to={ROUTES.dashboard} replace />

  const t = data?.totals

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-lg md:text-xl font-bold" style={{ color: colors.text.heading }}>Parent Participation</h1>
        <p className="text-sm mt-0.5" style={{ color: colors.text.muted }}>
          How involved parents are in their child's therapy — home plan follow-through, practice logged, media and feedback shared
        </p>
      </div>

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <DateInput label="From" value={from} max={to || today} onChange={v => setFrom(v)} />
          <DateInput label="To" value={to} min={from} max={today} onChange={v => setTo(v)} />
        </div>
        {from > to && <p className="form-error mt-2">"From" cannot be after "To"</p>}
      </Card>

      {isLoading && <PageLoader />}

      {t && data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard icon={<Users size={20} />} label={`Cases with parent activity (of ${t.activeCases})`} value={t.casesWithParentActivity} color="teal" />
            <StatCard icon={<Home size={20} />} label={`Home plan completed (of ${t.activitiesAssigned} assigned)`} value={t.activitiesCompleted} color="blue" />
            <StatCard icon={<Clapperboard size={20} />} label="Media shared by parents" value={t.mediaShared} color="purple" />
            <StatCard icon={<MessageSquare size={20} />} label="Session feedback messages" value={t.sessionFeedback} color="teal" />
          </div>

          {data.rows.length === 0 ? (
            <EmptyState icon={<HeartHandshake size={32} />} title="No parent participation"
              description="Parents appear here once they log home activities, share media, raise concerns or give feedback in this period." />
          ) : (
            <div className="overflow-x-auto rounded-2xl" style={styles.card}>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: border.card }}>
                    {COLUMNS.map((c, i) => (
                      <th key={c} className={`px-4 py-3 text-xs font-semibold uppercase tracking-wide ${i < 2 || i === 9 ? 'text-left' : 'text-right'}`}
                        style={{ color: colors.text.muted }}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map(r => (
                    <tr key={r.patientId} className="border-b" style={{ borderColor: border.divider }}>
                      <td className="px-4 py-3 font-medium">
                        <Link to={ROUTES.patient(r.patientId)} style={{ color: colors.text.primary }}>{r.patientName}</Link>
                      </td>
                      <td className="px-4 py-3" style={{ color: colors.text.muted }}>
                        {r.parentNames.length ? r.parentNames.join(', ') : 'No parent linked'}
                      </td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{r.activitiesAssigned}</td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{countLink(r.patientId, r.activitiesCompleted, 'activities')}</td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{countLink(r.patientId, r.parentActivityLogs, 'activities')}</td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{countLink(r.patientId, r.mediaShared, 'media-notes')}</td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{countLink(r.patientId, r.sessionFeedback, 'therapy')}</td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{countLink(r.patientId, r.concernsRaised, '')}</td>
                      <td className="px-4 py-3 text-right" style={{ color: colors.text.primary }}>{countLink(r.patientId, r.reviewMeetingFeedback, 'therapy')}</td>
                      <td className="px-4 py-3 whitespace-nowrap" style={{ color: colors.text.muted }}>
                        {r.lastParentActivityAt ? formatDateTimeStr(r.lastParentActivityAt) : 'No activity'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
