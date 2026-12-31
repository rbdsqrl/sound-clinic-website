// ── Enums ──────────────────────────────────────────────────────────────────────
export type Role = 'CLINIC_HEAD' | 'BUSINESS_OWNER' | 'THERAPIST' | 'PATIENT' | 'PARENT' | 'OFFICE_ADMIN'
export type Gender = 'MALE' | 'FEMALE' | 'OTHER'
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'CANCELLED'
export type InquiryStatus =
  | 'NEW'
  | 'ATTEMPTED_CONTACT'
  | 'CONTACTED'
  | 'CONSULTATION_SCHEDULED'
  | 'VISITED'
  | 'CONVERTED'
  | 'DISCONTINUED'
  | 'DROPPED'
export type PreferredTime = 'MORNING' | 'AFTERNOON' | 'EVENING'

/** How an inquiry reached the clinic. */
export type InquirySource = 'WEBSITE' | 'WALK_IN' | 'PHONE'
export type PatientStage =
  | 'INQUIRY_CONVERTED'
  | 'PRE_ASSESSMENT'
  | 'ASSESSMENT_DONE'
  | 'ENROLLMENT'
  | 'ENROLLED'
  | 'THERAPY_ACTIVE'
  | 'DISCHARGED'

// ── Inquiry ────────────────────────────────────────────────────────────────────
export type InquiryLostReason = 'PRICE' | 'LOCATION' | 'WENT_ELSEWHERE' | 'NOT_INTERESTED' | 'NO_RESPONSE' | 'OTHER'

export interface InquiryResponse {
  id: string
  orgId: string | null
  name: string
  email: string | null
  phone: string
  reason: string | null
  preferredTime: PreferredTime | null
  source: InquirySource
  status: InquiryStatus
  adminNotes: string | null
  appointmentDate: string | null
  appointmentNotes: string | null
  assignedTo: string | null
  /** yyyy-MM-dd */
  followUpDate: string | null
  lostReason: InquiryLostReason | null
  createdAt: string
  updatedAt: string
  /** When it was converted, discontinued or dropped — null while open. */
  closedAt?: string | null
  /** Newest activity-timeline entry — sent by the list endpoint only. */
  lastActivityAt?: string | null
}

export interface CreateInquiryRequest {
  name: string
  email?: string
  phone: string
  reason?: string
  preferredTime?: PreferredTime
  orgId?: string
}

/** An inquiry entered by staff — a walk-in, or a call taken by hand. */
export interface CreateManualInquiryRequest {
  name: string
  phone: string
  email?: string
  reason?: string
  preferredTime?: PreferredTime
  /** Where it starts in the pipeline. Defaults to VISITED for a walk-in. */
  status?: 'NEW' | 'CONTACTED' | 'VISITED'
  /** How they reached the clinic. WEBSITE is rejected by the API. */
  source?: Exclude<InquirySource, 'WEBSITE'>
  /** Who handles it; the API defaults to the person adding it. */
  assignedTo?: string
}

export interface UpdateInquiryRequest {
  status?: InquiryStatus
  adminNotes?: string
  appointmentDate?: string        // ISO string — set appointment
  appointmentNotes?: string
  clearAppointment?: boolean      // explicitly clear appointment
  // contact details (blank email clears it)
  name?: string
  phone?: string
  email?: string
  reason?: string
  preferredTime?: PreferredTime
  assignedTo?: string
  clearAssignee?: boolean
  followUpDate?: string           // yyyy-MM-dd
  clearFollowUp?: boolean
  lostReason?: InquiryLostReason
}

export interface InquiryAssignee {
  id: string
  firstName: string
  lastName: string
  role: Role
}

/** Other inquiries / accounts sharing this inquiry's phone number or email. */
export interface InquiryMatchesResponse {
  inquiries: { id: string; name: string; status: InquiryStatus; createdAt: string; matchedOn: string }[]
  accounts: {
    userId: string; name: string; role: string; matchedOn: string
    patients: { id: string; name: string }[]
  }[]
}

export type InquiryLogType =
  | 'CALL'
  | 'EMAIL'
  | 'WHATSAPP'
  | 'NOTE'
  | 'APPOINTMENT_SCHEDULED'
  | 'APPOINTMENT_CANCELLED'
  | 'STATUS_CHANGED'
  | 'CONVERTED'

export interface InquiryLogResponse {
  id: string
  inquiryId: string
  logType: InquiryLogType
  notes: string | null
  createdBy: string | null
  createdByName: string | null
  createdAt: string
}

export interface CreateInquiryLogRequest {
  logType: InquiryLogType
  notes?: string
}

export interface ConvertInquiryRequest {
  firstName: string
  lastName: string
  clinicId: string
  linkedUserEmail?: string
  linkedUserFirstName?: string
  linkedUserLastName?: string
  linkedUserRole?: 'PARENT' | 'PATIENT'
}

export interface ConvertInquiryResponse {
  patientId: string
  patientName: string
  linkedUserInviteLink?: string | null
  /** Set when a linked parent/patient was requested but couldn't be created — the case itself still succeeded. */
  linkedUserError?: string | null
}

export interface InquiryAnalyticsResponse {
  totalCount: number
  convertedCount: number
  conversionRate: number          // e.g. 23.5 (%)
  avgResponseTimeHours: number | null
  overdueCount: number
  readyToConvertCount: number
  countByStatus: Partial<Record<InquiryStatus, number>>
  bySource: InquirySourceBreakdown[]
  /** Why dropped / discontinued inquiries were lost: reason → count (UNSPECIFIED when not recorded) */
  lostReasons: Record<string, number>
}

/** Per-channel volume and conversion — a walk-in converts very differently from a web lead. */
export interface InquirySourceBreakdown {
  source: InquirySource
  count: number
  convertedCount: number
  conversionRate: number
}

export type InquiryActionOutcome =
  | 'NO_ANSWER'
  | 'SPOKE_NO_PROGRESS'
  | 'APPOINTMENT_BOOKED'
  | 'REMINDER_SENT'
  | 'VISITED'
  | 'NO_SHOW'
  | 'CANCELLED'
  | 'SCHEDULE_FOLLOWUP'
  | 'DROPPED'
  | 'REOPEN'

export interface NextActionRequest {
  outcome: InquiryActionOutcome
  notes?: string
  appointmentDate?: string    // ISO — required for APPOINTMENT_BOOKED / SCHEDULE_FOLLOWUP
  appointmentNotes?: string
  lostReason?: InquiryLostReason  // recorded when the outcome drops the inquiry
}

// ── Auth ───────────────────────────────────────────────────────────────────────
export interface UserResponse {
  id: string
  orgId: string
  clinicId: string | null
  email: string
  firstName: string
  lastName: string
  phone: string | null
  dateOfBirth: string | null
  gender: Gender | null
  role: Role
  /** "Custom Role" — shown in place of the role name wherever set. */
  customRole?: string | null
  additionalRoles: Role[]
  isActive: boolean
  faceEnrolled: boolean
  /** The model the enrolled face was made with; absent when none is enrolled. */
  faceModel?: FaceModel | null
  createdAt: string
}

/** Name + role only — what an assignee picker needs, readable by any staff member. */
export interface AssignableUser {
  id: string
  firstName: string
  lastName: string
  role: Role
  customRole?: string | null
}

export interface StaffMemberResponse {
  id: string
  orgId: string
  clinicId: string | null
  email: string
  firstName: string
  lastName: string
  phone: string | null
  dateOfBirth: string | null
  gender: Gender | null
  role: Role
  customRole?: string | null
  additionalRoles: Role[]
  isActive: boolean
  faceEnrolled: boolean
  faceModel?: FaceModel | null
  caseCount: number
  createdAt: string
}

// ── Member Profile ────────────────────────────────────────────────────────────

export interface MemberProfileResponse {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  role: Role
  additionalRoles: Role[]
  isActive: boolean
  clinicId: string | null
  clinicName: string | null
  qualification: string | null
  specialization: string | null
  languages: LanguageResponse[]
  caseCount: number
  createdAt: string
}

export interface UpdateMemberProfileRequest {
  phone?: string
  clinicId?: string
  qualification?: string
  specialization?: string
  languageIds?: string[]
  /** BUSINESS_OWNER only; staff roles only (not PARENT/PATIENT); cannot be one's own role. */
  role?: Role
}

/** All roles this user holds (primary + additional). */
export function allRoles(user: UserResponse): Role[] {
  return [user.role, ...user.additionalRoles.filter(r => r !== user.role)]
}

export function hasRole(user: UserResponse, role: Role): boolean {
  return user.role === role || user.additionalRoles.includes(role)
}

export interface LoginRequest {
  /** Either the account's email address or its phone number — the backend tells them apart. */
  identifier: string
  password: string
}

export interface LoginResponse {
  accessToken: string
  refreshToken: string
  expiresIn: number
  user: UserResponse
}

export interface ForgotPasswordRequest {
  email: string
}

export interface ResetPasswordRequest {
  token: string
  password: string
  confirmPassword: string
}

export interface ResetTokenPreviewResponse {
  maskedEmail: string
}

export interface RegisterRequest {
  orgName: string
  slug: string
  firstName: string
  lastName: string
  email: string
  password: string
}

// ── Organisation ───────────────────────────────────────────────────────────────
export type AiProvider = 'ANTHROPIC' | 'OPENAI' | 'GEMINI'

export interface OrganisationResponse {
  id: string
  name: string
  slug: string
  contactEmail: string | null
  contactPhone: string | null
  address: string | null
  logoUrl: string | null
  timezone: string
  isActive: boolean
  aiProvider: AiProvider | null
  aiKeyConfigured: boolean
  /** Days autoscheduling (therapy sessions, review meetings) skips every week. Ad-hoc sessions are unaffected. */
  weeklyOffDays: DayOfWeek[]
  /** Geo-fence for a Business Owner's attendance check-in — verified against the org's own
   *  address rather than any single clinic, since they aren't tied to one. */
  latitude: number | null
  longitude: number | null
  geoFenceRadiusMeters: number | null
  /** Clinic used for check-in when a user has no assigned clinic; null → first clinic in the list. */
  defaultClinicId: string | null
  /** The fixed daily Review Session grid, sorted, "HH:mm:ss" — see ReviewSlotResponse. */
  reviewSlotTimes: string[]
  createdAt: string
}

