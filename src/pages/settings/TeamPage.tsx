import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useRuleSet } from '../../lib/useRuleSet'
import { certStatus } from '../../lib/compliance'
import { todayIn } from '../../lib/dates'
import type { Profile, Purveyor, Role } from '../../lib/types'
import { ComplianceBadge, ErrorNote, Field, Loading, PageHeader, Toggle } from '../../components/ui'
import { CredentialsEditor } from '../CredentialsEditor'

function useTeam() {
  return useQuery({
    queryKey: ['team'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').order('role').order('name')
      if (error) throw error
      return data as Profile[]
    },
  })
}

export function TeamPage() {
  const team = useTeam()
  const ruleSet = useRuleSet()
  const { organization } = useAuth()
  const today = todayIn(organization?.timezone)
  const rules = ruleSet.data ?? { calibration_max_age_days: 365, expiry_alert_days: [60, 30] }

  return (
    <div className="space-y-6">
      <PageHeader title="Team" subtitle="Owners and testers. Each tester signs reports with their own certification and kit." />
      {team.isLoading ? <Loading /> : <ErrorNote error={team.error} />}
      <ul className="card divide-y divide-slate-100 p-0">
        {team.data?.map((p) => (
          <li key={p.id}>
            <Link to={`/settings/team/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-slate-50">
              <div>
                <div className="font-semibold">{p.name} {!p.active && <span className="badge ml-1 bg-slate-200 text-slate-700">Inactive</span>}</div>
                <div className="text-sm text-slate-600">{p.email} · <span className="capitalize">{p.role}</span>{p.bat_cert_number ? ` · BAT ${p.bat_cert_number}` : ''}</div>
              </div>
              {(p.role === 'tester' || p.bat_cert_number) && <ComplianceBadge result={certStatus(p.bat_cert_expiry, today, rules)} kind="cert" />}
            </Link>
          </li>
        ))}
      </ul>
      <InviteForm />
    </div>
  )
}

function InviteForm() {
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('tester')
  const [done, setDone] = useState<string | null>(null)

  const invite = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('invite-user', {
        body: { email, name, role, redirectTo: window.location.origin + import.meta.env.BASE_URL },
      })
      if (error) {
        // surface the function's own message when there is one
        const ctx = (error as { context?: Response }).context
        const detail = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
        throw new Error(detail?.error ?? error.message)
      }
      return data
    },
    onSuccess: () => { setDone(email); setEmail(''); setName(''); qc.invalidateQueries({ queryKey: ['team'] }) },
  })

  return (
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); setDone(null); invite.mutate() }}>
      <h2 className="text-lg font-semibold">Invite someone</h2>
      <p className="text-sm text-slate-600">They get an email with a link to set their password.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Role">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="tester">Tester</option>
            <option value="owner">Owner</option>
          </select>
        </Field>
      </div>
      <ErrorNote error={invite.error} />
      {done && <p className="text-green-800">Invite sent to {done}.</p>}
      <button className="btn-primary" disabled={invite.isPending}>{invite.isPending ? 'Sending…' : 'Send invite'}</button>
    </form>
  )
}

export function TeamMemberPage() {
  const { id } = useParams()
  const { profile: me } = useAuth()
  const team = useTeam()
  const qc = useQueryClient()
  const member = team.data?.find((p) => p.id === id)

  const update = useMutation({
    mutationFn: async (patch: Partial<Profile>) => {
      const { error } = await supabase.from('profiles').update(patch).eq('id', id!)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })

  if (team.isLoading) return <Loading />
  if (!member) return <ErrorNote error="Person not found." />
  const isSelf = member.id === me?.id

  return (
    <div className="space-y-6">
      <PageHeader title={member.name} subtitle={<Link to="/settings/team" className="text-brand-700 underline">Back to team</Link>} />
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Access</h2>
        <Field label="Role">
          <select className="input sm:max-w-xs" value={member.role} disabled={isSelf || update.isPending}
            onChange={(e) => update.mutate({ role: e.target.value as Role })}>
            <option value="tester">Tester</option>
            <option value="owner">Owner</option>
          </select>
        </Field>
        <Toggle label="Active (can sign in and be assigned work)" checked={member.active} disabled={isSelf || update.isPending}
          onChange={(v) => update.mutate({ active: v })} />
        <Toggle label="Can see all customers (not just assigned jobs)" disabled={member.role === 'owner' || update.isPending}
          checked={member.role === 'owner' || Boolean(member.permissions?.can_view_all_customers)}
          onChange={(v) => update.mutate({ permissions: { ...member.permissions, can_view_all_customers: v } })} />
        {isSelf && <p className="text-sm text-slate-500">You can't change your own role or deactivate yourself.</p>}
        <ErrorNote error={update.error} />
      </section>
      <PortalAccounts userId={member.id} />
      <CredentialsEditor userId={member.id} />
    </div>
  )
}

function PortalAccounts({ userId }: { userId: string }) {
  const qc = useQueryClient()
  const { organization } = useAuth()
  const q = useQuery({
    queryKey: ['portal-accounts', userId],
    queryFn: async () => {
      const [{ data: purveyors, error: e1 }, { data: accounts, error: e2 }] = await Promise.all([
        supabase.from('purveyors').select('*').eq('default_submission_method', 'portal_assist').is('deleted_at', null).order('name'),
        supabase.from('tester_portal_accounts').select('*').eq('user_id', userId),
      ])
      if (e1) throw e1
      if (e2) throw e2
      return { purveyors: purveyors as Purveyor[], accounts: accounts as { id: string; purveyor_id: string; deleted_at: string | null }[] }
    },
  })
  const toggle = useMutation({
    mutationFn: async ({ purveyorId, on }: { purveyorId: string; on: boolean }) => {
      const existing = q.data?.accounts.find((a) => a.purveyor_id === purveyorId)
      const { error } = existing
        ? await supabase.from('tester_portal_accounts').update({ deleted_at: on ? null : new Date().toISOString() }).eq('id', existing.id)
        : await supabase.from('tester_portal_accounts').insert({ organization_id: organization!.id, user_id: userId, purveyor_id: purveyorId })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['portal-accounts', userId] }),
  })
  if (q.isLoading) return null
  return (
    <section className="card space-y-2">
      <h2 className="text-lg font-semibold">Purveyor portal accounts</h2>
      <p className="text-sm text-slate-600">Portals require each tester to have their own account. Passwords are never stored here.</p>
      {q.data?.purveyors.map((p) => {
        const has = Boolean(q.data.accounts.find((a) => a.purveyor_id === p.id && !a.deleted_at))
        return <Toggle key={p.id} label={`${p.name} (${p.portal_name ?? 'portal'})`} checked={has} disabled={toggle.isPending}
          onChange={(on) => toggle.mutate({ purveyorId: p.id, on })} />
      })}
      <ErrorNote error={q.error ?? toggle.error} />
    </section>
  )
}
