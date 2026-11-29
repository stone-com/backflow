import { useAuth } from '../lib/auth'
import { PageHeader } from '../components/ui'
import { CredentialsEditor } from './CredentialsEditor'

export function MyCredentialsPage() {
  const { profile } = useAuth()
  return (
    <div>
      <PageHeader title="My credentials" subtitle="Your BAT certification and test kits appear on every report you sign." />
      {profile && <CredentialsEditor userId={profile.id} />}
    </div>
  )
}
