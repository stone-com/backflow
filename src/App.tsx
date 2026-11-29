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
