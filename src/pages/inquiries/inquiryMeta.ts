import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { InquiryLostReason, InquiryResponse } from '../../types'

export const LOST_REASON_LABEL: Record<InquiryLostReason | 'UNSPECIFIED', string> = {
  PRICE:          'Price',
  LOCATION:       'Location',
  WENT_ELSEWHERE: 'Went elsewhere',
  NOT_INTERESTED: 'Not interested',
  NO_RESPONSE:    'No response',
  OTHER:          'Other',
  UNSPECIFIED:    'Not recorded',
}

export const LOST_REASONS = (Object.keys(LOST_REASON_LABEL) as (InquiryLostReason | 'UNSPECIFIED')[])
  .filter((r): r is InquiryLostReason => r !== 'UNSPECIFIED')

/** Inquiries still being worked — the same set the daily reminder email covers. */
export const OPEN_STATUSES = ['NEW', 'ATTEMPTED_CONTACT', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'VISITED']

export function isOpen(inq: Pick<InquiryResponse, 'status'>): boolean {
  return OPEN_STATUSES.includes(inq.status)
}

export function isLostStatus(status: string): boolean {
  return status === 'DROPPED' || status === 'DISCONTINUED'
}

/** How a follow-up date reads today: overdue / due today / upcoming. Null when none is set or the inquiry is closed. */
export function followUpInfo(inq: Pick<InquiryResponse, 'followUpDate' | 'status'>):
  { label: string; palette: 'red' | 'yellow' | 'slate' } | null {
  if (!inq.followUpDate || !isOpen(inq)) return null
  const days = differenceInCalendarDays(new Date(), parseISO(inq.followUpDate))
  if (days > 0) return { label: `Follow-up overdue ${days}d`, palette: 'red' }
  if (days === 0) return { label: 'Follow-up today', palette: 'yellow' }
  return { label: `Follow-up ${format(parseISO(inq.followUpDate), 'd MMM, yyyy')}`, palette: 'slate' }
}
