import { useState, type ChangeEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import type { Purveyor, PurveyorSettings, ReportTemplate, SubmissionMethod } from '../../lib/types'
import { effectiveEmail, effectiveMethod } from '../../lib/purveyors'
import { ErrorNote, Field, Loading, PageHeader, SavedNote, Toggle } from '../../components/ui'

function usePurveyors() {
  return useQuery({
    queryKey: ['purveyors'],
    queryFn: async () => {
      const [p, s, t] = await Promise.all([
        supabase.from('purveyors').select('*').is('deleted_at', null).order('name'),
        supabase.from('purveyor_settings').select('*'),
        supabase.from('report_templates').select('id, organization_id, code, name, layout_type').eq('active', true).order('name'),
      ])
      if (p.error) throw p.error
      if (s.error) throw s.error
      if (t.error) throw t.error
      return { purveyors: p.data as Purveyor[], settings: s.data as PurveyorSettings[], templates: t.data as ReportTemplate[] }
    },
  })
}

export function PurveyorsPage() {
  const q = usePurveyors()
  const navigate = useNavigate()
  const { organization } = useAuth()
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from('purveyors')
        .insert({ organization_id: organization!.id, name: 'New purveyor' }).select('id').single()
      if (error) throw error
      const { error: e2 } = await supabase.from('purveyor_settings').insert({ organization_id: organization!.id, purveyor_id: data.id })
      if (e2) throw e2
      return data.id as string
    },
    onSuccess: (id) => navigate(`/settings/purveyors/${id}`),
  })

  return (
    <div>
      <PageHeader title="Purveyors" subtitle="Water systems that receive test reports, and how each one wants them."
        actions={<button className="btn-primary" onClick={() => create.mutate()} disabled={create.isPending}>Add purveyor</button>} />
      <ErrorNote error={create.error} />
      {q.isLoading ? <Loading /> : <ErrorNote error={q.error} />}
      <ul className="card divide-y divide-slate-100 p-0">
        {q.data?.purveyors.map((p) => {
          const s = q.data.settings.find((x) => x.purveyor_id === p.id)
          const method = effectiveMethod(p, s)
          const email = effectiveEmail(p, s)
          return (
            <li key={p.id}>
              <Link to={`/settings/purveyors/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-slate-50">
                <div>
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-sm text-slate-600">
                    {method === 'email' ? (email ? `Email: ${email}` : 'Email: no address yet') : `Portal: ${p.portal_name ?? 'not set'}`}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {p.verification_status === 'unverified' && <span className="badge bg-amber-100 text-amber-900">Unverified</span>}
                  {method === 'email' && (s?.live_sending
                    ? <span className="badge bg-green-100 text-green-800">Live</span>
                    : <span className="badge bg-slate-200 text-slate-700">Test mode</span>)}
                  {method === 'email' && !email && <span className="badge bg-red-100 text-red-800">Needs address</span>}
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

type PurveyorForm = Pick<Purveyor,
  'name' | 'pws_id' | 'type' | 'address' | 'phone' | 'website' | 'ccs_contact_name' | 'ccs_contact_email' |
  'default_submission_method' | 'submission_email' | 'portal_name' | 'portal_url' | 'report_template_id' |
  'requires_cert_and_kit_docs' | 'failed_test_rule' | 'file_failed_tests_immediately' | 'failed_repair_notice_days' |
  'due_rule_text' | 'requires_test_tag' | 'notes' | 'verification_status'>

export function PurveyorDetailPage() {
  const { id } = useParams()
  const q = usePurveyors()
  if (q.isLoading) return <Loading />
  const purveyor = q.data?.purveyors.find((p) => p.id === id)
  if (!purveyor) return <ErrorNote error={q.error ?? 'Purveyor not found.'} />
  const settings = q.data!.settings.find((s) => s.purveyor_id === id)
  return <PurveyorEditor key={purveyor.id} purveyor={purveyor} settings={settings} templates={q.data!.templates} />
}

function PurveyorEditor({ purveyor, settings, templates }: { purveyor: Purveyor; settings?: PurveyorSettings; templates: ReportTemplate[] }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { organization } = useAuth()
  const [form, setForm] = useState<PurveyorForm>(purveyor)
  const [s, setS] = useState({
    submission_email_override: settings?.submission_email_override ?? '',
    cc_customer_default: settings?.cc_customer_default ?? true,
    batch_sending: settings?.batch_sending ?? 'immediate',
    live_sending: settings?.live_sending ?? false,
    tester_account_notes: settings?.tester_account_notes ?? '',
  })
  const [saved, setSaved] = useState(false)
  const set = <K extends keyof PurveyorForm>(k: K, v: PurveyorForm[K]) => setForm((f) => ({ ...f, [k]: v }))
  const text = (k: keyof PurveyorForm) => ({
    value: (form[k] as string | null) ?? '',
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, (e.target.value || null) as never),
  })

  const destination = s.submission_email_override || form.submission_email
  const isEmail = form.default_submission_method === 'email'

  const save = useMutation({
    mutationFn: async () => {
      if (s.live_sending && isEmail && !destination) throw new Error('Add a submission email before switching this purveyor live.')
      const { error } = await supabase.from('purveyors').update({ ...form, name: form.name.trim() }).eq('id', purveyor.id)
      if (error) throw error
      const row = { ...s, submission_email_override: s.submission_email_override || null, tester_account_notes: s.tester_account_notes || null }
      const { error: e2 } = settings
        ? await supabase.from('purveyor_settings').update(row).eq('id', settings.id)
        : await supabase.from('purveyor_settings').insert({ ...row, organization_id: organization!.id, purveyor_id: purveyor.id })
      if (e2) throw e2
    },
    onSuccess: () => { setSaved(true); setTimeout(() => setSaved(false), 2500); qc.invalidateQueries({ queryKey: ['purveyors'] }) },
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('purveyors').update({ deleted_at: new Date().toISOString() }).eq('id', purveyor.id)
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['purveyors'] }); navigate('/settings/purveyors') },
  })

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <PageHeader title={form.name || 'Purveyor'} subtitle={<Link to="/settings/purveyors" className="text-brand-700 underline">Back to purveyors</Link>} />

      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">How reports are submitted</h2>
        <Field label="Method">
          <select className="input sm:max-w-xs" value={form.default_submission_method}
            onChange={(e) => set('default_submission_method', e.target.value as SubmissionMethod)}>
            <option value="email">Email the PDF</option>
            <option value="portal_assist">Enter in the purveyor's portal (copy-ready view)</option>
          </select>
        </Field>
        {isEmail ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Submission email"><input className="input" type="email" {...text('submission_email')} /></Field>
              <Field label="Override email (this company only)" hint="Leave blank to use the submission email.">
                <input className="input" type="email" value={s.submission_email_override}
                  onChange={(e) => setS({ ...s, submission_email_override: e.target.value })} />
              </Field>
            </div>
            <div className={`rounded-lg border p-3 ${s.live_sending ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`}>
              <Toggle checked={s.live_sending} onChange={(v) => setS({ ...s, live_sending: v })}
                label={s.live_sending ? 'Live: reports are emailed to this purveyor' : 'Test mode: reports go to the owner instead'} />
              <p className="text-sm text-slate-700">
                {s.live_sending
                  ? `Approved reports will be sent to ${destination ?? '(no address)'}. This can't be undone once sent.`
                  : `Test-mode emails go to ${organization?.owner_notification_email ?? 'the owner email in Company settings'}. Switch live once you've checked a few reports.`}
              </p>
            </div>
            <Toggle checked={form.requires_cert_and_kit_docs} onChange={(v) => set('requires_cert_and_kit_docs', v)}
              label="Attach the tester's cert card and kit verification" />
            <Toggle checked={s.cc_customer_default} onChange={(v) => setS({ ...s, cc_customer_default: v })} label="Copy the customer by default" />
            <Field label="Sending">
              <select className="input sm:max-w-xs" value={s.batch_sending} onChange={(e) => setS({ ...s, batch_sending: e.target.value as 'immediate' | 'daily' })}>
                <option value="immediate">As soon as a test is approved</option>
                <option value="daily">Once a day, in one batch</option>
              </select>
            </Field>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Portal name"><input className="input" {...text('portal_name')} /></Field>
              <Field label="Portal URL"><input className="input" type="url" {...text('portal_url')} /></Field>
            </div>
            <Field label="Notes about tester accounts"><textarea className="input min-h-20" value={s.tester_account_notes}
              onChange={(e) => setS({ ...s, tester_account_notes: e.target.value })} /></Field>
          </>
        )}
        <Field label="Report template">
          <select className="input sm:max-w-md" value={form.report_template_id ?? ''} onChange={(e) => set('report_template_id', e.target.value || null)}>
            <option value="">Generic WA report</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Rules</h2>
        <Toggle checked={form.file_failed_tests_immediately} onChange={(v) => set('file_failed_tests_immediately', v)} label="File failed tests right away" />
        <Toggle checked={form.requires_test_tag} onChange={(v) => set('requires_test_tag', v)} label="Requires a test tag on the assembly" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Notify if a failed assembly isn't repaired within (days)">
            <input className="input" type="number" inputMode="numeric" min={0} value={form.failed_repair_notice_days ?? ''}
              onChange={(e) => set('failed_repair_notice_days', e.target.value === '' ? null : Number(e.target.value))} />
          </Field>
          <Field label="Failed test rule (notes)"><input className="input" {...text('failed_test_rule')} /></Field>
        </div>
        <Field label="Due-date rule"><textarea className="input min-h-16" {...text('due_rule_text')} /></Field>
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><input className="input" required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="PWS ID"><input className="input" {...text('pws_id')} /></Field>
          <Field label="Type">
            <select className="input" value={form.type ?? ''} onChange={(e) => set('type', (e.target.value || null) as Purveyor['type'])}>
              <option value="">—</option><option value="city">City</option><option value="pud">PUD</option>
              <option value="water_company">Water company</option><option value="district">District</option><option value="other">Other</option>
            </select>
          </Field>
          <Field label="Phone"><input className="input" type="tel" {...text('phone')} /></Field>
          <Field label="Cross-connection contact"><input className="input" {...text('ccs_contact_name')} /></Field>
          <Field label="Contact email"><input className="input" type="email" {...text('ccs_contact_email')} /></Field>
          <Field label="Website"><input className="input" type="url" {...text('website')} /></Field>
          <Field label="Mailing address"><input className="input" {...text('address')} /></Field>
        </div>
        <Field label="Notes"><textarea className="input min-h-24" {...text('notes')} /></Field>
        <Toggle checked={form.verification_status === 'verified'} onChange={(v) => set('verification_status', v ? 'verified' : 'unverified')}
          label="I've confirmed these details with the purveyor" />
      </section>

      <ErrorNote error={save.error ?? remove.error} />
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50/95 py-3">
        <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        <SavedNote show={saved} />
        <button type="button" className="btn-secondary ml-auto" disabled={remove.isPending}
          onClick={() => { if (window.confirm(`Remove ${form.name}? Past reports keep their history.`)) remove.mutate() }}>Remove</button>
      </div>
    </form>
  )
}
