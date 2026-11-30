import { Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from './lib/auth'
import { supabaseConfigured } from './lib/supabase'
import { AppShell } from './components/AppShell'
import { Loading } from './components/ui'
import { LoginPage, NoProfilePage, NotConfiguredPage } from './pages/LoginPage'
import { HomePage } from './pages/HomePage'
import { MyCredentialsPage } from './pages/MyCredentialsPage'
import { CompanySettingsPage } from './pages/settings/CompanySettingsPage'
import { TeamMemberPage, TeamPage } from './pages/settings/TeamPage'
import { PurveyorDetailPage, PurveyorsPage } from './pages/settings/PurveyorsPage'
import { RulesPage } from './pages/settings/RulesPage'
import { AuditLogPage } from './pages/settings/AuditLogPage'
import { CustomersPage } from './pages/records/CustomersPage'
import { CustomerPage } from './pages/records/CustomerPage'
import { SitePage } from './pages/records/SitePage'
import { AssemblyPage } from './pages/records/AssemblyPage'
import { ImportPage } from './pages/records/ImportPage'
import { JobsPage } from './pages/jobs/JobsPage'
import { JobPage } from './pages/jobs/JobPage'
import { TodayPage } from './pages/jobs/TodayPage'
import { TestPage } from './pages/jobs/TestPage'
import { TestViewPage } from './pages/jobs/TestSummary'
import { ReviewPage } from './pages/review/ReviewPage'
import { SubmissionsPage } from './pages/submissions/SubmissionsPage'
import { DuePage } from './pages/due/DuePage'
import { ExportPage } from './pages/settings/ExportPage'

function OwnerOnly({ children }: { children: ReactNode }) {
  // UI guard only; the database enforces the same rule with row-level security.
  const { isOwner } = useAuth()
  return isOwner ? <>{children}</> : <Navigate to="/" replace />
}

export default function App() {
  const { session, loading, profile, signOut } = useAuth()
  if (!supabaseConfigured) return <NotConfiguredPage />
  if (loading) return <Loading />
  if (!session) return <LoginPage />
  if (!profile || !profile.active) return <NoProfilePage onSignOut={signOut} />

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="me" element={<MyCredentialsPage />} />
        <Route path="today" element={<TodayPage />} />
        <Route path="jobs" element={<JobsPage />} />
        <Route path="jobs/new" element={<OwnerOnly><JobPage /></OwnerOnly>} />
        <Route path="jobs/:id" element={<JobPage />} />
        <Route path="jobs/:jobId/test/:assemblyId" element={<TestPage />} />
        <Route path="tests/:id" element={<TestViewPage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="submissions" element={<OwnerOnly><SubmissionsPage /></OwnerOnly>} />
        <Route path="due" element={<OwnerOnly><DuePage /></OwnerOnly>} />
        <Route path="settings/export" element={<OwnerOnly><ExportPage /></OwnerOnly>} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="customers/new" element={<OwnerOnly><CustomerPage /></OwnerOnly>} />
        <Route path="customers/:id" element={<CustomerPage />} />
        <Route path="customers/:customerId/sites/new" element={<OwnerOnly><SitePage /></OwnerOnly>} />
        <Route path="sites/:id" element={<SitePage />} />
        <Route path="sites/:siteId/assemblies/new" element={<AssemblyPage />} />
        <Route path="assemblies/:id" element={<AssemblyPage />} />
        <Route path="import" element={<OwnerOnly><ImportPage /></OwnerOnly>} />
        <Route path="settings/company" element={<OwnerOnly><CompanySettingsPage /></OwnerOnly>} />
        <Route path="settings/team" element={<OwnerOnly><TeamPage /></OwnerOnly>} />
        <Route path="settings/team/:id" element={<OwnerOnly><TeamMemberPage /></OwnerOnly>} />
        <Route path="settings/purveyors" element={<OwnerOnly><PurveyorsPage /></OwnerOnly>} />
        <Route path="settings/purveyors/:id" element={<OwnerOnly><PurveyorDetailPage /></OwnerOnly>} />
        <Route path="settings/rules" element={<OwnerOnly><RulesPage /></OwnerOnly>} />
        <Route path="settings/audit" element={<OwnerOnly><AuditLogPage /></OwnerOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