export interface UpdateOrganisationRequest {
  name?: string
  contactEmail?: string
  contactPhone?: string
  address?: string
  logoUrl?: string
  timezone?: string
  aiProvider?: AiProvider
  /** Write-only. Omit to leave the stored key unchanged; pass '' to clear it. */
  aiApiKey?: string
  /** Omit to leave unchanged; pass [] to clear all weekly off days. */
  weeklyOffDays?: DayOfWeek[]
  latitude?: number
  longitude?: number
  geoFenceRadiusMeters?: number
  /** Omit to leave unchanged; must be a clinic in this organisation. */
  defaultClinicId?: string
  /** True removes the default clinic. */
  clearDefaultClinic?: boolean
  /** Full replacement of the Review Session daily grid. Omit to leave unchanged; must not be empty. */
  reviewSlotTimes?: string[]
}

// ── Clinic ─────────────────────────────────────────────────────────────────────
export interface ClinicResponse {
  id: string
  orgId: string
  name: string
  address: string | null
  phone: string | null
  email: string | null
  timezone: string
  latitude: number | null
  longitude: number | null
  geoFenceRadiusMeters: number | null
  isActive: boolean
  createdAt: string
}

export interface CreateClinicRequest {
  name: string
  address?: string
  phone?: string
  email?: string
  timezone?: string
  latitude?: number
  longitude?: number
  geoFenceRadiusMeters?: number
}

// ── Patient ────────────────────────────────────────────────────────────────────
export interface ConditionSummary {
  id: string
  name: string
  diagnosedAt: string | null
  notes: string | null
}

export interface ParentSummary {
  id: string
  firstName: string
  lastName: string
  email: string
}

export interface TherapistSummary {
  id: string
  firstName: string
  lastName: string
  assignedAt: string
}

export interface TherapySummary {
  id: string
  name: string
}

export interface PatientResponse {
  id: string
  orgId: string
  clinicId: string
  firstName: string
  lastName: string
  dateOfBirth: string | null
  gender: Gender | null
  notes: string | null
  stage: PatientStage
  isActive: boolean
  createdAt: string
  conditions: ConditionSummary[]
  parents: ParentSummary[]
  therapists: TherapistSummary[]
  therapies: TherapySummary[]
}

export interface CreatePatientRequest {
  clinicId: string
  firstName: string
  lastName: string
  dateOfBirth?: string
  gender?: Gender
  notes?: string
}

export interface UpcomingBirthdayResponse {
  id: string
  firstName: string
  lastName: string
  dateOfBirth: string
  daysUntil: number
}

export interface AddConditionRequest {
  conditionId: string
  diagnosedAt?: string
  notes?: string
}

export interface LinkParentRequest {
  parentId: string
}

export interface InviteParentRequest {
  email: string
}

export interface InviteParentResponse {
  inviteLink: string | null
  existingUser: { id: string; firstName: string; lastName: string; role: Role; customRole?: string | null } | null
}

export interface AssignTherapistRequest {
  therapistId: string
}

// ── Invitation ─────────────────────────────────────────────────────────────────
export interface InviteRequest {
  email: string
  role: Role
  clinicId?: string
}

export interface InviteResponse {
  id: string
  email: string
  role: Role
  status: InvitationStatus
  expiresAt: string
  createdAt: string
  acceptLink?: string
  clinicName?: string
}

export interface AcceptInviteRequest {
  token: string
  firstName: string
  lastName: string
  password: string
}

export interface InvitePreviewResponse {
  email: string
  role: Role
  orgName: string
}

// ── Condition ──────────────────────────────────────────────────────────────────
export interface ConditionResponse {
  id: string
  name: string
  description: string | null
}

// ── Appointments ───────────────────────────────────────────────────────────────
export type AppointmentStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED'

/** ISO day-of-week names Java uses (DayOfWeek.name()) */
export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY'

export interface SlotResponse {
  id: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  clinicId: string
  clinicName: string
  dayOfWeek: DayOfWeek
  startTime: string   // "HH:mm:ss"
  endTime: string     // "HH:mm:ss"
  slotDurationMinutes: number
}

export interface CreateSlotRequest {
  therapistId: string
  clinicId: string
  dayOfWeek: DayOfWeek
  startTime: string   // "HH:mm"
  endTime: string     // "HH:mm"
  slotDurationMinutes: number
}

export interface AppointmentResponse {
  id: string
  patientId: string
  patientFirstName: string
  patientLastName: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  clinicId: string
  clinicName: string
  appointmentDate: string   // "YYYY-MM-DD"
  startTime: string         // "HH:mm:ss"
  endTime: string           // "HH:mm:ss"
  status: AppointmentStatus
  notes: string | null
  bookedBy: string
  createdAt: string
}

export interface BookAppointmentRequest {
  patientId: string
  therapistId: string
  appointmentDate: string   // "YYYY-MM-DD"
  startTime: string         // "HH:mm"
  notes?: string
}

export interface UpdateAppointmentStatusRequest {
  status: AppointmentStatus
}

// ── Leave ──────────────────────────────────────────────────────────────────────
export type LeaveType   = 'FULL_DAY'
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface LeaveResponse {
  id: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  leaveDate: string        // "YYYY-MM-DD" — start of the range
  endDate: string          // "YYYY-MM-DD" — inclusive end; equal to leaveDate for a single day
  leaveType: LeaveType
  reason: string | null
  status: LeaveStatus
  reviewedBy: string | null
  reviewedByFirstName: string | null
  reviewedByLastName: string | null
  reviewedAt: string | null
  createdAt: string
  /** The leave category this counts against — null for legacy leaves or when no categories are set up. */
  categoryId?: string | null
  categoryName?: string | null
  /** Working days the leave covers (weekly off days and public holidays excluded). */
  workingDays?: number | null
}

export interface CreateLeaveRequest {
  leaveDate: string        // "YYYY-MM-DD" — start date
  /** Inclusive end of the range — omit (or set equal to leaveDate) for a single-day leave. */
  endDate?: string
  reason?: string
  /** Required when the organisation has leave categories. */
  categoryId?: string
}

/** A kind of leave (Casual, Sick…) with an optional yearly allowance. */
export interface LeaveCategory {
  id: string
  name: string
  /** Days per leave year each person gets by default; null = no limit. */
  annualDays: number | null
  active: boolean
  /** Per-role rules for the admin view — empty for anyone else. */
  roleRules: LeaveRoleRule[]
  /** What happens to unused days — expire with the leave year, carry over, or renew on the type's own cycle. */
  validity: LeaveValidity
  /** CUSTOM_CYCLE only: months per cycle. */
  cycleMonths: number | null
}

export type LeaveValidity = 'CYCLE_END' | 'CARRY_OVER' | 'CUSTOM_CYCLE'

/** Whether a role can use a leave category, and the role's own working days per year (null = the category default). */
export interface LeaveRoleRule {
  role: Role
  enabled: boolean
  annualDays: number | null
}

/** One category's position for one person in a leave year. */
export interface LeaveBalance {
  categoryId: string
  categoryName: string
  /** Days available this year; null = no limit. */
  allocated: number | null
  /** Working days of approved leave. */
  used: number
  /** Working days awaiting approval. */
  pending: number
  /** allocated − used − pending; null when there is no limit. */
  remaining: number | null
  /** True when this person's own allocation overrides the category default. */
  custom: boolean
  validity: LeaveValidity
  /** The leave year (or custom cycle) these figures are for. */
  periodStart: string
  periodEnd: string
  /** The day unused days lapse; null for a type that carries over. */
  expiresOn: string | null
  /** Days rolled in from earlier years (already part of `allocated`). */
  carriedOver: number
}

export interface MyLeaveBalances {
  year: number
  yearStart: string
  yearEnd: string
  balances: LeaveBalance[]
}

export interface PersonLeaveBalances {
  userId: string
  name: string
  role: string
  customRole?: string | null
  balances: LeaveBalance[]
  pendingRequests: number
  approvedRequests: number
  rejectedRequests: number
}

export interface LeaveBalancesResponse {
  year: number
  yearStart: string
  yearEnd: string
  people: PersonLeaveBalances[]
}

export interface ReviewLeaveRequest {
  status: 'APPROVED' | 'REJECTED'
}

// ── Enrollments ────────────────────────────────────────────────────────────────
export type EnrollmentStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
export type EnrollmentCareStatus = 'ON_TRACK' | 'NEEDS_ATTENTION' | 'REVIEW' | 'PROGRAM_COMPLETED'

/** Admin-managed lifecycle label — Completed/Discontinued stops the renewal reminder emails. */
export type ProgramStatus = 'ACTIVE' | 'RENEWAL_DUE' | 'COMPLETED_DISCONTINUED'

export interface EnrollmentResponse {
  id: string
  subscriptionId: string
  patientId: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  programName: string
  sessionDurationMinutes: number
  startDate: string        // "YYYY-MM-DD"
  endDate: string | null   // "YYYY-MM-DD" — last day of the plan
  dayOfWeek: DayOfWeek
  /** Weekdays sessions may land on. Empty — no restriction, every day is a candidate. */
  sessionDays: DayOfWeek[]
  startTime: string        // "HH:mm:ss"
  status: EnrollmentStatus
  /** True until the linked subscription's payment is recorded in full — sessions are real and
   *  scheduled, just locked from completion/notes/reschedule-request until then. */
  awaitingPayment: boolean
  careStatus: EnrollmentCareStatus
  careStatusNote: string | null
  therapistSignedOff: boolean
  therapistSignoffNotes: string | null
  sessionsCompleted: number
  totalSessions: number
  /** The calendar month ("YYYY-MM") the program is in now, with that month's own counts — what every
   *  screen quotes instead of a running total across renewals. */
  currentMonth: string
  currentMonthCompleted: number
  currentMonthTotal: number
  programStatus: ProgramStatus
  createdAt: string
  /** Set only when this enrollment was closed by a patient discharge — null on a program that
   *  was force-completed via the care-status override, which is the only case "Reactivate" applies to. */
  dischargedInRecordId: string | null
  /** Date of the program's last session still on the calendar (cancelled and extra sessions excluded). */
  lastSessionDate: string | null
  /** The program's runs — the original and each renewal — with their own dates; empty with no sessions. */
  runs: EnrollmentRun[]
}

// ── Enrollment Concerns ──────────────────────────────────────────────────────
export type ConcernStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'

