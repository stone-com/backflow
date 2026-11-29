import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useRuleSet } from '../../lib/useRuleSet'
import { NUMERIC_READINGS } from '../../lib/readings'
import { formatDateTime } from '../../lib/dates'
import type { AssemblyType, PassFailThreshold, RuleSet } from '../../lib/types'
import { ErrorNote, Field, Loading, PageHeader, SavedNote } from '../../components/ui'

export function RulesPage() {
  const ruleSet = useRuleSet()
  if (ruleSet.isLoading) return <Loading />
  if (!ruleSet.data) return <ErrorNote error={ruleSet.error ?? 'No rule set found for this jurisdiction.'} />
  return (
    <div className="space-y-6">
      <PageHeader title="Rules" subtitle={`${ruleSet.data.name}, version ${ruleSet.data.version}`} />
      <RuleSetEditor key={ruleSet.data.id} ruleSet={ruleSet.data} />
      <Thresholds ruleSet={ruleSet.data} />
      <section className="card">
        <h2 className="mb-2 text-lg font-semibold">Required report content</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {ruleSet.data.required_report_fields.map((f) => (
            <li key={f.key}>• {f.label}{f.optional ? ' (if applicable)' : ''}{f.applies_to ? ` — ${f.applies_to.join(', ')}` : ''}</li>
          ))}
        </ul>
        {ruleSet.data.source_notes && <p className="mt-3 text-xs text-slate-500">{ruleSet.data.source_notes}</p>}
      </section>
    </div>
  )
}

function RuleSetEditor({ ruleSet }: { ruleSet: RuleSet }) {
  const { organization } = useAuth()
  const qc = useQueryClient()
  const builtIn = ruleSet.organization_id === null
  const [days, setDays] = useState(ruleSet.calibration_max_age_days)
  const [alerts, setAlerts] = useState(ruleSet.expiry_alert_days.join(', '))
  const [statement, setStatement] = useState(ruleSet.certification_statement)
  const [saved, setSaved] = useState(false)

  const save = useMutation({
    mutationFn: async () => {
      const alertDays = alerts.split(',').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n > 0)
      const patch = { calibration_max_age_days: days, expiry_alert_days: alertDays, certification_statement: statement.trim() }
      if (builtIn) {
        // Customizing the built-in rule set makes a company copy; the built-in stays untouched.
        const { id: _id, organization_id: _o, ...rest } = ruleSet
        const { error } = await supabase.from('rule_sets').insert({
          ...rest, ...patch, organization_id: organization!.id, name: `${ruleSet.name} (${organization!.name})`,
        })
        if (error) throw error
      } else {
        const { error } = await supabase.from('rule_sets').update(patch).eq('id', ruleSet.id)
        if (error) throw error
      }
    },
    onSuccess: () => { setSaved(true); setTimeout(() => setSaved(false), 2500); qc.invalidateQueries({ queryKey: ['rule-set'] }) },
  })

  return (
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <h2 className="text-lg font-semibold">Certification and test kit rules</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Test kit verification valid for (days)" hint="WAC 246-292-034(6): within 12 months before the test.">
          <input className="input" type="number" inputMode="numeric" min={1} required value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </Field>
        <Field label="Expiry alerts (days before)" hint="Comma-separated, e.g. 60, 30">
          <input className="input" value={alerts} onChange={(e) => setAlerts(e.target.value)} />
        </Field>
      </div>
      <p className="text-sm text-slate-600">BAT certificates expire {ruleSet.cert_expiry_rule === 'dec31' ? 'on December 31 each year' : ruleSet.cert_expiry_rule}.</p>
      <Field label="Certification statement printed on reports" hint="Drafted from WAC 246-292-036(12). Please confirm the wording.">
        <textarea className="input min-h-28" required value={statement} onChange={(e) => setStatement(e.target.value)} />
      </Field>
      <ErrorNote error={save.error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>{builtIn ? 'Save as company rules' : 'Save'}</button>
        <SavedNote show={saved} />
      </div>
    </form>
  )
}

