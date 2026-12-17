import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { endOfDay, format, isAfter, parseISO, startOfDay } from 'date-fns'
import { useAuth } from '../contexts/AuthContext'
import { hasRole } from '../types'
import { inquiriesApi } from '../api/inquiries'
import { therapySessionsApi } from '../api/therapySessions'

const STALE_MS = 2 * 60 * 1000

/** Today's slim session rows — the same key and call as the dashboard's Today's Sessions card. */
export function todaySessionsQuery(todayKey: string) {
  return {
    queryKey: ['therapy-sessions-cal', 'summary', todayKey] as const,
    queryFn: () => therapySessionsApi.summary(todayKey, todayKey),
    staleTime: STALE_MS,
  }
}

/** Inquiry appointments assigned to the caller today — shared by the dashboard card and the calendar badge. */
export function todayInquiryAppointmentsQuery(todayKey: string) {
  return {
    // Under 'inquiries' so the existing invalidations after an inquiry changes refresh it too.
    queryKey: ['inquiries', 'my-appointments', todayKey] as const,
    queryFn: () => {
      const now = new Date()
      return inquiriesApi.myAppointments(startOfDay(now).toISOString(), endOfDay(now).toISOString())
    },
    staleTime: STALE_MS,
  }
}

/**
 * Count of today's calendar events still ahead: scheduled sessions plus the caller's own inquiry
 * appointments. It reads the dashboard's own queries (same keys), so on the dashboard it costs no extra
 * calls; elsewhere each is fetched once and cached. Leaves are not counted.
 */
export function useCalendarBadge(): number {
  const { user } = useAuth()
  const canSeeInquiries = !!user && (
    hasRole(user, 'BUSINESS_OWNER') || hasRole(user, 'CLINIC_HEAD') || hasRole(user, 'OFFICE_ADMIN')
  )
  const canSeeSessions = !!user && !hasRole(user, 'PARENT') && !hasRole(user, 'PATIENT')
  const todayKey = format(new Date(), 'yyyy-MM-dd')

  const { data: sessions = [] } = useQuery({
    ...todaySessionsQuery(todayKey), enabled: canSeeSessions, refetchOnWindowFocus: false,
  })
  const { data: appointments = [] } = useQuery({
    ...todayInquiryAppointmentsQuery(todayKey), enabled: canSeeInquiries, refetchOnWindowFocus: false,
  })

  // Events drop off the count as the day goes on — that only needs the clock, not the network.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 60 * 1000)
    return () => clearInterval(id)
  }, [])

  return useMemo(() => {
    const now = new Date()
    const nowTimeStr = format(now, 'HH:mm:ss')
    let count = 0
    for (const a of appointments) {
      if (a.appointmentDate && isAfter(parseISO(a.appointmentDate), now)) count++
    }
    for (const s of sessions) {
      if (s.sessionDate === todayKey && s.status === 'SCHEDULED' && s.startTime > nowTimeStr) count++
    }
    return count
  }, [appointments, sessions, todayKey, tick])
}