export interface ConcernResponse {
  id: string
  enrollmentId: string
  programName: string
  patientId: string
  patientFirstName: string
  patientLastName: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  raisedBy: string
  raisedAt: string
  description: string
  status: ConcernStatus
  acknowledgedBy: string | null
  acknowledgedByFirstName: string | null
  acknowledgedByLastName: string | null
  acknowledgedAt: string | null
  resolutionNotes: string | null
  resolvedBy: string | null
  resolvedByFirstName: string | null
  resolvedByLastName: string | null
  resolvedAt: string | null
}

/** Recurring review-meeting schedule, set up alongside a therapy plan. */
export interface ReviewScheduleRequest {
  startTime: string             // "HH:mm"
  durationMinutes: number
  intervalWeeks: number         // defaults to a fortnightly rhythm
  firstMeetingDate?: string     // "YYYY-MM-DD"
  endDate?: string              // "YYYY-MM-DD"
  /** Clinic Head(s) to invite in place of the therapist — required by the direct scheduling flow. */
  participantIds?: string[]
}

export interface CreateEnrollmentRequest {
  subscriptionId: string
  patientId: string
  therapistId: string
  sessionDurationMinutes: number
  startDate: string        // "YYYY-MM-DD"
  startTime: string        // "HH:mm"
  endDate?: string         // "YYYY-MM-DD" — defaults to the last generated session
  /** Weekdays sessions may land on. Omit/empty — every day is a candidate (holidays and the
   *  org's weekly off days are still skipped either way). */
  sessionDays?: DayOfWeek[]
  reviewSchedule?: ReviewScheduleRequest   // omit for no review meetings
}

export type ReviewMeetingStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED'

export interface ReviewMeetingResponse {
  id: string
  orgId: string
  enrollmentId: string
  patientId: string
  patientName: string
  therapistId: string
  therapistName: string
  meetingNumber: number
  meetingDate: string      // "YYYY-MM-DD"
  startTime: string        // "HH:mm:ss"
  endTime: string          // "HH:mm:ss"
  status: ReviewMeetingStatus

  // Withheld until the viewer has submitted their own side — see the backend's enrich()
  communicationRating: number | null  // 1-5 stars
  progressRatingPct: number | null    // 0-100
  parentComments: string | null
  parentFeedbackAt: string | null

  /** Admin-only (Clinic Head, also editable by Business Owner) — never sent to the Therapist
   *  or Parent, including an Admin viewer who is themselves the treating therapist here. */
  clinicHeadRemarks: string | null
  clinicHeadRemarksAt: string | null
  clinicHeadRemarksByName: string | null

  cancelledReason: string | null
  /** Every parent linked to the patient plus the Clinic Head(s) invited. */
  participants: MeetingParticipant[]
  createdAt: string
}

export interface CreateReviewMeetingRequest {
  enrollmentId: string
  meetingDate: string      // "YYYY-MM-DD"
  startTime: string        // "HH:mm"
  durationMinutes: number
  /** Clinic Head(s) to invite in place of the therapist — required. */
  participantIds: string[]
}

export interface RescheduleReviewRequest {
  meetingDate: string
  startTime: string
  durationMinutes?: number
}

export interface UpdateReviewParticipantsRequest {
  participantIds: string[]
}

/** One of the Review Session grid times offered for a specific date + Clinic Head(s). */
export interface ReviewSlotResponse {
  time: string              // "HH:mm:ss"
  available: boolean
  /** Which of the requested Clinic Head(s) already have a review session overlapping this slot — empty if available. */
  busyClinicHeadNames: string[]
}

/** A Clinic Head's effective Review Session grid — their own override if set, else the org default. */
export interface ClinicHeadSlotTimesResponse {
  clinicHeadId: string
  times: string[]           // "HH:mm:ss", sorted
  usingOrgDefault: boolean
}

export interface ParentFeedbackRequest {
  communicationRating: number   // 1–5
  progressRatingPct: number     // 0–100
  comments?: string
}

export interface ClinicHeadRemarksRequest {
  remarks: string
}

// ── Therapist Reassignments ─────────────────────────────────────────────────

export type ReassignmentType = 'PERMANENT' | 'TEMPORARY'
export type ReassignmentStatus = 'ACTIVE' | 'REVERTED' | 'CANCELLED'

export interface ReassignmentCaseSummary {
  patientId: string
  patientName: string
  enrollmentId: string | null
}

export interface ReassignmentResponse {
  id: string
  fromTherapistId: string
  fromTherapistName: string
  toTherapistId: string
  toTherapistName: string
  type: ReassignmentType
  startDate: string           // "YYYY-MM-DD"
  endDate: string | null      // "YYYY-MM-DD" — null for PERMANENT
  status: ReassignmentStatus
  reason: string | null
  createdAt: string
  revertedAt: string | null
  cases: ReassignmentCaseSummary[]
}

export interface CreateReassignmentRequest {
  fromTherapistId: string
  toTherapistId: string
  patientIds: string[]
  type: ReassignmentType
  startDate?: string          // "YYYY-MM-DD" — defaults to today
  endDate?: string            // "YYYY-MM-DD" — required when type is TEMPORARY
  reason?: string
}

export interface AvailableTherapistResponse {
  userId: string
  firstName: string
  lastName: string
  clinicId: string
  clinicName: string
}

export interface AvailableTherapistsQuery {
  startTime: string        // "HH:mm"
  durationMinutes: number
  startDate: string        // "YYYY-MM-DD"
}

// ── Therapy Sessions ───────────────────────────────────────────────────────────
export type TherapySessionStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | 'PENDING_RESCHEDULE' | 'CANCELLATION_REQUESTED'
export type RescheduleReason = 'THERAPIST_LEAVE' | 'PUBLIC_HOLIDAY' | 'PARENT_REQUEST'

/** The caller's ended-but-unmarked sessions: the full total plus as many rows as were asked for. */
export interface OverdueNotesResponse {
  count: number
  sessions: TherapySessionSummary[]
}

/** Slim session row from GET /therapy-sessions/summary — enough to draw a list row. Open the
 *  full TherapySessionResponse with therapySessionsApi.get(id) when one is clicked. */
export interface TherapySessionSummary {
  id: string
  enrollmentId: string
  patientId: string
  patientFirstName: string
  patientLastName: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  programName: string
  sessionDate: string
  startTime: string
  endTime: string
  status: TherapySessionStatus
}

export interface TherapySessionResponse {
  id: string
  enrollmentId: string
  patientId: string
  patientFirstName: string
  patientLastName: string
  therapistId: string
  therapistFirstName: string
  therapistLastName: string
  programName: string
  sessionNumber: number
  totalSessions: number
  sessionDate: string      // "YYYY-MM-DD"
  startTime: string        // "HH:mm:ss"
  endTime: string          // "HH:mm:ss"
  status: TherapySessionStatus
  notes: string | null
  feedback: string | null
  progressReport: string | null
  performanceScore: number | null  // 1–5
  completedAt: string | null
  rescheduleReason: RescheduleReason | null
  /** Set alongside rescheduleReason === 'THERAPIST_LEAVE' — the approved leave's date range
   *  that caused this session to need rescheduling. Null for every other reason. */
  rescheduleLeaveStartDate: string | null
  rescheduleLeaveEndDate: string | null
  /** True once a parent has asked for this session to be moved. Never resets. */
  parentRescheduleRequested: boolean
  /** Booked by hand from the calendar rather than generated with the plan. */
  adHoc: boolean
  /** False when it is an extra, on top of the sessions the family paid for. */
  countsTowardPlan: boolean
  /** True when an extra session still has to be paid for. */
  requiresPayment: boolean
  /** True when this session was auto-cancelled by marking its patient's case inactive — the
   *  calendar hides these rather than showing a cancelled chip for every session an inactive
   *  case would otherwise have had. */
  cancelledByCaseInactive: boolean
  cancelledWithProgram: boolean
  /** True until the plan's subscription is paid in full — session is real and scheduled, just
   *  locked from completion/notes/reschedule-request until then. Status stays SCHEDULED
   *  throughout; this flag alone drives the "Payment pending" badge/lock. */
  awaitingPayment: boolean
  /** Who raised the open cancellation / reschedule request, and their role — null when none is open. */
  requestedByName?: string | null
  requestedByRole?: Role | null
  /** Why a cancellation was requested — null on requests raised before a reason was required. */
  cancellationReason?: string | null
}

export interface UpdateSessionStatusRequest {
  status: TherapySessionStatus
  notes?: string
}

export interface UpdateSessionNotesRequest {
  feedback?: string
  progressReport?: string
  notes?: string
  performanceScore?: number  // 1–5
}

/** One entry in a session's Activity Log — marked completed, cancelled, rescheduled, a score
 *  given, notes saved or edited. `legacy` entries predate the log and only know the value the
 *  notes held *before* an edit (so `to` is null). */
export interface SessionActivityResponse {
  id: string
  actorId: string | null
  actorName: string
  type: string
  summary: string
  changes: { field: string; from: string | null; to: string | null }[]
  legacy: boolean
  createdAt: string
}

/** One entry in a member's, parent's or case's Activity Log (Business Owner only). */
export interface AuditLogEntryResponse {
  id: string
  actorId: string | null
  actorName: string
  type: string
  summary: string
  changes: { field: string; from: string | null; to: string | null }[]
  createdAt: string
}

/** One prior version of a session's notes, captured right before an edit overwrote it. */
export interface SessionNotesHistoryResponse {
  id: string
  sessionId: string
  changedBy: string
  changedByName: string
  changedAt: string
  previousFeedback: string | null
  previousProgressReport: string | null
  previousNotes: string | null
  previousPerformanceScore: number | null
}

// ── Program session-feedback checklist ──────────────────────────────────────

export type FeedbackQuestionType = 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TEXT'

export interface ProgramFeedbackOption {
  id: string
  optionText: string
}

export interface ProgramFeedbackQuestion {
  id: string
  questionText: string
  questionType: FeedbackQuestionType
  options: ProgramFeedbackOption[]
}

export interface ProgramFeedbackQuestionInput {
  questionText: string
  questionType: FeedbackQuestionType
  options: string[]
}

export interface UpdateProgramFeedbackTemplateRequest {
  questions: ProgramFeedbackQuestionInput[]
}

export interface SessionFeedbackAnswer {
  questionId: string
  selectedOptionIds: string[]
  textAnswer: string | null
}

export interface SessionFeedbackResponse {
  template: ProgramFeedbackQuestion[]
  answers: SessionFeedbackAnswer[]
  checklistNotes: string | null
}

