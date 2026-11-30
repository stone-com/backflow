import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { addressLine, blankToNull, MONTH_NAMES } from '../../lib/format'
import { formatDate, formatDateTime } from '../../lib/dates'
import type { Assembly, AssemblyType, AuditEntry, LegacyTestRecord, Site, Test } from '../../lib/types'
import { Photos } from '../../components/Photos'
import { ErrorNote, Field, Loading, PageHeader, SavedNote } from '../../components/ui'
import { SelectField, TextArea, TextField, TriState } from '../../components/form'
import { useDraft } from '../../lib/useDraft'

type AssemblyDraft = Omit<Assembly, 'id' | 'organization_id' | 'site_id' | 'created_at' | 'deleted_at' | 'status' |
  'replaces_assembly_id' | 'replaced_by_assembly_id' | 'next_due_date'>

const EMPTY: AssemblyDraft = {
  assembly_type: 'DCVA', manufacturer: null, model: null, serial_number: null, size: null, location: null,
  hazard_type: null, hazard_degree: 'unknown', protection: 'unknown', wa_approved: null, usc_approved: null,
  proper_installation: null, proper_orientation: null, installation_status: 'existing', install_date: null,
  old_serial_number: null, meter_number: null, purveyor_assembly_id: null, bypass_manufacturer: null, bypass_model: null,
  bypass_serial_number: null, bypass_size: null, service_month: null, test_frequency_months: 12, legacy_status_flag: null, notes: null,
}

const SIZES = ['1/2', '3/4', '1', '1 1/4', '1 1/2', '2', '2 1/2', '3', '4', '6', '8', '10', '12']

type SiteWithCustomer = Site & { customer: { id: string; name: string } }

interface Linked { id: string; serial_number: string | null; assembly_type: string }

type AppTest = Pick<Test, 'id' | 'test_date' | 'overall_result' | 'initial_result' | 'review_status' | 'signer_name'>

/** When opened from a job (?job=), new and replacement assemblies join that visit. */
async function addToJob(jobId: string, assemblyId: string, organizationId: string) {
  const { error } = await supabase.from('job_assemblies').insert({ organization_id: organizationId, job_id: jobId, assembly_id: assemblyId })
  if (error && error.code !== '23505') throw error
}

export function AssemblyPage() {
  const { id, siteId } = useParams()
  const jobId = useSearchParams()[0].get('job')
  const isNew = !id
  const { isOwner } = useAuth()
  const q = useQuery({
    queryKey: ['assembly', id ?? `new-${siteId}`],
    queryFn: async () => {
      const types = await supabase.from('assembly_types').select('*').eq('active', true).order('sort_order')
      if (types.error) throw types.error
      let assembly: Assembly | null = null
      if (!isNew) {
        const a = await supabase.from('assemblies').select('*').eq('id', id!).maybeSingle()
        if (a.error) throw a.error
        assembly = a.data as Assembly | null
      }
      const s = await supabase.from('sites').select('*, customer:customers(id, name)').eq('id', assembly?.site_id ?? siteId!).maybeSingle()
      if (s.error) throw s.error
      const site = s.data as SiteWithCustomer | null
      let history: LegacyTestRecord[] = [], audit: AuditEntry[] = [], linked: Linked[] = [], tests: AppTest[] = []
      if (assembly) {
        const ids = [assembly.replaces_assembly_id, assembly.replaced_by_assembly_id].filter(Boolean) as string[]
        const [h, l, au, t] = await Promise.all([
          supabase.from('legacy_test_records').select('*').eq('assembly_id', assembly.id).order('test_date', { ascending: false }),
          ids.length ? supabase.from('assemblies').select('id, serial_number, assembly_type').in('id', ids) : Promise.resolve({ data: [], error: null }),
          isOwner ? supabase.from('audit_log').select('*').eq('entity', 'assemblies').eq('entity_id', assembly.id).order('id', { ascending: false }).limit(50)
            : Promise.resolve({ data: [], error: null }),
          supabase.from('tests').select('id, test_date, overall_result, initial_result, review_status, signer_name')
            .eq('assembly_id', assembly.id).is('deleted_at', null).order('test_date', { ascending: false }),
        ])
        if (h.error) throw h.error
        if (t.error) throw t.error
        history = h.data as LegacyTestRecord[]; linked = (l.data ?? []) as Linked[]; audit = (au.data ?? []) as AuditEntry[]
        tests = t.data as AppTest[]
      }
      return { assembly, site, types: types.data as AssemblyType[], history, linked, audit, tests }
    },
  })

  if (q.isLoading) return <Loading />
  if (!q.data?.site || (!isNew && !q.data.assembly)) return <ErrorNote error={q.error ?? 'Assembly not found.'} />
  const { assembly, site, types, history, linked, audit, tests } = q.data
  const title = assembly ? `${assembly.assembly_type}${assembly.serial_number ? ` · SN ${assembly.serial_number}` : ''}` : 'New assembly'

  return (
    <div className="space-y-6">
      <PageHeader title={title} subtitle={<>
        <Link to={`/sites/${site.id}`} className="text-brand-700 underline">{addressLine(site)}</Link>{' · '}
        <Link to={`/customers/${site.customer.id}`} className="text-brand-700 underline">{site.customer.name}</Link>
      </>} />
      {assembly && assembly.status !== 'active' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          This assembly was {assembly.status}.
          {linked.find((l) => l.id === assembly.replaced_by_assembly_id) && <> See the <Link className="text-brand-700 underline" to={`/assemblies/${assembly.replaced_by_assembly_id}`}>replacement</Link>.</>}
        </div>
      )}
      {jobId && <Link to={`/jobs/${jobId}`} className="btn-secondary">Back to the job</Link>}
      {assembly && <Timeline assembly={assembly} history={history} audit={audit} linked={linked} tests={tests} />}
      {assembly && <section className="card"><Photos target={{ organizationId: assembly.organization_id, siteId: assembly.site_id, assemblyId: assembly.id }} /></section>}
      {assembly?.status === 'active' && <ReplacePanel assembly={assembly} jobId={jobId} />}
      <AssemblyForm key={assembly?.id ?? 'new'} assembly={assembly} siteId={site.id} types={types} jobId={jobId} />
    </div>
  )
}

