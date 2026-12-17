import client from './client'
import type {
  ApiResponse,
  EnrollmentResponse,
  CreateEnrollmentRequest,
  AvailableTherapistResponse,
  SchedulePreview,
  AvailableTherapistsQuery,
  EnrollmentCareStatus,
  DayOfWeek,
  RenewEnrollmentRequest,
  ProgramStatus,
  RenewalDue,
  RenewalOutcome,
} from '../types'

export const enrollmentsApi = {
  /** A simple PDF plan for one therapy — schedule, IEP goals and home activities, built fresh each time. */
  planPdf: (enrollmentId: string) =>
    client.get<Blob>(`/enrollments/${enrollmentId}/plan-pdf`, { responseType: 'blob' }).then(r => r.data),

  /** List enrollments for a patient */
  listForPatient: (patientId: string) =>
    client.get<ApiResponse<EnrollmentResponse[]>>('/enrollments', {
      params: { patientId },
    }).then(r => r.data.data),

  /** Find therapists available for the given slot */
  getAvailableTherapists: (params: AvailableTherapistsQuery) =>
    client.get<ApiResponse<AvailableTherapistResponse[]>>('/enrollments/available-therapists', {
      params,
    }).then(r => r.data.data),

  /** How many sessions a schedule produces (holidays, weekly offs and weekdays applied) — give `sessions` or `endDate`. */
  schedulePreview: (params: { startDate: string; sessionDays: DayOfWeek[]; sessions?: number; endDate?: string }) =>
    client.get<ApiResponse<SchedulePreview>>('/enrollments/schedule-preview', {
      params: { ...params, sessionDays: params.sessionDays.join(',') },
    }).then(r => r.data.data),

  /** Create an enrollment (CLINIC_HEAD / BUSINESS_OWNER) */
  create: (data: CreateEnrollmentRequest) =>
    client.post<ApiResponse<EnrollmentResponse>>('/enrollments', data).then(r => r.data.data),

  /** Hand an ongoing plan to a different therapist (CLINIC_HEAD / BUSINESS_OWNER) */
  changeTherapist: (id: string, therapistId: string, reason?: string) =>
    client
      .patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/therapist`, { therapistId, reason })
      .then(r => r.data.data),

  /** Edit an ongoing plan's schedule — new start time and/or weekday pattern and/or therapist,
   *  effective from a chosen date. Sessions before that date are untouched; sessions on/after
   *  it are re-dated onto the new pattern, keeping the same session numbers/count. */
  updateSchedule: (id: string, data: {
    effectiveDate: string
    startTime?: string
    sessionDays?: DayOfWeek[]
    therapistId?: string
    reason?: string
  }) =>
    client
      .patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/schedule`, data)
      .then(r => r.data.data),

  /** Renew a program — add more sessions to the same plan, optionally with a payment (admin roles).
   *  Reopens a program that was marked completed. */
  renew: (id: string, data: RenewEnrollmentRequest) =>
    client.post<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/renew`, data).then(r => r.data.data),

  /** Set the program's status — Active, Renewal Due or Completed/Discontinued (admin roles). The last stops
   *  the renewal reminder emails. */
  setProgramStatus: (id: string, status: ProgramStatus) =>
    client.patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/program-status`, { status }).then(r => r.data.data),

  /** Programs in their last week that still need a decision (admin roles) */
  renewalsDue: () =>
    client.get<ApiResponse<RenewalDue[]>>('/enrollments/renewals-due').then(r => r.data.data),

  /** Decide a program in its last week — Completed, Discontinued or Needs Renewal (admin roles). Takes it off the list. */
  setRenewalOutcome: (id: string, outcome: RenewalOutcome) =>
    client.post<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/renewal-outcome`, { outcome }).then(r => r.data.data),

  /** Cancel an enrollment */
  cancel: (id: string) =>
    client.patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/cancel`).then(r => r.data.data),

  /**
   * Set the clinical-health signal on an active enrollment (assigned therapist or admin-tier
   * roles). The manual* fields are only honoured when careStatus is PROGRAM_COMPLETED and the
   * caller is admin-tier — they fill in the discharge success criteria that would otherwise
   * never arrive on a program force-completed this way.
   */
  updateCareStatus: (id: string, careStatus: EnrollmentCareStatus, opts?: {
    note?: string
    manualGoalMasteryPct?: number
    manualParentSatisfactionPct?: number
    therapistSignedOff?: boolean
  }) =>
    client
      .patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/care-status`, { careStatus, ...opts })
      .then(r => r.data.data),

  /** Assigned therapist confirms the program's goals were met — only once care status is Review or Program Completed */
  therapistSignoff: (id: string, notes?: string) =>
    client
      .patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/therapist-signoff`, { notes })
      .then(r => r.data.data),

  /**
   * Undo a "Mark as Completed" override — back to ACTIVE/ON_TRACK, clears the manual success-
   * criteria overrides, and restores exactly the sessions that override auto-cancelled. Only
   * for a program force-completed that way, not one closed by a patient discharge.
   */
  reactivate: (id: string) =>
    client
      .patch<ApiResponse<EnrollmentResponse>>(`/enrollments/${id}/reactivate`)
      .then(r => r.data.data),
}