export interface SessionFeedbackAnswerInput {
  questionId: string
  selectedOptionIds: string[]
  textAnswer?: string
}

export interface UpdateSessionFeedbackRequest {
  answers: SessionFeedbackAnswerInput[]
  checklistNotes?: string
}

export interface CreateAdHocSessionRequest {
  enrollmentId: string
  sessionDate: string   // "YYYY-MM-DD"
  startTime: string     // "HH:mm"
  endTime: string       // "HH:mm"
  therapistId?: string
  /** True consumes one of the sessions the family paid for; false adds it as an extra. */
  countsTowardPlan: boolean
  /** Whether an extra session is chargeable. Ignored when countsTowardPlan is true. */
  requiresPayment?: boolean
  notes?: string
}

export interface RescheduleSessionRequest {
  newDate?: string           // "YYYY-MM-DD"
  newStartTime?: string      // "HH:mm" — session keeps its length
  substituteTherapistId?: string
  /** Included in the email sent to the family and the therapist. */
  reason?: string
}

export interface SessionAttachmentResponse {
  id: string
  sessionId: string
  therapistId: string
  fileName: string
  fileUrl: string
  contentType: string | null
  fileSizeBytes: number
  createdAt: string
}

// ── Shared Media (videos/notes between parents and the care team) ───────────────
export type SharedMediaDirection = 'PARENT_TO_CLINIC' | 'CLINIC_TO_PARENT'

export type MemberDocumentCategory =
  | 'IDENTITY_PROOF' | 'QUALIFICATION' | 'CERTIFICATION' | 'EMPLOYMENT_CONTRACT'
  | 'OFFER_LETTER' | 'JOINING_DETAILS' | 'INDUCTION' | 'OTHER'

/** A file kept on a staff member's record. `fileUrl` is a short-lived download link. */
export interface MemberDocumentResponse {
  id: string
  memberId: string
  category: MemberDocumentCategory
  title: string
  fileName: string
  fileUrl: string
  contentType: string | null
  fileSizeBytes: number | null
  notes: string | null
  uploadedById: string
  uploadedByName: string
  createdAt: string
}

// ── Goal video evidence ─────────────────────────────────────────────────────

export type EvidenceKind = 'VIDEO' | 'CANNOT_UPLOAD'

export type EvidenceReason =
  | 'DEVICE_PROBLEM' | 'POOR_NETWORK' | 'STORAGE_FULL' | 'FILE_TOO_LARGE'
  | 'APP_ERROR' | 'CHILD_UNWELL_OR_UNCOOPERATIVE' | 'NO_CONSENT' | 'OTHER'

/** The organisation's goal video evidence rules. 0 videos required = evidence is optional. */
export interface EvidenceSettings {
  videosRequired: number
  maxVideoMb: number
  maxVideoSeconds: number
}

export interface EvidenceResponse {
  id: string
  patientId: string
  planId: string | null
  goalId: string | null
  sessionId: string | null
  kind: EvidenceKind
  /** "IEP Plan - Goal" for goal evidence; a generic label for ad hoc evidence. */
  title: string
  planTitle: string | null
  goalTitle: string | null
  fileName: string | null
  fileUrl: string | null
  contentType: string | null
  fileSizeBytes: number | null
  durationSeconds: number | null
  reasonCode: EvidenceReason | null
  reasonText: string | null
  note: string | null
  therapistId: string
  therapistName: string
  createdAt: string
}

export interface EvidenceAnalyticsRow {
  therapistId: string
  therapistName: string
  goalsCompleted: number
  goalsWithVideo: number
  goalsCannotUpload: number
  goalsWithoutEvidence: number
  compliancePct: number | null
  videosUploaded: number
  cannotUploadRecords: number
  reasons: { reason: EvidenceReason; count: number }[]
}

export interface EvidenceMonthCell {
  month: string   // "2026-09"
  goalsCompleted: number
  goalsWithVideo: number
  goalsCannotUpload: number
  goalsWithoutEvidence: number
}

export interface EvidenceMonthlyResponse {
  videosRequired: number
  months: string[]
  rows: { therapistId: string; therapistName: string; months: EvidenceMonthCell[] }[]
}

export interface EvidenceChildRow {
  patientId: string
  patientName: string
  therapies: string[]
  activeGoals: number
  goalsCompleted: number
  goalsWithVideo: number
  goalsCannotUpload: number
  goalsWithoutEvidence: number
  videosUploaded: number
  sessionsCompleted: number
}

export interface EvidenceByChildResponse {
  videosRequired: number
  rows: EvidenceChildRow[]
}

export interface EvidenceAnalyticsResponse {
  videosRequired: number
  rows: EvidenceAnalyticsRow[]
}

export interface SharedMediaResponse {
  id: string
  patientId: string
  direction: SharedMediaDirection
  fileName: string | null
  fileUrl: string | null
  contentType: string | null
  fileSizeBytes: number | null
  note: string | null
  uploadedById: string
  uploadedByName: string
  uploadedByRole: Role | null
  uploadedByCustomRole?: string | null
  createdAt: string
  /** When the intended recipient first opened it — null while unread. */
  readAt?: string | null
  readById?: string | null
  readByName?: string | null
  /** Only on dashboard inbox rows, where posts from several children are listed together. */
  patientName?: string | null
  /** Set when this post replies to another — the original's author and a short preview. */
  replyToId?: string | null
  replyToAuthor?: string | null
  replyToSnippet?: string | null
  /** The post it replied to has since been deleted. */
  replyToDeleted?: boolean
}

export interface SharedMediaInboxResponse {
  unreadCount: number
  items: SharedMediaResponse[]
}

// ── Subscriptions ──────────────────────────────────────────────────────────────
export type SubscriptionPaymentStatus = 'PENDING' | 'PARTIAL' | 'PAID'
export type SubscriptionStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED'

export interface SubscriptionResponse {
  id: string
  patientId: string
  programId: string
  programName: string
  numSessions: number
  perSessionCost: number
  discountPercent: number
  amountPaid: number
  totalAmount: number
  paymentStatus: SubscriptionPaymentStatus
  status: SubscriptionStatus
  paymentNotes: string | null
  notes: string | null
  createdAt: string
  /** Set when an admin agreed a total for the whole plan (an ad hoc discount) — totalAmount is then this figure. */
  totalOverride?: number | null
  /** Start date and weekdays chosen when the program was created — null on plans made before they were asked up front. */
  plannedStartDate?: string | null
  plannedSessionDays?: DayOfWeek[] | null
}

/** How many sessions a schedule produces, from `GET /enrollments/schedule-preview`. */
export interface SchedulePreview {
  sessionCount: number
  firstDate: string | null
  lastDate: string | null
}

export interface CreateSubscriptionRequest {
  patientId: string
  programId: string
  numSessions: number
  notes?: string
  /** Overrides the program's own per-session price for this one case. Omit to use the
   *  program's price (with tax) as before — the program itself is never changed. */
  perSessionCost?: number
  /** The start date and weekdays chosen up front, kept so the enrollment step starts from them. */
  plannedStartDate?: string
  plannedSessionDays?: DayOfWeek[]
}

export interface UpdatePaymentRequest {
  discountPercent: number
  amountPaid: number
  paymentNotes?: string
}

export type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER'

/** One payment taken against a plan — a negative amount is a correction to the running total. */
export interface EnrollmentRun {
  /** 1 = the original run, 2 = the first renewal, … */
  number: number
  startDate: string
  endDate: string
  sessionCount: number
}

export interface SubscriptionPaymentResponse {
  id: string
  subscriptionId: string
  amount: number
  paidOn: string
  mode: PaymentMode | null
  note: string | null
  recordedById: string | null
  recordedByName: string | null
  createdAt: string
  /** The program run (first to last session date) this payment was made for — null when unknown. */
  periodStart: string | null
  periodEnd: string | null
}

export interface AddPaymentRequest {
  amount: number
  paidOn?: string
  mode?: PaymentMode
  note?: string
}

export interface RenewEnrollmentRequest {
  additionalSessions: number
  /** First date the new sessions may land on — omit to continue after the last session. */
  startDate?: string
  /** The total for the whole plan after renewing — set lower than usual to give an ad hoc discount. */
  planTotal?: number
  payment?: AddPaymentRequest
}

// ── Programs ───────────────────────────────────────────────────────────────────
export interface ProgramResponse {
  id: string
  orgId: string
  name: string
  description: string | null
  perSessionCost: number
  taxId: string | null
  taxName: string | null
  taxRate: number | null
  priceIncludesTax: boolean
  totalCost: number
  isActive: boolean
  createdAt: string
}

export interface CreateProgramRequest {
  name: string
  description?: string
  perSessionCost: number
  taxId?: string
  priceIncludesTax?: boolean
}

export interface UpdateProgramRequest {
  name?: string
  description?: string
  perSessionCost?: number
  taxId?: string
  priceIncludesTax?: boolean
  removeTax?: boolean
  isActive?: boolean
}

// ── Taxes ──────────────────────────────────────────────────────────────────────
export interface TaxResponse {
  id: string
  orgId: string
  name: string
  rate: number
  isActive: boolean
  createdAt: string
}

// ── Tasks ──────────────────────────────────────────────────────────────────────
export type TaskStatus   = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH'

export interface TaskAssignee {
  id: string
  firstName: string
  lastName: string
}

export interface TaskResponse {
  id: string
  orgId: string
  title: string
  description: string | null
  assignees: TaskAssignee[]
  assignedBy: string
  assignedByFirstName: string
  assignedByLastName: string
  dueDate: string | null      // "YYYY-MM-DD"
  priority: TaskPriority
  status: TaskStatus
  commentCount: number
  attachmentCount: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
  /** The repeating series this task belongs to — null for a one-off task. */
  recurrenceId?: string | null
  recurrence?: TaskRecurrence | null
}

/** DAILY = every day · WEEKLY = chosen weekdays · MONTHLY_DATE = chosen dates of the month · MONTHLY_WEEKDAY = e.g. the 1st and 3rd Wednesday. */
export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY_DATE' | 'MONTHLY_WEEKDAY'

export interface TaskRecurrence {
  frequency: RecurrenceFrequency
  weekdays: DayOfWeek[]
  monthDays: number[]
  /** 1–4, or -1 for the last. */
  weekPositions: number[]
  endDate?: string | null
  /** False once the series was stopped or reached its end date. */
  active: boolean
}

