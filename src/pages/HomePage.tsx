import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useRuleSet } from '../lib/useRuleSet'
import { certStatus, kitCalibrationStatus, type ComplianceResult } from '../lib/compliance'
import { addDays, todayIn } from '../lib/dates'
import type { Profile, TestKit } from '../lib/types'
import { ComplianceBadge, Loading, PageHeader } from '../components/ui'

function WorkSummary() {
  const { profile, organization, isOwner } = useAuth()
  const today = todayIn(organization?.timezone)
  const q = useQuery({
    queryKey: ['work-summary', profile?.id, today, isOwner],
    queryFn: async () => {
      const count = async (req: PromiseLike<{ count: number | null; error: unknown }>) => {
        const { count: n, error } = await req
        if (error) throw error
        return n ?? 0
      }
      const jobs = () => supabase.from('jobs').select('id', { count: 'exact', head: true }).is('deleted_at', null)
      const tests = () => supabase.from('tests').select('id', { count: 'exact', head: true }).is('deleted_at', null)
      const monthStart = `${today.slice(0, 7)}-01`
      const monthEnd = addDays(`${addDays(monthStart, 32).slice(0, 7)}-01`, -1)
      const due = () => supabase.from('assemblies').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'active')
      const [mine, retest, review, unassigned, returned, dueMonth, overdue, toSend] = await Promise.all([
        count(jobs().eq('assigned_tester_id', profile!.id).eq('scheduled_date', today).neq('status', 'cancelled')),
        count(jobs().eq('status', 'needs_retest')),
        isOwner ? count(tests().eq('review_status', 'awaiting_review')) : Promise.resolve(0),
        isOwner ? count(jobs().is('assigned_tester_id', null).in('status', ['scheduled', 'confirmed'])) : Promise.resolve(0),
        count(tests().eq('tester_id', profile!.id).eq('review_status', 'returned')),
        isOwner ? count(due().gte('next_due_date', today).lte('next_due_date', monthEnd)) : Promise.resolve(0),
        isOwner ? count(due().lt('next_due_date', today)) : Promise.resolve(0),
        isOwner ? count(supabase.from('submissions').select('id', { count: 'exact', head: true }).is('deleted_at', null).in('status', ['queued', 'rejected'])) : Promise.resolve(0),
      ])
      return { mine, retest, review, unassigned, returned, dueMonth, overdue, toSend }
    },
  })
  const d = q.data
  const tiles: { label: string; value: number | undefined; to: string; show: boolean }[] = [
    { label: 'My stops today', value: d?.mine, to: '/today', show: true },
    { label: 'Tests awaiting review', value: d?.review, to: '/review', show: isOwner },
    { label: 'Tests returned to you', value: d?.returned, to: '/review', show: !isOwner },
    { label: 'Reports to send', value: d?.toSend, to: '/submissions', show: isOwner },
    { label: 'Due this month', value: d?.dueMonth, to: '/due', show: isOwner },
    { label: 'Overdue', value: d?.overdue, to: '/due?view=overdue', show: isOwner },
    { label: 'Jobs needing a retest', value: d?.retest, to: '/jobs', show: true },
    { label: 'Scheduled jobs with no tester', value: d?.unassigned, to: '/jobs', show: isOwner },
  ]
  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.filter((t) => t.show).map((t) => (
        <Link key={t.label} to={t.to} className="card flex min-h-20 flex-col justify-between hover:border-brand-600">
          <span className="text-3xl font-bold text-slate-900">{t.value ?? '…'}</span>
          <span className="text-sm text-slate-600">{t.label}</span>
        </Link>
      ))}
    </section>
  )
}

interface Alert { key: string; who: string; what: string; result: ComplianceResult; kind: 'cert' | 'kit'; link: string }

export function HomePage() {
  const { profile, organization, isOwner } = useAuth()
  const ruleSet = useRuleSet()
  const today = todayIn(organization?.timezone)

  // Owner: everyone's credentials. Tester: RLS returns only their own kits.
  const data = useQuery({
    queryKey: ['team-compliance', organization?.id, isOwner],
    queryFn: async () => {
      const people = supabase.from('profiles').select('*').eq('active', true).is('deleted_at', null)
      const { data: profiles, error } = isOwner ? await people : await people.eq('id', profile!.id)
      if (error) throw error
      const { data: kits, error: kErr } = await supabase.from('test_kits').select('*').eq('active', true).is('deleted_at', null)
      if (kErr) throw kErr
      return { profiles: profiles as Profile[], kits: kits as TestKit[] }
    },
  })

  if (data.isLoading || ruleSet.isLoading) return <Loading />
  const rules = ruleSet.data ?? { calibration_max_age_days: 365, expiry_alert_days: [60, 30] }

  const alerts: Alert[] = []
  for (const p of data.data?.profiles ?? []) {
    const link = p.id === profile?.id ? '/me' : `/settings/team/${p.id}`
    const cert = certStatus(p.bat_cert_expiry, today, rules)
    if (cert.status !== 'ok' && (p.role === 'tester' || p.bat_cert_number)) {
      alerts.push({ key: `cert-${p.id}`, who: p.name, what: 'BAT certification', result: cert, kind: 'cert', link })
    }
    for (const k of (data.data?.kits ?? []).filter((k) => k.user_id === p.id)) {
      const kit = kitCalibrationStatus(k.last_lab_verification_date, today, rules)
      if (kit.status !== 'ok') alerts.push({ key: `kit-${k.id}`, who: p.name, what: `Test kit ${k.make} ${k.serial_number}`, result: kit, kind: 'kit', link })
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`Hi, ${profile?.name.split(' ')[0] ?? ''}`} subtitle={organization?.name} />
      <WorkSummary />

      <section className="card">
        <h2 className="mb-3 text-lg font-semibold">Certifications and test kits</h2>
        {alerts.length === 0 ? (
          <p className="text-green-800">Everything is current.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {alerts.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link to={a.link} className="min-h-11 flex flex-col justify-center hover:underline">
                  <span className="font-medium">{a.what}</span>
                  {isOwner && <span className="text-sm text-slate-600">{a.who}</span>}
                </Link>
                <ComplianceBadge result={a.result} kind={a.kind} />
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-500">Tests can't be signed with an expired certification or a kit verified more than {rules.calibration_max_age_days} days earlier.</p>
      </section>

    </div>
  )
}
