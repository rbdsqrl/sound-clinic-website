import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { ToastProvider } from './contexts/ToastContext'
import AppLayout from './components/layout/AppLayout'
import { ROUTES } from './lib/routes'

import LandingPage from './pages/LandingPage'
import LoginPage from './pages/auth/LoginPage'
import AcceptInvitePage from './pages/auth/AcceptInvitePage'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage'
import ResetPasswordPage from './pages/auth/ResetPasswordPage'
import DashboardPage from './pages/DashboardPage'
import OrganisationPage from './pages/OrganisationPage'
import ClinicsPage from './pages/clinics/ClinicsPage'
import ClinicDetailPage from './pages/clinics/ClinicDetailPage'
import PatientsPage from './pages/patients/PatientsPage'
import PatientDetailPage from './pages/patients/PatientDetailPage'
import EnrollmentDetailPage from './pages/patients/EnrollmentDetailPage'
import MyChildrenPage from './pages/patients/MyChildrenPage'
import AvailabilityPage from './pages/availability/AvailabilityPage'
import CalendarPage from './pages/calendar/CalendarPage'
import InquiriesPage from './pages/inquiries/InquiriesPage'
import InquiryDetailPage from './pages/inquiries/InquiryDetailPage'
import TasksPage from './pages/tasks/TasksPage'
import FeedPage from './pages/feed/FeedPage'
import WorkforcePage from './pages/workforce/WorkforcePage'
import AttendanceReviewPage from './pages/attendance/AttendanceReviewPage'
import MembersPage from './pages/members/MembersPage'
import MemberProfilePage from './pages/members/MemberProfilePage'
import AnalyticsPage from './pages/analytics/AnalyticsPage'
import TherapistActivityPage from './pages/TherapistActivityPage'
import ParentParticipationPage from './pages/ParentParticipationPage'
import ActivitiesPage from './pages/activities/ActivitiesPage'
import ResourcesPage from './pages/resources/ResourcesPage'
import HomePlanActivitiesPage from './pages/patients/HomePlanActivitiesPage'
import MyIEPPage from './pages/patients/MyIEPPage'
import CreateActivityPage from './pages/activities/CreateActivityPage'
import ActivityDetailPage from './pages/activities/ActivityDetailPage'

// ── DEV BYPASS ────────────────────────────────────────────────────────────────
// Set to true to skip authentication entirely during development.
const BYPASS_AUTH = false

// The native app has no public marketing site to show — it always opens on the login
// screen, even if a session was already restored from a previous launch. A real login
// still lands on the dashboard (LoginPage navigates there itself on success).
const isNative = Capacitor.isNativePlatform()

function PrivateRoute({ children }: { children: JSX.Element }) {
  if (BYPASS_AUTH) return children
  const { isAuthenticated, isLoading } = useAuth()
  if (isLoading) return <div className="flex h-screen items-center justify-center"><Spinner /></div>
  return isAuthenticated ? children : <Navigate to={ROUTES.login} replace />
}

function PublicRoute({ children }: { children: JSX.Element }) {
  if (BYPASS_AUTH) return children
  const { isAuthenticated, isLoading } = useAuth()
  if (isLoading) return null
  if (isNative) return children
  return isAuthenticated ? <Navigate to={ROUTES.dashboard} replace /> : children
}

function Spinner() {
  return (
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
  )
}

function AppRoutes() {
  return (
    <Routes>
      {/* Landing — always public, no auth redirect. Native has no marketing site — open on login. */}
      <Route path={ROUTES.home} element={isNative ? <Navigate to={ROUTES.login} replace /> : <LandingPage />} />

      {/* Auth */}
      <Route path={ROUTES.login}        element={<PublicRoute><LoginPage /></PublicRoute>} />
      <Route path={ROUTES.acceptInvite} element={<AcceptInvitePage />} />
      <Route path={ROUTES.forgotPassword} element={<ForgotPasswordPage />} />
      <Route path={ROUTES.resetPassword}  element={<ResetPasswordPage />} />

      {/* Protected app */}
      <Route element={<PrivateRoute><AppLayout /></PrivateRoute>}>
        <Route path={ROUTES.dashboard}    element={<DashboardPage />} />
        <Route path={ROUTES.organisation} element={<OrganisationPage />} />
        <Route path={ROUTES.clinics}      element={<ClinicsPage />} />
        <Route path="/clinics/:id"        element={<ClinicDetailPage />} />
        <Route path={ROUTES.patients}     element={<PatientsPage />} />
        <Route path="/patients/:id"       element={<PatientDetailPage />} />
        <Route path="/patients/:patientId/enrollments/:enrollmentId" element={<EnrollmentDetailPage />} />
        <Route path={ROUTES.myChildren}   element={<MyChildrenPage />} />
        <Route path={ROUTES.calendar}     element={<CalendarPage />} />
        <Route path={ROUTES.availability} element={<AvailabilityPage />} />
        <Route path={ROUTES.inquiries}    element={<InquiriesPage />} />
        <Route path="/inquiry/:id"        element={<InquiryDetailPage />} />
        <Route path={ROUTES.tasks}        element={<TasksPage />} />
        <Route path={ROUTES.feed}         element={<FeedPage />} />
        <Route path={ROUTES.workforce}    element={<WorkforcePage />} />
        <Route path="/attendance/review/:id" element={<AttendanceReviewPage />} />
        <Route path={ROUTES.members}      element={<MembersPage />} />
        <Route path="/members/:id"        element={<MemberProfilePage />} />
        <Route path={ROUTES.analytics}    element={<AnalyticsPage />} />
        <Route path={ROUTES.therapistActivity} element={<TherapistActivityPage />} />
        <Route path={ROUTES.parentParticipation} element={<ParentParticipationPage />} />
        <Route path={ROUTES.activities}     element={<ActivitiesPage />} />
        <Route path={ROUTES.resources}      element={<ResourcesPage />} />
        <Route path={ROUTES.homePlanActivities} element={<HomePlanActivitiesPage />} />
        <Route path={ROUTES.myIEP}              element={<MyIEPPage />} />
        <Route path={ROUTES.createActivity} element={<CreateActivityPage />} />
        <Route path="/activities/:id/edit"  element={<CreateActivityPage />} />
        <Route path="/activities/:id"       element={<ActivityDetailPage />} />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  )
}