export interface RecurrenceRequest {
  frequency: RecurrenceFrequency
  weekdays?: DayOfWeek[]
  monthDays?: number[]
  weekPositions?: number[]
  endDate?: string
}

export type TaskLogType =
  | 'STATUS_CHANGED'
  | 'PRIORITY_CHANGED'
  | 'ASSIGNEE_CHANGED'
  | 'ATTACHMENT_ADDED'
  | 'ATTACHMENT_DELETED'
  | 'NAME_CHANGED'
  | 'DESCRIPTION_CHANGED'

export interface TaskLogResponse {
  id: string
  taskId: string
  logType: TaskLogType
  actorId: string
  actorName: string
  details: string
  createdAt: string
}

export interface CreateTaskRequest {
  title: string
  description?: string
  assignedTo: string[]        // array of user IDs
  dueDate?: string            // "YYYY-MM-DD" — the first occurrence when `recurrence` is set
  priority?: TaskPriority
  recurrence?: RecurrenceRequest
}

export interface UpdateTaskRequest {
  title?: string
  description?: string
  assignedTo?: string[]
  dueDate?: string
  priority?: TaskPriority
}

export interface UpdateTaskStatusRequest {
  status: TaskStatus
}

export interface TaskCommentResponse {
  id: string
  taskId: string
  authorId: string
  authorFirstName: string
  authorLastName: string
  body: string
  createdAt: string
}

export interface TaskAttachmentResponse {
  id: string
  taskId: string
  uploadedBy: string
  uploadedByFirstName: string
  uploadedByLastName: string
  fileName: string
  fileUrl: string
  contentType: string | null
  fileSizeBytes: number
  createdAt: string
}

// ── Feed ───────────────────────────────────────────────────────────────────────
export interface FeedPostImageResponse {
  id: string
  postId: string
  fileName: string
  fileUrl: string
  contentType: string | null
  fileSizeBytes: number | null
  orderIndex: number
  createdAt: string
}

export type FeedPostType = 'POST' | 'MOM'

export interface FeedPostRecipient {
  id: string
  firstName: string
  lastName: string
}

export interface FeedPostResponse {
  id: string
  orgId: string
  authorId: string
  authorFirstName: string
  authorLastName: string
  authorRole: Role
  authorCustomRole?: string | null
  title: string
  body: string | null
  type: FeedPostType
  /** Named recipients — empty means visible to everyone in the org. */
  recipients: FeedPostRecipient[]
  /** Staff who attended the meeting — only meaningful when type is MOM. */
  attendees: FeedPostRecipient[]
  createdAt: string
  updatedAt: string
  likeCount: number
  likedByMe: boolean
  viewCount: number
  commentCount: number
  images: FeedPostImageResponse[]
}

export interface CreateFeedPostRequest {
  title: string
  body?: string
  /** Defaults to POST when omitted. */
  type?: FeedPostType
  /** Omit or leave empty for "everyone in the org". Ignored when type is MOM. */
  recipientIds?: string[]
  /** Staff who attended the meeting — only meaningful when type is MOM. */
  attendeeIds?: string[]
}

export interface UpdateFeedPostRequest {
  title?: string
  body?: string
  attendeeIds?: string[]
  /** Omit to leave the audience unchanged; pass an empty array to clear it back to "everyone". */
  recipientIds?: string[]
}

export interface FeedCommentResponse {
  id: string
  postId: string
  authorId: string
  authorFirstName: string
  authorLastName: string
  body: string
  createdAt: string
}

// ── Public Holidays ────────────────────────────────────────────────────────────
export interface PublicHolidayResponse {
  id: string
  orgId: string
  holidayDate: string    // "YYYY-MM-DD"
  name: string
  sessionsAffected: number
}

export interface CreatePublicHolidayRequest {
  holidayDate: string    // "YYYY-MM-DD"
  name: string
}

// ── Org Calendar Blocks ──────────────────────────────────────────────────────────
// An org-wide recurring calendar block (e.g. "Lunch Break") — shown on every user's calendar
// automatically. Unlike a Meeting it has no participant list; unlike a Public Holiday it does
// not block session/review-meeting autoscheduling.
export interface OrgCalendarBlockResponse {
  id: string
  title: string
  startTime: string      // "HH:mm:ss"
  endTime: string         // "HH:mm:ss"
  daysOfWeek: DayOfWeek[]
  startDate: string       // "YYYY-MM-DD"
  endDate: string | null  // null = ongoing indefinitely
}

export interface CreateOrgCalendarBlockRequest {
  title: string
  startTime: string       // "HH:mm"
  endTime: string         // "HH:mm"
  daysOfWeek: DayOfWeek[]
  startDate: string       // "YYYY-MM-DD"
  endDate?: string | null // null/omitted = ongoing indefinitely
}

// ── Attendance ─────────────────────────────────────────────────────────────────
export type AttendanceStatus = 'CHECKED_IN' | 'CHECKED_OUT'

export interface AttendanceResponse {
  id: string
  userId: string
  userFirstName: string
  userLastName: string
  /** Null when the check-in was at the organisation's own location. */
  clinicId: string | null
  /** The clinic's name — or the organisation's, when `atOrganisation`. */
  clinicName: string
  atOrganisation: boolean
  attendanceDate: string     // "YYYY-MM-DD"
  checkInTime: string | null
  checkOutTime: string | null
  geoVerified: boolean
  faceVerified: boolean
  /** How far the submitted face was from the enrolled one (smaller = closer); null when no face was checked. */
  faceDistance?: number | null
  faceOverride: boolean
  /** Why the face check failed at check-in; null unless it failed. */
  faceFailureReason?: string | null
  /** JPEG data URL of the face captured when the check failed; null unless it failed. */
  faceFailureImage?: string | null
  overrideApproved: boolean | null
  overrideReviewedByName: string | null
  overrideReviewedAt: string | null
  status: AttendanceStatus
  createdAt: string
  /** Where the employee was when they checked in — null when location wasn't available. */
  checkInLatitude: number | null
  checkInLongitude: number | null
  /** Metres from the check-in point to the clinic (or organisation) it was made at — null when either has no coordinates. */
  checkInDistanceMeters: number | null
  /** True once the Business Owner has corrected this record's login / logout time by hand. */
  manuallyEdited: boolean
}

/** One manual correction of an attendance record, from its edit history. */
export interface AttendanceEditEntry {
  id: string
  editedById: string | null
  editedByName: string | null
  /** e.g. "Business Owner". */
  editedByRole?: string | null
  editedByEmail?: string | null
  editedAt: string
  note: string | null
  changes: { field: string; from: string; to: string }[]
}

export interface EditAttendanceTimesRequest {
  checkInTime: string          // ISO instant
  /** Null = the employee has not logged out. */
  checkOutTime: string | null
  note?: string
}

export interface CheckInRequest {
  /** Required unless `atOrganisation`. */
  clinicId?: string
  /** Check in at the organisation's own location instead of a clinic — Business Owner only. */
  atOrganisation?: boolean
  latitude?: number
  longitude?: number
  faceDescriptor?: number[]
  /** Which model produced `faceDescriptor` — must match how the person registered. */
  faceModel?: FaceModel
  forceCheckIn?: boolean
  /** JPEG data URL of the captured face — the server keeps it only if the face doesn't match. */
  faceImage?: string
  /** What the camera struggled with during the scan — kept only if the face doesn't match. */
  faceIssues?: string[]
}

export interface CheckOutRequest {
  latitude?: number
  longitude?: number
  faceDescriptor?: number[]
}

export interface EnrollFaceRequest {
  /** Several samples of the face captured over a few seconds — matching uses the closest of them. */
  faceDescriptors: number[][]
  faceModel?: FaceModel
}

export interface VerifyAttendanceRequest {
  latitude?: number
  longitude?: number
  faceDescriptor?: number[]
  faceModel?: FaceModel
}

/** The model that turned a face into numbers. dlib = the original face-api.js net; sface = OpenCV's SFace. */
export type FaceModel = 'dlib' | 'sface'

/** Live "how far am I" preview computed right after the browser reports a location —
 *  before an actual check-in/verify is submitted. `referenceType` is CLINIC for most
 *  roles, ORGANISATION for a Business Owner (verified against the org's own address). */
/** Whether a captured face matches the enrolled one — a preview before check-in; nothing is recorded. */
export interface FaceCheckResponse {
  matched: boolean
  enrolled: boolean
  /** Distance to the closest enrolled sample (smaller = closer); absent when there was nothing to compare. */
  distance?: number | null
}

export interface GeoCheckResponse {
  verified: boolean
  /** Null when the reference location has no latitude/longitude configured. */
  distanceMeters: number | null
  radiusMeters: number | null
  referenceLabel: string
  referenceType: 'CLINIC' | 'ORGANISATION'
}

// ── IEP ───────────────────────────────────────────────────────────────────────

export type IEPGoalDomain =
  | 'AUDITORY' | 'SPEECH' | 'LANGUAGE' | 'SENSORY'
  | 'MOTOR' | 'SOCIAL' | 'COGNITIVE' | 'LITERACY' | 'ADAPTIVE'
  /** An organisation-defined domain — the name is in the goal's customDomain. */
  | 'CUSTOM'

export type IEPGoalStatus =
  | 'IN_PROGRESS' | 'COMPLETED' | 'ON_HOLD' | 'PENDING_APPROVAL' | 'APPROVED'

export type IEPPlanStatus = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED'

export interface IEPGoalResponse {
  id: string
  planId: string
  title: string
  goalStatement: string | null
  domain: IEPGoalDomain
  /** The domain's name when domain is CUSTOM. */
  customDomain?: string | null
  baseline: string | null
  targetCriteria: string | null
  targetDate: string | null
  status: IEPGoalStatus
  progressTag: string | null
  assignedTherapistId: string | null
  therapistName: string | null
  progressCount: number
  /** Trials passed ÷ trials attempted on the most recent progress entry — null when that entry
   *  didn't record trial counts, or none has been logged yet. */
  latestMasteryPct: number | null
  createdAt: string
}

export interface IEPPlanResponse {
  id: string
  patientId: string
  therapistId: string | null
  /** The ongoing therapy this plan is linked to, if any. */
  enrollmentId: string | null
  therapistName: string | null
  patientName: string | null
  title: string
  startDate: string | null
  endDate: string | null
  status: IEPPlanStatus
  tags: string[]
  goals: IEPGoalResponse[]
  totalGoals: number
  completedGoals: number
  createdAt: string
}

