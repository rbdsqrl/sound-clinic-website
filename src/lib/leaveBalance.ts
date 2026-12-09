import { formatDateStr } from './format'
import type { LeaveBalance, LeaveValidity } from '../types'

export const VALIDITY_LABEL: Record<LeaveValidity, string> = {
  CYCLE_END: 'Expire at the end of the leave year',
  CARRY_OVER: 'Carry over to the next leave year',
  CUSTOM_CYCLE: 'Expire after a custom period (own cycle)',
}

/** One line on when a balance runs out: "Expires 31 Mar 2027", "Cycle ends 30 Jun 2026 — then renews", or that it carries over. */
export function expiryLabel(b: LeaveBalance): string | null {
  if (b.allocated === null) return null                       // no limit, nothing to expire
  if (b.validity === 'CARRY_OVER') {
    return b.carriedOver > 0 ? `Includes ${b.carriedOver} carried over · unused days carry over again` : 'Unused days carry over to the next year'
  }
  if (!b.expiresOn) return null
  return b.validity === 'CUSTOM_CYCLE'
    ? `Cycle ends ${formatDateStr(b.expiresOn)} — then renews`
    : `Expires ${formatDateStr(b.expiresOn)}`
}