interface TimelineItem { key: string; date: string; sortKey: string; title: string; detail?: string; tone: 'pass' | 'fail' | 'info'; link?: string }

function Timeline({ assembly, history, audit, linked, tests }: { assembly: Assembly; history: LegacyTestRecord[]; audit: AuditEntry[]; linked: Linked[]; tests: AppTest[] }) {
  const items: TimelineItem[] = []
  const reviewText: Record<string, string> = { draft: 'Draft, not signed', awaiting_review: 'Awaiting review', returned: 'Returned to tester', approved: 'Approved' }
  for (const t of tests) {
    const r = t.overall_result ?? t.initial_result
    items.push({
      key: `t-${t.id}`, date: formatDate(t.test_date), sortKey: t.test_date,
      title: `Test${r ? `: ${r === 'pass' ? 'Passed' : 'Failed'}` : ''}`,
      detail: [t.signer_name && `Tester ${t.signer_name}`, reviewText[t.review_status]].filter(Boolean).join(' · '),
      tone: r === 'fail' ? 'fail' : r === 'pass' ? 'pass' : 'info', link: `/tests/${t.id}`,
    })
  }
  for (const h of history) {
    items.push({
      key: `h-${h.id}`, date: formatDate(h.test_date), sortKey: h.test_date ?? '0000',
      title: `Test${h.result ? `: ${h.result === 'pass' ? 'Passed' : 'Failed'}` : ''}`,
      detail: [h.tester_name && `Tester ${h.tester_name}`, h.legacy_job_number && `Job #${h.legacy_job_number}`, 'Imported history'].filter(Boolean).join(' · '),
      tone: h.result === 'fail' ? 'fail' : h.result === 'pass' ? 'pass' : 'info',
    })
  }
  const replaces = linked.find((l) => l.id === assembly.replaces_assembly_id)
  if (replaces) items.push({ key: 'replaces', date: formatDate(assembly.install_date ?? assembly.created_at.slice(0, 10)), sortKey: assembly.install_date ?? assembly.created_at,
    title: `Installed, replacing ${replaces.assembly_type}${replaces.serial_number ? ` SN ${replaces.serial_number}` : ''}`, tone: 'info', link: `/assemblies/${replaces.id}` })
  const by = linked.find((l) => l.id === assembly.replaced_by_assembly_id)
  if (by) {
    const when = audit.find((a) => a.action === 'update' && a.after?.status === 'replaced')?.created_at ?? assembly.created_at
    items.push({ key: 'replaced', date: formatDateTime(when), sortKey: when, title: `Replaced by ${by.assembly_type}${by.serial_number ? ` SN ${by.serial_number}` : ''}`, tone: 'info', link: `/assemblies/${by.id}` })
  }
  for (const a of audit) {
    if (a.action === 'insert') items.push({ key: `a-${a.id}`, date: formatDateTime(a.created_at), sortKey: a.created_at, title: 'Record created', tone: 'info' })
    if (a.action === 'update' && a.before && a.after) {
      const fields = Object.keys(a.after).filter((k) => !['updated_at', 'updated_by'].includes(k) && JSON.stringify(a.before![k]) !== JSON.stringify(a.after![k]))
      if (fields.length && !(fields.length <= 2 && fields.every((f) => ['status', 'replaced_by_assembly_id'].includes(f)))) {
        items.push({ key: `a-${a.id}`, date: formatDateTime(a.created_at), sortKey: a.created_at, title: 'Details changed', detail: fields.join(', ').replace(/_/g, ' '), tone: 'info' })
      }
    }
  }
  items.sort((x, y) => (x.sortKey < y.sortKey ? 1 : -1))

  const dot = { pass: 'bg-green-600', fail: 'bg-red-600', info: 'bg-slate-400' }
  return (
    <section className="card">
      <h2 className="mb-3 text-lg font-semibold">History</h2>
      {items.length === 0 ? <p className="text-slate-600">No history yet. Tests entered in the app will show here.</p> : (
        <ol className="relative ml-2 border-l border-slate-200">
          {items.map((i) => (
            <li key={i.key} className="mb-4 ml-4">
              <span className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full ${dot[i.tone]}`} aria-hidden />
              <div className="text-sm text-slate-500">{i.date}</div>
              <div className="font-medium">{i.link ? <Link to={i.link} className="text-brand-700 underline">{i.title}</Link> : i.title}</div>
              {i.detail && <div className="text-sm text-slate-600">{i.detail}</div>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function ReplacePanel({ assembly, jobId }: { assembly: Assembly; jobId: string | null }) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [n, setN] = useState({ manufacturer: '', model: '', serial_number: '', size: assembly.size ?? '', assembly_type: assembly.assembly_type, install_date: '' })
  const replace = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('replace_assembly', { p_old: assembly.id, p_new: blankToNull({ ...n }) })
      if (error) throw error
      if (jobId) await addToJob(jobId, data as string, assembly.organization_id)
      return data as string
    },
    onSuccess: (newId) => {
      qc.invalidateQueries({ queryKey: ['site', assembly.site_id] }); qc.invalidateQueries({ queryKey: ['assembly', assembly.id] })
      if (jobId) { qc.invalidateQueries({ queryKey: ['job', jobId] }); navigate(`/jobs/${jobId}`) } else navigate(`/assemblies/${newId}`)
    },
  })
  if (!open) return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn-secondary" onClick={() => setOpen(true)}>This assembly was replaced</button>
      <span className="text-sm text-slate-600">Use when a new assembly is found in its place (by anyone). The report needs the old serial.</span>
    </div>
  )
  return (
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); replace.mutate() }}>
      <h2 className="text-lg font-semibold">Record the new assembly</h2>
      <p className="text-sm text-slate-600">The current record is kept and marked replaced. Its serial number becomes the new one's "old S/N".</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Make"><input className="input" value={n.manufacturer} onChange={(e) => setN({ ...n, manufacturer: e.target.value })} /></Field>
        <Field label="Model"><input className="input" value={n.model} onChange={(e) => setN({ ...n, model: e.target.value })} /></Field>
        <Field label="Serial #"><input className="input" value={n.serial_number} onChange={(e) => setN({ ...n, serial_number: e.target.value })} /></Field>
        <Field label="Size (in)"><input className="input" list="sizes" value={n.size} onChange={(e) => setN({ ...n, size: e.target.value })} /></Field>
        <Field label="Installed on"><input className="input" type="date" value={n.install_date} onChange={(e) => setN({ ...n, install_date: e.target.value })} /></Field>
      </div>
      <ErrorNote error={replace.error} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={replace.isPending}>Save replacement</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  )
}

function AssemblyForm({ assembly, siteId, types, jobId }: { assembly: Assembly | null; siteId: string; types: AssemblyType[]; jobId: string | null }) {
  const { isOwner, organization } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { draft, set } = useDraft<AssemblyDraft>(assembly ? { ...EMPTY, ...assembly } : EMPTY)
  const [saved, setSaved] = useState(false)
  const isDetector = draft.assembly_type === 'DCDA' || draft.assembly_type === 'RPDA'

  const save = useMutation({
    mutationFn: async () => {
      const row = blankToNull({ ...draft })
      if (assembly) {
        const { error } = await supabase.from('assemblies').update(row).eq('id', assembly.id)
        if (error) throw error
        return assembly.id
      }
      const { data, error } = await supabase.from('assemblies').insert({ ...row, organization_id: organization!.id, site_id: siteId }).select('id').single()
      if (error) throw error
      if (jobId) await addToJob(jobId, data.id, organization!.id)
      return data.id as string
    },
    onSuccess: (aid) => {
      qc.invalidateQueries({ queryKey: ['assembly', aid] }); qc.invalidateQueries({ queryKey: ['site', siteId] })
      if (!assembly && jobId) { qc.invalidateQueries({ queryKey: ['job', jobId] }); navigate(`/jobs/${jobId}`, { replace: true }) }
      else if (!assembly) navigate(`/assemblies/${aid}`, { replace: true })
      else { setSaved(true); setTimeout(() => setSaved(false), 2500) }
    },
  })
  const remove = useMutation({
    mutationFn: async (mode: 'removed' | 'deleted') => {
      const patch = mode === 'removed' ? { status: 'removed' } : { deleted_at: new Date().toISOString() }
      const { error } = await supabase.from('assemblies').update(patch).eq('id', assembly!.id)
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['site', siteId] }); navigate(`/sites/${siteId}`) },
  })

  const p = { draft, set }
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <datalist id="sizes">{SIZES.map((s) => <option key={s} value={s} />)}</datalist>
      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Assembly</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField {...p} k="assembly_type" label="Type" options={types.map((t) => ({ value: t.code, label: `${t.code} · ${t.name}` }))} />
          <Field label="Size (inches)">
            <input className="input" list="sizes" inputMode="decimal" value={draft.size ?? ''} onChange={(e) => set('size', e.target.value)} />
          </Field>
          <TextField {...p} k="manufacturer" label="Make" />
          <TextField {...p} k="model" label="Model" />
          <TextField {...p} k="serial_number" label="Serial #" />
          <TextField {...p} k="location" label="Location" placeholder="e.g. front yard by meter" />
        </div>
        {isDetector && (
          <div className="grid gap-4 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
            <TextField {...p} k="bypass_manufacturer" label="Bypass make" />
            <TextField {...p} k="bypass_model" label="Bypass model" />
            <TextField {...p} k="bypass_serial_number" label="Bypass serial #" />
            <TextField {...p} k="bypass_size" label="Bypass size" />
          </div>
        )}
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Hazard and installation</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField {...p} k="hazard_type" label="Protects" placeholder="e.g. irrigation, boiler, fire sprinkler" />
          <SelectField {...p} k="hazard_degree" label="Degree of hazard"
            options={[{ value: 'unknown', label: 'Unknown' }, { value: 'high', label: 'High' }, { value: 'low', label: 'Low' }]} />
          <SelectField {...p} k="protection" label="Protection"
            options={[{ value: 'unknown', label: 'Unknown' }, { value: 'premises', label: 'Premises isolation' }, { value: 'in_premises', label: 'In-premises' }]} />
          <TriState {...p} k="wa_approved" label="WA approved assembly" />
          <TriState {...p} k="usc_approved" label="USC approved" />
          <TriState {...p} k="proper_installation" label="Properly installed" />
          <TriState {...p} k="proper_orientation" label="Approved orientation" />
          <SelectField {...p} k="installation_status" label="Installation"
            options={[{ value: 'existing', label: 'Existing' }, { value: 'new', label: 'New' }, { value: 'replacement', label: 'Replacement' }]} />
          <TextField {...p} k="install_date" label="Install date" type="date" />
          <TextField {...p} k="old_serial_number" label="Old S/N (replacements)" />
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Testing schedule and purveyor IDs</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField {...p} k="service_month" label="Service month" allowEmpty="Not set"
            options={MONTH_NAMES.map((m, i) => ({ value: String(i + 1), label: m }))} />
          <TextField {...p} k="test_frequency_months" label="Test every (months)" type="number" inputMode="numeric" />
          <TextField {...p} k="meter_number" label="Meter # (if specific to this assembly)" />
          <TextField {...p} k="purveyor_assembly_id" label="Purveyor's assembly ID" hint="e.g. DuPont Assembly ID, Washington Water Hazard ID / SPID" />
          {draft.legacy_status_flag && <Field label="Old status flag"><input className="input" disabled value={draft.legacy_status_flag} /></Field>}
        </div>
        <TextArea {...p} k="notes" label="Notes" />
      </section>

      <ErrorNote error={save.error ?? remove.error} />
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50/95 py-3">
        <button className="btn-primary" disabled={save.isPending}>{assembly ? 'Save' : 'Create assembly'}</button>
        <SavedNote show={saved} />
        {assembly && isOwner && assembly.status === 'active' && (
          <button type="button" className="btn-secondary ml-auto" disabled={remove.isPending}
            onClick={() => { if (window.confirm('Mark this assembly as removed from the site? Its history is kept.')) remove.mutate('removed') }}>
            Mark removed
          </button>
        )}
      </div>
    </form>
  )
}
