import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useRuleSet } from '../lib/useRuleSet'
import { certStatus, kitCalibrationStatus, type ComplianceResult } from '../lib/compliance'
import { todayIn } from '../lib/dates'
import type { Profile, TestKit } from '../lib/types'
import { ComplianceBadge, Loading, PageHeader } from '../components/ui'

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

      <section className="card text-slate-600">
        <h2 className="mb-1 text-lg font-semibold text-slate-900">Coming next</h2>
        <p>Customers, sites and assemblies with history, plus the spreadsheet import, arrive in the next release.</p>
      </section>
    </div>
  )
}
