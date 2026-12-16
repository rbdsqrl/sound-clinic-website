export const ROUTES = {
  home:               '/',
  login:              '/login',
  acceptInvite:       '/accept-invite',
  forgotPassword:     '/forgot-password',
  resetPassword:      '/reset-password',
  dashboard:          '/dashboard',
  organisation:       '/organisation',
  organisationTab:    (tab: string) => `/organisation?tab=${tab}`,
  clinics:            '/clinics',
  clinic:             (id: string) => `/clinics/${id}`,
  patients:           '/patients',
  patient:            (id: string) => `/patients/${id}`,
  enrollment:         (patientId: string, enrollmentId: string) => `/patients/${patientId}/enrollments/${enrollmentId}`,
  myChildren:         '/my-children',
  calendar:           '/calendar',
  availability:       '/availability',
  inquiries:          '/inquiries',
  /** One inquiry (linked from the inquiry reminder email). */
  inquiry:            (id: string) => `/inquiry/${id}`,
  tasks:              '/tasks',
  feed:               '/feed',
  workforce:          '/workforce',
  /** Review one unverified check-in (linked from the alert email). */
  attendanceReview:   (id: string) => `/attendance/review/${id}`,
  /** Deep-link a Workforce tab, e.g. workforceTab('leave-requests') */
  workforceTab:       (tab: string) => `/workforce?tab=${tab}`,
  members:            '/members',
  /** Deep-link a Members tab: 'members' | 'parents' | 'invites' | 'archived'. */
  membersTab:         (tab: string) => (tab === 'members' ? '/members' : `/members?tab=${tab}`),
  member:             (id: string) => `/members/${id}`,
  analytics:          '/analytics',
  therapistActivity:  '/therapist-activity',
  parentParticipation: '/parent-participation',
  activities:         '/activities',
  activity:           (id: string) => `/activities/${id}`,
  resources:          '/resources',
  /** Parent-facing view — activities and resources assigned to their own child(ren), not the full library. */
  homePlanActivities: '/home-plan-activities',
  /** Parent-facing view — IEP plans/goals assigned to their own child(ren). */
  myIEP:              '/my-iep',
  createActivity:     '/activities/new',
  editActivity:       (id: string) => `/activities/${id}/edit`,
} as const