/** How a plan's active goals are spread across the upcoming sessions of its linked therapy. */
export interface GoalPace {
  goalId: string
  title: string
  status: IEPGoalStatus
  /** Sessions allotted to this goal (null for completed goals). */
  sessionsBudget: number | null
  suggestedTargetDate: string | null
  currentTargetDate: string | null
  /** The current target date has passed and the goal isn't completed. */
  overdue: boolean
  /** The current target date is missing or over a week from the suggested one. */
  differsFromSuggested: boolean
}

export interface GoalPacingResponse {
  /** False when the plan isn't linked to a therapy. */
  linked: boolean
  planId: string
  enrollmentId: string | null
  programName: string | null
  sessionsPerWeek: number
  totalSessions: number
  completedSessions: number
  remainingSessions: number
  activeGoals: number
  /** The remaining sessions give the average goal fewer than 3 sessions. */
  overloaded: boolean
  summary: string
  goals: GoalPace[]
}

export interface CreateIEPGoalRequest {
  title: string
  goalStatement?: string
  domain: IEPGoalDomain
  /** Required when domain is CUSTOM. */
  customDomain?: string
  baseline?: string
  targetCriteria?: string
  targetDate?: string
}

export interface CreateIEPPlanRequest {
  title: string
  startDate?: string
  endDate?: string
  tags?: string[]
  goals?: CreateIEPGoalRequest[]
  therapistId?: string
  /** Optional link to one of the child's ongoing therapies. */
  enrollmentId?: string
}

export interface UpdateIEPGoalRequest {
  status?: IEPGoalStatus
  title?: string
  goalStatement?: string
  domain?: IEPGoalDomain
  customDomain?: string
  baseline?: string
  targetCriteria?: string
  targetDate?: string
  progressTag?: string
}

export interface AddProgressRequest {
  sessionDate: string
  note?: string
  trialsPassed?: number
  trialsTotal?: number
}

export interface IEPGoalProgressResponse {
  id: string
  sessionDate: string
  note: string | null
  trialsPassed: number | null
  trialsTotal: number | null
  masteryPct: number | null
  therapistName: string | null
  createdAt: string
}

export interface ImportResultResponse {
  plansCreated: number
  goalsCreated: number
  errors: string[]
}

// ── Baseline Report ────────────────────────────────────────────────────────────

export type BaselineDomain =
  | 'EYE_CONTACT' | 'ATTENTION' | 'COMPLIANCE' | 'GROSS_MOTOR' | 'FINE_MOTOR'
  | 'ADL_SKILLS' | 'RECEPTIVE_LANGUAGE' | 'EXPRESSIVE_LANGUAGE' | 'NON_VERBAL_COMMUNICATION'
  | 'ORO_MOTOR_SKILLS' | 'COGNITIVE_SKILLS' | 'SOCIAL_SKILLS' | 'EMOTIONAL_SKILLS'

export interface BaselineProgressEntryResponse {
  id: string
  entryDate: string
  value: string
  /** Optional 0-100 score alongside `value`. Null when this entry wasn't scored. */
  scorePercent: number | null
  loggedByName: string | null
  createdAt: string
}

export interface BaselineDomainResponse {
  domain: BaselineDomain
  baselineValue: string | null
  /** Optional 0-100 score alongside `baselineValue`. Null when not scored. */
  baselineScorePercent: number | null
  baselineUpdatedAt: string | null
  currentEntries: BaselineProgressEntryResponse[]
}

export interface BaselineReportResponse {
  id: string
  patientId: string
  ageAtAdmission: string | null
  ageOnDate: string | null
  cdct: string | null
  createdAt: string
  updatedAt: string
  domains: BaselineDomainResponse[]
}

export interface CreateBaselineReportRequest {
  ageAtAdmission?: string
  ageOnDate?: string
  cdct?: string
  domainValues?: Partial<Record<BaselineDomain, string>>
  /** Optional 0-100 score per domain — not every domain needs one. */
  domainScores?: Partial<Record<BaselineDomain, number>>
}

export interface UpdateBaselineReportRequest {
  ageAtAdmission?: string
  ageOnDate?: string
  cdct?: string
  domainValues?: Partial<Record<BaselineDomain, string>>
  /** `null` explicitly clears a domain's score; an omitted domain is left unchanged. */
  domainScores?: Partial<Record<BaselineDomain, number | null>>
}

export interface AddBaselineProgressRequest {
  entryDate: string
  value: string
  /** Optional 0-100 score alongside `value`, so this entry can be charted. */
  scorePercent?: number
}

// ── IEP Template Library ──────────────────────────────────────────────────────

export interface IEPTemplateGoalResponse {
  id: string
  templateId: string
  orgId: string
  title: string
  goalStatement?: string
  domain?: IEPGoalDomain
  customDomain?: string | null
  baseline?: string
  targetCriteria?: string
  createdAt: string
}

export interface IEPTemplateResponse {
  id: string
  orgId: string
  name: string
  description?: string
  tags: string[]
  goals: IEPTemplateGoalResponse[]
  goalCount: number
  createdAt: string
}

export interface CreateIEPTemplateRequest {
  name: string
  description?: string
  tags?: string[]
}

export interface CreateIEPTemplateGoalRequest {
  title: string
  goalStatement?: string
  domain?: IEPGoalDomain
  customDomain?: string
  baseline?: string
  targetCriteria?: string
}

// ── Analytics ──────────────────────────────────────────────────────────────────

export type Granularity = 'DAILY' | 'WEEKLY' | 'MONTHLY'

export type AnalyticsSubjectType = 'PATIENT' | 'THERAPIST' | 'ORGANISATION'

/** One period on the x-axis. `masteryPct` is null when nothing was logged — never 0. */
export interface AnalyticsBucket {
  periodStart: string
  label: string
  masteryPct: number | null
  trialsPassed: number
  trialsTotal: number
  sessionsCompleted: number
  sessionsNoShow: number
  sessionsCancelled: number
  sessionsRescheduled: number
  sessionsLogged: number
  avgPerformanceScore: number | null
  avgParentRating: number | null
  avgParentProgressPct: number | null
}

/** Per-domain mastery, aligned index-for-index with the parent series' buckets. */
export interface DomainSeries {
  /** A built-in domain's name, or the name of a custom domain. */
  domain: string
  masteryPct: (number | null)[]
  current: number | null
  deltaPts: number | null
  trialsTotal: number
  plateau: boolean
}

export interface AnalyticsTotals {
  masteryPct: number | null
  masteryDeltaPts: number | null
  trialsPassed: number
  trialsTotal: number
  sessionsScheduled: number
  sessionsCompleted: number
  sessionsNoShow: number
  sessionsCancelled: number
  sessionsLogged: number
  coveragePct: number | null
  goalsTotal: number
  goalsCompleted: number
  avgPerformanceScore: number | null
  avgParentRating: number | null
  avgParentProgressPct: number | null
  /** How many review meetings the average(s) above are drawn from. */
  parentFeedbackCount: number
}

export interface TimeSeriesResponse {
  subjectType: AnalyticsSubjectType
  subjectId: string
  subjectName: string
  granularity: Granularity
  from: string
  to: string
  buckets: AnalyticsBucket[]
  domains: DomainSeries[]
  /** One point per scored session, for plotting progress session by session. */
  sessions: AnalyticsSessionPoint[]
  reschedules: RescheduleStats
  totals: AnalyticsTotals
}

export interface AnalyticsSessionPoint {
  sessionId: string
  sessionDate: string
  sessionNumber: number
  /** 0-100, the therapist's score for that session. */
  performanceScore: number
  adHoc: boolean
  /** The therapy (program) the session belongs to — null when it can't be resolved. */
  therapy?: string | null
}

/** How much moving around a plan has needed. */
export interface RescheduleStats {
  sessionsMoved: number
  totalMoves: number
  parentRequested: number
  clinicInitiated: number
  awaitingAction: number
}

export interface CaseloadPatientRow {
  patientId: string
  patientName: string
  masteryPct: number | null
  deltaPts: number | null
  spark: (number | null)[]
  sessionsCompleted: number
  sessionsScheduled: number
  sessionsNoShow: number
  coveragePct: number | null
  goalsTotal: number
  goalsCompleted: number
  plateau: boolean
}

export interface CaseloadResponse {
  therapistId: string
  therapistName: string
  from: string
  to: string
  series: TimeSeriesResponse
  patients: CaseloadPatientRow[]
  /** Children on this therapist's caseload, grouped by therapy/program — same shape as
   *  OrgSnapshotResponse.programBreakdown, scoped to one therapist. Not windowed. */
  programBreakdown: ProgramBreakdown[]
}

// ── API wrapper ────────────────────────────────────────────────────────────────
export interface ApiResponse<T> {
  success: boolean
  message: string | null
  data: T
  timestamp: string
}

export interface PagedResponse<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}


// ── Meetings ─────────────────────────────────────────────────────────────────

export type MeetingStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED'

/** Someone attending a meeting — name and role only, never personal details. */
export interface MeetingParticipant {
  id: string
  firstName: string
  lastName: string
  role: Role
  customRole?: string | null
  isOrganiser: boolean
}

export interface MeetingResponse {
  id: string
  orgId: string
  title: string
  description: string | null
  meetingDate: string   // "YYYY-MM-DD"
  startTime: string     // "HH:mm:ss"
  endTime: string       // "HH:mm:ss"
  location: string | null
  status: MeetingStatus
  cancelledReason: string | null
  createdBy: string
  createdByName: string | null
  participants: MeetingParticipant[]
  /** Post-meeting write-up for this occurrence — separate from `description`, the shared
   *  pre-meeting agenda set once for the whole (possibly recurring) series. */
  notes: string | null
  /** Shared by every occurrence a single recurring create() generated; null for a one-off. */
  seriesId: string | null
  occurrenceNumber: number | null
  totalOccurrences: number | null
}

export interface CreateMeetingRequest {
  title: string
  description?: string
  meetingDate: string
  startTime: string
  endTime: string
  location?: string
  participantIds: string[]
  /** When true, one meeting is generated per matching date up to recurrenceEndDate —
   *  recurrenceDays and recurrenceEndDate are then required. */
  recurring?: boolean
  recurrenceDays?: DayOfWeek[]
  recurrenceEndDate?: string
}

// ── Activities ───────────────────────────────────────────────────────────────