function Thresholds({ ruleSet }: { ruleSet: RuleSet }) {
  const { organization, profile } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['thresholds', ruleSet.id],
    queryFn: async () => {
      const [t, a] = await Promise.all([
        supabase.from('pass_fail_thresholds').select('*').eq('rule_set_id', ruleSet.id),
        supabase.from('assembly_types').select('*').eq('active', true).order('sort_order'),
      ])
      if (t.error) throw t.error
      if (a.error) throw a.error
      const all = t.data as (PassFailThreshold & { deleted_at: string | null })[]
      return { all, thresholds: all.filter((x) => !x.deleted_at), types: a.data as AssemblyType[] }
    },
  })
  const [type, setType] = useState('DCVA')
  const [reading, setReading] = useState('')
  const [operator, setOperator] = useState<PassFailThreshold['operator']>('>=')
  const [value, setValue] = useState('')

  const add = useMutation({
    mutationFn: async () => {
      const existing = q.data?.all.find((t) => t.assembly_type === type && t.reading_key === reading)
      const row = { operator, value: Number(value), deleted_at: null, confirmed_by: profile!.id, confirmed_at: new Date().toISOString() }
      const { error } = existing
        ? await supabase.from('pass_fail_thresholds').update(row).eq('id', existing.id)
        : await supabase.from('pass_fail_thresholds').insert({ ...row, organization_id: organization!.id, rule_set_id: ruleSet.id, assembly_type: type, reading_key: reading })
      if (error) throw error
    },
    onSuccess: () => { setValue(''); qc.invalidateQueries({ queryKey: ['thresholds', ruleSet.id] }) },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('pass_fail_thresholds').update({ deleted_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['thresholds', ruleSet.id] }),
  })

  if (q.isLoading) return <Loading />
  const types = q.data?.types ?? []
  const schema = types.find((t) => t.code === type)?.reading_schema ?? 'dcva'
  const readings = NUMERIC_READINGS[schema] ?? []
  const labelFor = (t: PassFailThreshold) => {
    const s = types.find((x) => x.code === t.assembly_type)?.reading_schema ?? ''
    return NUMERIC_READINGS[s]?.find((r) => r.key === t.reading_key)?.label ?? t.reading_key
  }

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Pass/fail thresholds</h2>
        <p className="text-sm text-slate-600">
          Optional. With no thresholds, the tester's pass/fail choice is final. When a threshold exists, the test form suggests
          a result and warns if the tester's choice disagrees. It never decides on its own.
        </p>
      </div>
      {ruleSet.organization_id === null && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Save the rules above as company rules first, then add thresholds here.</p>
      )}
      {q.data?.thresholds.length === 0 ? <p className="text-slate-600">No thresholds entered.</p> : (
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b text-slate-500"><th className="py-2">Type</th><th>Reading</th><th>Passes when</th><th>Confirmed</th><th /></tr></thead>
          <tbody>
            {q.data?.thresholds.map((t) => (
              <tr key={t.id} className="border-b border-slate-100">
                <td className="py-2 font-medium">{t.assembly_type}</td>
                <td>{labelFor(t)}</td>
                <td>{t.operator} {t.value} {t.unit}</td>
                <td className="text-slate-500">{t.confirmed_at ? formatDateTime(t.confirmed_at) : '—'}</td>
                <td className="text-right"><button className="text-red-700 underline min-h-11" onClick={() => remove.mutate(t.id)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ruleSet.organization_id !== null && (
        <form className="grid items-end gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
          <Field label="Assembly type">
            <select className="input" value={type} onChange={(e) => { setType(e.target.value); setReading('') }}>
              {types.filter((t) => t.testable).map((t) => <option key={t.code} value={t.code}>{t.code}</option>)}
            </select>
          </Field>
          <Field label="Reading">
            <select className="input" required value={reading} onChange={(e) => setReading(e.target.value)}>
              <option value="">Choose…</option>
              {readings.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </Field>
          <Field label="Passes when">
            <select className="input" value={operator} onChange={(e) => setOperator(e.target.value as PassFailThreshold['operator'])}>
              <option value=">=">at least (≥)</option><option value=">">more than (&gt;)</option>
              <option value="<=">at most (≤)</option><option value="<">less than (&lt;)</option>
            </select>
          </Field>
          <Field label="Value (psid)">
            <input className="input" type="number" inputMode="decimal" step="0.1" required value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <button className="btn-primary" disabled={add.isPending}>Save threshold</button>
        </form>
      )}
      <ErrorNote error={q.error ?? add.error ?? remove.error} />
    </section>
  )
}