export type ActivityDifficulty = 'EASY' | 'MEDIUM' | 'HARD'
export type AgeUnit = 'MONTH' | 'YEAR'
export type ChecklistQuestionType = 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TEXT'
export type AssignmentStatus = 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'DISCONTINUED'

export interface SkillResponse { id: string; name: string; isActive: boolean }
export interface LanguageResponse { id: string; name: string; isActive: boolean }
export interface PropResponse { id: string; name: string; isActive: boolean }

export interface ChecklistOptionResponse {
  id: string
  optionText: string
}

export interface ChecklistQuestionResponse {
  id: string
  questionText: string
  questionType: ChecklistQuestionType
  options: ChecklistOptionResponse[]
}

export interface ChecklistQuestionInput {
  questionText: string
  questionType: ChecklistQuestionType
  options: string[]
}

export interface ActivityResourceResponse {
  id: string
  fileName: string
  fileUrl: string
  contentType: string | null
  fileSizeBytes: number | null
}

export interface ActivityResponse {
  id: string
  orgId: string
  orgName: string | null
  mine: boolean
  title: string
  aboutActivity: string
  programId: string | null
  programName: string | null
  skills: SkillResponse[]
  languages: LanguageResponse[]
  durationWeeks: number
  ageMinValue: number
  ageMinUnit: AgeUnit
  ageMaxValue: number
  ageMaxUnit: AgeUnit
  difficulty: ActivityDifficulty
  instructions: string[]
  checklist: ChecklistQuestionResponse[]
  props: PropResponse[]
  tipsAndSuggestions: string | null
  resources: ActivityResourceResponse[]
  links: string[]
  /** Items picked from the org-wide Resources library, as opposed to `resources` (files
   *  uploaded directly to this activity) or `links` (freeform pasted URLs). */
  linkedResources: ResourceResponse[]
  isShared: boolean
  sourceActivityId: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateActivityRequest {
  title: string
  aboutActivity: string
  programId?: string
  skillIds?: string[]
  languageIds?: string[]
  durationWeeks: number
  ageMinValue: number
  ageMinUnit: AgeUnit
  ageMaxValue: number
  ageMaxUnit: AgeUnit
  difficulty?: ActivityDifficulty
  instructions?: string[]
  checklist?: ChecklistQuestionInput[]
  propIds?: string[]
  tipsAndSuggestions?: string
  links?: string[]
  resourceIds?: string[]
  isShared?: boolean
}

export type UpdateActivityRequest = Partial<CreateActivityRequest> & { isActive?: boolean }

export interface UpdateAssignmentStatusRequest {
  status: AssignmentStatus
}

export interface AssignActivityRequest {
  patientId: string
  assignedTherapistId?: string
  startDate?: string
  /** The therapy (enrollment) this activity is part of — optional. */
  enrollmentId?: string
}

export interface ActivityAssignmentResponse {
  id: string
  activityId: string
  activityTitle: string | null
  patientId: string
  patientName: string | null
  assignedBy: string
  assignedByName: string | null
  assignedTherapistId: string | null
  assignedTherapistName: string | null
  enrollmentId: string | null
  status: AssignmentStatus
  startDate: string | null
  dueDate: string | null
  attemptCount: number
  createdAt: string
}

export interface AttemptAnswerInput {
  questionId: string
  selectedOptionIds?: string[]
  textAnswer?: string
}

export interface LogAttemptRequest {
  attemptDate: string
  note?: string
  answers: AttemptAnswerInput[]
}

export interface AttemptAnswerResponse {
  questionId: string
  questionText: string | null
  selectedOptionIds: string[]
  selectedOptionTexts: string[]
  textAnswer: string | null
}

export interface ActivityAttemptResponse {
  id: string
  assignmentId: string
  loggedBy: string
  loggedByName: string | null
  attemptDate: string
  note: string | null
  answers: AttemptAnswerResponse[]
  createdAt: string
}

export interface MagicFillRequest {
  title: string
  aboutActivity?: string
  programName?: string
  skillNames?: string[]
  ageMinValue?: number
  ageMinUnit?: string
  ageMaxValue?: number
  ageMaxUnit?: string
  difficulty?: string
  section: 'instructions' | 'checklist'
}

export interface MagicFillResponse {
  instructions: string[]
  checklist: ChecklistQuestionInput[]
}

export interface ActivityProgressResponse {
  assignedCount: number
  inProgressCount: number
  completedCount: number
  discontinuedCount: number
  completionRatePct: number | null
  weeklyAttempts: { weekStart: string; attempts: number }[]
}

// ── Session frequency (cadence across concurrent enrollments) ──────────────────
export interface FrequencyResponse {
  weekly: {
    weekStart: string
    totalSessions: number
    planSessions: number
    adHocSessions: number
    byProgram: { programName: string; count: number }[]
  }[]
  byProgram: { programName: string; totalSessions: number }[]
}

// ── Discharge episodes ───────────────────────────────────────────────────────────
export interface DischargeEnrollmentSummary {
  enrollmentId: string
  programName: string
  therapistName: string
  startDate: string | null
  endDate: string | null
}

export interface DischargeRecordResponse {
  id: string
  patientId: string
  dischargeDate: string
  dischargedBy: string
  dischargedByName: string
  episodeStartDate: string | null
  avgCommunicationRating: number | null
  avgProgressRatingPct: number | null
  goalMasteryPct: number | null
  goalMasteryMet: boolean | null
  therapistSignoffMet: boolean
  parentSatisfactionMet: boolean | null
  overallSuccessful: boolean
  notes: string | null
  pdfAvailable: boolean
  enrollments: DischargeEnrollmentSummary[]
  createdAt: string
}

export interface DischargePreviewResponse {
  enrollments: {
    enrollmentId: string
    programName: string
    therapistName: string
    criteria: SuccessCriteriaResponse
  }[]
  allCriteriaMet: boolean
}

// ── Discharge success criteria ──────────────────────────────────────────────────
export interface SuccessCriteriaResponse {
  goalMasteryPct: number | null
  goalMasteryMet: boolean | null
  therapistSignedOff: boolean
  parentSatisfactionPct: number | null
  parentSatisfactionMet: boolean | null
  overallSuccessful: boolean
}

// ── Org snapshot (clinical outcomes) ────────────────────────────────────────────
export interface ProgramBreakdown {
  programName: string
  patientCount: number
  enrollmentCount: number
}

export interface OrgSnapshotResponse {
  avgTherapyDurationWeeks: number | null
  enrollmentsWithDuration: number
  programBreakdown: ProgramBreakdown[]
  stageCounts: { stage: PatientStage; count: number }[]
}

// ── Engagement Overview (Analytics — Overview tab) ──────────────────────────────

export interface UserCounts {
  members: number
  cases: number
}

export interface NameCount {
  name: string
  count: number
}

export interface TrendPoint {
  date: string   // "YYYY-MM-DD"
  count: number
}

export interface SessionsTrendPoint {
  date: string   // "YYYY-MM-DD"
  byStatus: Record<string, number>   // TherapySessionStatus name -> count that day; absent = 0
}

export interface EngagementOverviewResponse {
  activeUsers: UserCounts
  invitedUsers: UserCounts
  avgSessionDurationMinutes: number | null
  skillsBreakdown: NameCount[]
  ageGroups: NameCount[]
  sessionsTrend: SessionsTrendPoint[]
  totalSessions: number
  checklistFilledTrend: TrendPoint[]
  mostAssignedActivities: NameCount[]
}

/** Dashboard Organisation Overview ring counts. */
/** How many items wait on each needs-attention card — the lists load only when above zero. */
export interface AttentionCountsResponse {
  pendingReschedule: number
  cancellationRequests: number
  openConcerns: number
  /** Programs in their last week still waiting for a decision. */
  renewalsDue: number
  /** Parent feedback on sessions that no admin has read yet. */
  parentFeedback: number
}

/** A parent's feedback on one completed session. Admin roles see it first; they can share it with the therapist. */
export interface ParentFeedback {
  id: string
  sessionId: string
  sessionNumber: number
  sessionDate: string        // "YYYY-MM-DD"
  programName: string
  patientId: string
  patientFirstName: string
  patientLastName: string
  therapistFirstName: string
  therapistLastName: string
  parentFirstName: string
  parentLastName: string
  message: string
  createdAt: string
  updatedAt: string
  sharedWithTherapist: boolean
  sharedAt: string | null
  /** True once an admin has read or shared it. */
  reviewed: boolean
}

/** What an admin decides for a program in its last week — taking it off the Renewals list. */
export type RenewalOutcome = 'COMPLETED' | 'DISCONTINUED' | 'NEEDS_RENEWAL'

/** A program in its last week — one row of the admin Renewals list. */
export interface RenewalDue {
  enrollmentId: string
  patientId: string
  patientFirstName: string
  patientLastName: string
  programName: string
  therapistFirstName: string
  therapistLastName: string
  endDate: string          // "YYYY-MM-DD"
  /** Days until the last session — negative once it has passed. */
  daysLeft: number
  sessionsLeft: number
}

export interface OrgOverviewResponse {
  activeCases: number
  inactiveCases: number
  activeMembers: number
  invitedMembers: number
}

// ── Cases (Analytics — Cases tab) ────────────────────────────────────────────
/** One active case's trend buckets — what the Cases tab's multi-case chart draws. */
export interface CaseTrendResponse {
  patientId: string
  buckets: AnalyticsBucket[]
}

export interface CaseSummaryResponse {
  patientId: string
  patientName: string
  sessionsAttended: number
  sessionsUpcoming: number
  sessionsCancelled: number
  therapyCount: number
  activitiesAssigned: number
  ltGoals: number
  paymentStatus: 'PENDING' | 'PARTIAL' | 'PAID' | null
}

// ── Members (Analytics — Members tab) ────────────────────────────────────────
export interface MemberSummaryResponse {
  therapistId: string
  therapistName: string
  role: string
  casesAssigned: number
  activitiesCreated: number
  activitiesAssigned: number
  sessionsCancelled: number
  iepPlans: number
}

// ── Schedule (Analytics — Schedule tab) ──────────────────────────────────────
export interface ScheduleEntry {
  sessionId: string
  sessionDate: string        // "YYYY-MM-DD"
  startTime: string          // "HH:mm:ss"
  durationMinutes: number
  programName: string
  patientName: string
  therapistName: string
  status: TherapySessionStatus
  cost: number | null
}

export interface ScheduleResponse {
  totalSessions: number
  cancelledPct: number | null
  rescheduledPct: number | null
  attendancePct: number | null
  totalDurationMinutes: number
  avgDurationMinutes: number | null
  sessions: ScheduleEntry[]
}

// ── Case History ─────────────────────────────────────────────────────────────
export type DeliveryType = 'FT' | 'PREMATURE' | 'NORMAL' | 'OTHER'
export type LabourType = 'NORMAL' | 'PROLONGED' | 'VACUUM' | 'EPIDURAL' | 'C_SECTION'
export type BirthCry = 'NORMAL' | 'DELAYED' | 'ABSENT'
export type MilestoneStatus = 'NORMAL' | 'DELAYED'
export type Handedness = 'RIGHT_HAND' | 'LEFT_HAND' | 'MIXED_LATERALITY'
export type FamilyType = 'NUCLEAR' | 'JOINT' | 'SINGLE_PARENT'
export type EyeContact = 'NOT_PRESENT' | 'AVOIDS' | 'LIMITED' | 'FLEETING' | 'MAINTAINS_ONLY_IF_INTERESTED' | 'MAINTAINS'
export type StutteringFrequency = 'NONE' | 'RARELY' | 'OCCASIONALLY' | 'FREQUENTLY'
export type PlayBehavior = 'UNOCCUPIED' | 'SOLITARY_PLAY' | 'REPETITIVE_PLAY' | 'PARALLEL_PLAY' | 'ASSOCIATED_PLAY' | 'COOPERATIVE_PLAY' | 'GROUP'
export type SocialSmiling = 'NONE' | 'RARE' | 'LIMITED' | 'APPROPRIATE'
export type SelfRegulationLevel = 'VERY_POOR' | 'POOR' | 'AVERAGE' | 'GOOD' | 'EXCELLENT'
export type FriendshipLevel = 'NO_FRIENDS' | 'CASUAL_FRIENDS' | 'CLOSE_FRIENDS' | 'OVER_INVOLVED_WITH_FRIENDS'
export type ListeningLevel = 'DISINTERESTED' | 'NOT_ABLE_TO_SUSTAIN_FOCUS' | 'POOR_VOCABULARY' | 'ACTIVE_LISTENING'

export interface MilestoneSkill {
  skill: string
  notPresent: boolean
  unaware: boolean
  ageInMonths: number | null
  status: MilestoneStatus | null
}

export interface FamilyMember {
  name: string
  relation: string
  age: string
  notes: string
}

export interface CaseHistoryResponse {
  id: string
  patientId: string

  presentComplaints: string | null
  habits: string[]
  physicalOtherProblems: string | null

  prenatalHealth: string[]
  deliveryType: DeliveryType | null
  labourType: LabourType | null
  birthCry: BirthCry | null
  prenatalNotes: string | null
  birthAdditionalNotes: string | null
  birthHeight: number | null
  birthHeightUnit: string | null
  birthWeight: number | null
  birthWeightUnit: string | null
  postnatalHealth: string[]
  phototherapyDays: number | null
  postnatalNotes: string | null

  motorMilestones: MilestoneStatus | null
  speechMilestones: MilestoneStatus | null
  milestoneSkills: MilestoneSkill[]
  milestonesAdditionalNotes: string | null
  handedness: Handedness | null

  familyType: FamilyType | null
  familyMembers: FamilyMember[]
  consanguinityHistory: boolean | null
  familyImpairmentsNotes: string | null

  eyeContact: EyeContact | null
  stutteringFrequency: StutteringFrequency | null
  playBehavior: PlayBehavior | null
  socialSmiling: SocialSmiling | null
  behaviouralSelfRegulation: SelfRegulationLevel | null
  emotionalSelfRegulation: SelfRegulationLevel | null
  friendships: FriendshipLevel | null
  listening: ListeningLevel | null
  communications: string[]
  behavioralProblems: string[]
  provisionalDiagnosis: string | null

  currentGrade: string | null
  school: string | null
  syllabus: string | null
  ageOfJoining: number | null
  performanceAndProgress: string | null
  attitudeTowardsStudies: string | null
  schoolAdditionalNotes: string | null

  createdAt: string
  updatedAt: string
}

export type UpdateCaseHistoryRequest = Omit<CaseHistoryResponse, 'id' | 'patientId' | 'createdAt' | 'updatedAt'>

// ── Patient assessments (generic engine — ISAA, PRBA, M-CHAT-R, ADL, Pre Assessment Form) ──

export type AssessmentType = 'ISAA' | 'PRBA' | 'MCHAT_R' | 'ADL' | 'PRE_ASSESSMENT_FORM'

export type AssessmentItemType = 'SINGLE_SELECT' | 'MULTI_SELECT' | 'TEXT' | 'FILE'

export interface AssessmentOption {
  id: string
  label: string
  score: number | null
}

export interface AssessmentItem {
  number: number
  text: string
  itemType: AssessmentItemType
  options: AssessmentOption[]
}

export interface AssessmentSection {
  name: string
  items: AssessmentItem[]
}

export interface AssessmentDefinitionResponse {
  code: AssessmentType
  name: string
  description: string | null
  scoringType: 'SUM_SCORE' | 'NONE'
  maxScore: number | null
  categories: AssessmentSection[]
}

export interface AssessmentItemAnswer {
  optionId?: string
  optionIds?: string[]
  text?: string
}

export interface CreateAssessmentRequest {
  assessmentDate: string   // "YYYY-MM-DD"
  responses: Record<number, AssessmentItemAnswer>
}

export interface PatientAssessmentResponse {
  id: string
  definitionCode: AssessmentType
  assessmentDate: string   // "YYYY-MM-DD"
  filledByName: string | null
  totalScore: number | null
  maxScore: number | null
  classification: string | null
}

// ── Resources (external activities/worksheets library) ────────────────────────

export type ResourceType = 'LINK' | 'VIDEO' | 'IMAGE'

export interface ResourceFolderResponse {
  id: string
  parentFolderId: string | null
  name: string
  subfolderCount: number
  resourceCount: number
  createdAt: string
}

export interface ResourceResponse {
  id: string
  folderId: string | null
  name: string
  type: ResourceType
  url: string
  /** True when `url` is a file stored in our own bucket — safe to embed inline (video/image
   *  player) and offer a direct download. False for a pasted external link (YouTube, Google
   *  Drive, etc.), which must open in a new tab instead. */
  hosted: boolean
  createdAt: string
}

export interface ResourceFolderContentsResponse {
  folder: ResourceFolderResponse | null
  breadcrumb: ResourceFolderResponse[]
  subfolders: ResourceFolderResponse[]
  resources: ResourceResponse[]
}

export interface CreateResourceFolderRequest {
  name: string
  parentFolderId?: string
}

export interface CreateResourceRequest {
  name: string
  type: ResourceType
  url: string
  folderId?: string
}

export interface UpdateResourceRequest {
  name: string
  type: ResourceType
  url: string
}

/** A Resources-library item assigned to one patient — what shows up in the Parent app, which
 *  never browses the library itself, only what's been assigned to their own child. `folderPath`
 *  is the library breadcrumb joined with " / " (e.g. "Alphabet / Tracing"), null for a resource
 *  that lives at the library root — lets the Parent app group assignments by folder. */
export interface ResourceAssignmentResponse {
  id: string
  resourceId: string
  resourceName: string
  resourceType: ResourceType
  resourceUrl: string
  hosted: boolean
  folderId: string | null
  folderPath: string | null
  patientId: string
  assignedBy: string
  assignedByName: string
  createdAt: string
}

export interface AssignResourceRequest {
  patientId: string
}

/** Summary returned after assigning a whole folder's resources (subfolders included) to a
 *  patient in one call — an item already assigned to that patient is skipped, not an error. */
export interface AssignFolderResponse {
  totalResources: number
  assignedCount: number
  alreadyAssignedCount: number
}

// ── Therapist Activity ──────────────────────────────────────────────────────────
// Management's documentation check over a date range (Business Owner / Clinic Head only) —
// three independent metrics for one therapist (a single day is just from === to). The same
// Media & Notes entry can appear in both freeTextNotesByChild and mediaByChild if it carries
// both a note and a file.

export interface SessionNoteEntry {
  sessionId: string
  sessionDate: string       // "YYYY-MM-DD"
  startTime: string        // "HH:mm:ss"
  notes: string | null
  progressReport: string | null
  feedback: string | null
  performanceScore: number | null
}

export interface ChildSessionNotes {
  patientId: string
  patientName: string
  entries: SessionNoteEntry[]
}

export interface FreeTextNoteEntry {
  id: string
  createdAt: string
  note: string | null
  direction: SharedMediaDirection
  /** When the family / care team opened it — null while unread. */
  readAt: string | null
  readByName: string | null
}

export interface ChildFreeTextNotes {
  patientId: string
  patientName: string
  entries: FreeTextNoteEntry[]
}

export interface MediaEntry {
  id: string
  createdAt: string
  fileUrl: string | null
  fileName: string | null
  contentType: string | null
  note: string | null
  fileSizeBytes: number | null
  direction: SharedMediaDirection
  readAt: string | null
  readByName: string | null
}

export interface ChildMedia {
  patientId: string
  patientName: string
  entries: MediaEntry[]
}

export interface TherapistActivityResponse {
  therapistId: string
  therapistName: string
  from: string              // "YYYY-MM-DD"
  to: string                // "YYYY-MM-DD"
  therapySessionNotesCount: number
  therapySessionNotesByChild: ChildSessionNotes[]
  freeTextNotesCount: number
  freeTextNotesByChild: ChildFreeTextNotes[]
  mediaCount: number
  mediaByChild: ChildMedia[]
}

// ── Parent Participation (Business Owner) ───────────────────────────────────────

export interface ParentParticipationTotals {
  activeCases: number
  casesWithParentActivity: number
  activitiesAssigned: number
  activitiesCompleted: number
  parentActivityLogs: number
  mediaShared: number
  sessionFeedback: number
  concernsRaised: number
  reviewMeetingFeedback: number
}

export interface ParentParticipationRow {
  patientId: string
  patientName: string
  parentNames: string[]
  activitiesAssigned: number
  activitiesCompleted: number
  parentActivityLogs: number
  mediaShared: number
  sessionFeedback: number
  concernsRaised: number
  reviewMeetingFeedback: number
  lastParentActivityAt: string | null
}

export interface ParentParticipationResponse {
  totals: ParentParticipationTotals
  rows: ParentParticipationRow[]
}
