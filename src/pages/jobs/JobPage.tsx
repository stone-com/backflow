import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { addressLine, blankToNull } from '../../lib/format'
import { formatDateTime } from '../../lib/dates'
import { appleMapsUrl, googleMapsUrl, isAppleDevice, JOB_STATUSES, JOB_TYPE_LABELS, whenLabel, windowLabel } from '../../lib/jobs'
import type { Assembly, Customer, Job, Profile, SearchHit, Site, Test } from '../../lib/types'
import { ErrorNote, Field, Loading, PageHeader, SavedNote } from '../../components/ui'
import { SelectField, TextArea, TextField } from '../../components/form'
import { useDraft } from '../../lib/useDraft'
import { JobStatusBadge } from './JobsPage'
import { useOffersRepairs } from '../../lib/services'
import { hasCoords, StopsMap } from '../../components/StopsMap'

type SiteFull = Site & { customer: Customer }
type JobTest = Pick<Test, 'id' | 'assembly_id' | 'review_status' | 'overall_result' | 'initial_result' | 'tester_id' | 'deleted_at'>

export function JobPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const siteParam = params.get('site')
  if (!id && !siteParam) return <NewJobSitePicker />
  return <JobLoader id={id ?? null} siteId={siteParam} />
}

function NewJobSitePicker() {
  const [text, setText] = useState('')
  const q = useQuery({
    queryKey: ['job-site-search', text],
    enabled: text.trim().length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_records', { p_query: text.trim(), p_limit: 20 })
      if (error) throw error
      return data as SearchHit[]
    },
  })
  const sites = (q.data ?? []).filter((h) => h.site_id || h.kind === 'site')
  return (
    <div className="space-y-6">
      <PageHeader title="New job" subtitle="Find the site to visit by customer name, address, serial or meter #." />
      <section className="card space-y-3">
        <input className="input" autoFocus placeholder="Search…" value={text} onChange={(e) => setText(e.target.value)} />
        <ErrorNote error={q.error} />
        <ul className="divide-y divide-slate-100">
          {sites.map((h) => (
            <li key={`${h.kind}-${h.id}`}>
              <Link to={`/jobs/new?site=${h.kind === 'site' ? h.id : h.site_id}`} className="block min-h-11 py-2 hover:bg-slate-50">
                <span className="block font-medium">{h.title}</span>
                <span className="block text-sm text-slate-600">{h.subtitle}</span>
              </Link>
            </li>
          ))}
        </ul>
        {text.trim().length >= 2 && !q.isLoading && sites.length === 0 && <p className="text-slate-600">No sites found.</p>}
      </section>
    </div>
  )
}

function JobLoader({ id, siteId }: { id: string | null; siteId: string | null }) {
  const { isOwner } = useAuth()
  const q = useQuery({
    queryKey: ['job', id ?? `new-${siteId}`],
    queryFn: async () => {
      let job: Job | null = null
      if (id) {
        const j = await supabase.from('jobs').select('*').eq('id', id).maybeSingle()
        if (j.error) throw j.error
        job = j.data as Job | null
        if (!job) return null
      }
      const sid = job?.site_id ?? siteId!
      const [s, a, ja, t, testers] = await Promise.all([
        supabase.from('sites').select('*, customer:customers(*)').eq('id', sid).maybeSingle(),
        supabase.from('assemblies').select('*').eq('site_id', sid).is('deleted_at', null).order('status').order('assembly_type'),
        id ? supabase.from('job_assemblies').select('assembly_id').eq('job_id', id).is('deleted_at', null) : Promise.resolve({ data: [], error: null }),
        id ? supabase.from('tests').select('id, assembly_id, review_status, overall_result, initial_result, tester_id, deleted_at').eq('job_id', id).is('deleted_at', null).is('amended_by_test_id', null)
          : Promise.resolve({ data: [], error: null }),
        isOwner ? supabase.from('profiles').select('id, name, role, bat_cert_number').eq('active', true).is('deleted_at', null).order('name')
          : Promise.resolve({ data: [], error: null }),
      ])
      for (const r of [s, a, ja, t, testers]) if (r.error) throw r.error
      return {
        job, site: s.data as SiteFull | null, assemblies: a.data as Assembly[],
        jobAssemblyIds: (ja.data as { assembly_id: string }[]).map((x) => x.assembly_id),
        tests: t.data as JobTest[], testers: testers.data as Pick<Profile, 'id' | 'name' | 'role' | 'bat_cert_number'>[],
      }
    },
  })
  if (q.isLoading) return <Loading />
  if (!q.data?.site) return <ErrorNote error={q.error ?? 'Job not found.'} />
  const { job, site } = q.data
  return (
    <div className="space-y-6">
      <PageHeader
        title={job ? `Job #${job.job_number}` : 'New job'}
        subtitle={<>
          <Link to={`/sites/${site.id}`} className="text-brand-700 underline">{site.facility_name ? `${site.facility_name}, ` : ''}{addressLine(site)}</Link>
          {' · '}<Link to={`/customers/${site.customer.id}`} className="text-brand-700 underline">{site.customer.name}</Link>
        </>}
        actions={job ? <JobStatusBadge status={job.status} /> : undefined} />
      {job && <FieldPanel job={job} site={site} assemblies={q.data.assemblies} jobAssemblyIds={q.data.jobAssemblyIds} tests={q.data.tests} />}
      {isOwner && <JobForm key={job?.id ?? 'new'} job={job} site={site} assemblies={q.data.assemblies}
        jobAssemblyIds={q.data.jobAssemblyIds} tests={q.data.tests} testers={q.data.testers} />}
      {!isOwner && job?.notes && <section className="card"><h2 className="font-semibold">Notes from the office</h2><p className="whitespace-pre-wrap">{job.notes}</p></section>}
    </div>
  )
}

const testLabel = (t: JobTest | undefined) =>
  !t ? 'Not tested' : t.review_status === 'draft' ? 'Draft, not signed'
  : `${t.overall_result === 'pass' ? 'Passed' : t.overall_result === 'fail' ? 'Failed' : 'Signed'} · ${t.review_status === 'approved' ? 'approved' : t.review_status === 'returned' ? 'returned to tester' : 'awaiting review'}`

/** What the tester uses on site: access info, navigation, arrival, and the assemblies to test. */
function FieldPanel({ job, site, assemblies, jobAssemblyIds, tests }: { job: Job; site: SiteFull; assemblies: Assembly[]; jobAssemblyIds: string[]; tests: JobTest[] }) {
  const { profile, isOwner } = useAuth()
  const qc = useQueryClient()
  const mine = job.assigned_tester_id === profile?.id
  const onJob = assemblies.filter((a) => jobAssemblyIds.includes(a.id))
  const others = assemblies.filter((a) => !jobAssemblyIds.includes(a.id) && a.status === 'active')

  const stamp = useMutation({
    mutationFn: async (field: 'arrived_at' | 'left_at') => {
      const { error } = await supabase.from('jobs').update({ [field]: new Date().toISOString() }).eq('id', job.id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['job', job.id] }),
  })
  const addToVisit = useMutation({
    mutationFn: async (assemblyId: string) => {
      const { error } = await supabase.from('job_assemblies').insert({ organization_id: job.organization_id, job_id: job.id, assembly_id: assemblyId })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['job', job.id] }),
  })
  const canTest = (mine || isOwner) && !['cancelled', 'completed'].includes(job.status)

  return (
    <>
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold">{whenLabel(job)}{windowLabel(job) ? ` · ${windowLabel(job)}` : ''}</div>
            <div className="text-sm text-slate-600">{JOB_TYPE_LABELS[job.job_type] ?? job.job_type}{job.stop_order ? ` · Stop ${job.stop_order}` : ''}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a className="btn-primary" href={googleMapsUrl(site)} target="_blank" rel="noreferrer">Navigate</a>
            {isAppleDevice() && <a className="btn-secondary" href={appleMapsUrl(site)} target="_blank" rel="noreferrer">Apple Maps</a>}
          </div>
        </div>
        {hasCoords(site) && <StopsMap className="h-56" stops={[{ id: site.id, lat: site.lat!, lng: site.lng!, label: `${site.facility_name || site.street}, ${site.city ?? ''}` }]} />}
        <SiteAccess site={site} />
        {mine && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-sm">
            {job.arrived_at ? <span>Arrived {formatDateTime(job.arrived_at)}</span>
              : <button className="btn-secondary" disabled={stamp.isPending} onClick={() => stamp.mutate('arrived_at')}>I've arrived</button>}
            {job.arrived_at && (job.left_at ? <span>Left {formatDateTime(job.left_at)}</span>
              : <button className="btn-secondary" disabled={stamp.isPending} onClick={() => stamp.mutate('left_at')}>Leaving now</button>)}
          </div>
        )}
        <ErrorNote error={stamp.error} />
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Assemblies to test</h2>
          {canTest && <Link to={`/sites/${site.id}/assemblies/new?job=${job.id}`} className="btn-secondary">Add a new assembly</Link>}
        </div>
        {onJob.length === 0 && <p className="text-slate-600">No assemblies on this job yet.</p>}
        <ul className="divide-y divide-slate-100">
          {onJob.map((a) => {
            const t = tests.find((x) => x.assembly_id === a.id)
            const signed = t && (t.review_status === 'awaiting_review' || t.review_status === 'approved')
            // A returned test (or a correction) can be fixed even after the job was closed.
            const mineToEdit = t?.review_status === 'returned' ? t.tester_id === profile?.id
              : canTest && a.status === 'active' && (!t || t.tester_id === profile?.id)
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <Link to={`/assemblies/${a.id}?job=${job.id}`} className="min-w-0 hover:underline">
                  <span className="block font-medium">{a.assembly_type} · {[a.manufacturer, a.model].filter(Boolean).join(' ') || 'Make unknown'}{a.size ? ` · ${a.size}"` : ''}</span>
                  <span className="block text-sm text-slate-600">{[a.serial_number ? `SN ${a.serial_number}` : 'No serial', a.location].filter(Boolean).join(' · ')}</span>
                  <span className={`block text-sm ${t?.overall_result === 'fail' ? 'text-red-700' : t?.overall_result === 'pass' ? 'text-green-800' : 'text-slate-500'}`}>{testLabel(t)}</span>
                </Link>
                {signed || (t && !mineToEdit) ? <Link to={`/tests/${t!.id}`} className="btn-secondary">View test</Link>
                  : mineToEdit
                    ? <Link to={`/jobs/${job.id}/test/${a.id}`} className="btn-primary">{!t ? 'Start test' : t.review_status === 'returned' ? 'Fix and re-sign' : 'Continue test'}</Link>
                    : null}
              </li>
            )
          })}
        </ul>
        {canTest && others.length > 0 && (
          <div className="border-t border-slate-100 pt-3">
            <h3 className="mb-1 text-sm font-semibold text-slate-700">Other assemblies at this site</h3>
            <ul className="divide-y divide-slate-100">
              {others.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-sm">{a.assembly_type} · {a.serial_number ? `SN ${a.serial_number}` : 'No serial'}{a.location ? ` · ${a.location}` : ''}</span>
                  <button className="btn-secondary" disabled={addToVisit.isPending} onClick={() => addToVisit.mutate(a.id)}>Add to this visit</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ErrorNote error={addToVisit.error} />
      </section>
    </>
  )
}

export function SiteAccess({ site }: { site: Site & { customer?: Pick<Customer, 'name' | 'phone'> | null } }) {
  const contact = site.contact_name || site.contact_phone ? [site.contact_name, site.contact_phone].filter(Boolean).join(', ')
    : site.customer?.phone ? `${site.customer.name}, ${site.customer.phone}` : null
  const rows: [string, string | null][] = [
    ['Gate code', site.gate_code], ['Access', site.access_notes], ['Preferred time', site.preferred_time_window], ['Contact', contact],
  ]
  return (
    <div className="space-y-2">
      {(site.hazard_warnings || site.confined_space) && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-950">
          {[site.hazard_warnings, site.confined_space ? 'Confined space' : null].filter(Boolean).join(' · ')}
        </div>
      )}
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-medium text-slate-600">{k}</dt>
            <dd className="whitespace-pre-wrap">{k === 'Contact' && site.contact_phone ? <a className="text-brand-700 underline" href={`tel:${site.contact_phone}`}>{v}</a> : v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

type JobDraft = Pick<Job, 'job_type' | 'status' | 'assigned_tester_id' | 'scheduled_date' | 'target_month' | 'window_start' | 'window_end' |
  'stop_order' | 'estimated_minutes' | 'legacy_job_number' | 'notes'>

function JobForm({ job, site, assemblies, jobAssemblyIds, tests, testers }: {
  job: Job | null; site: SiteFull; assemblies: Assembly[]; jobAssemblyIds: string[]; tests: JobTest[]
  testers: Pick<Profile, 'id' | 'name' | 'role' | 'bat_cert_number'>[]
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { draft, set } = useDraft<JobDraft>(job ? {
    job_type: job.job_type, status: job.status, assigned_tester_id: job.assigned_tester_id, scheduled_date: job.scheduled_date,
    target_month: job.target_month, window_start: job.window_start?.slice(0, 5) ?? null, window_end: job.window_end?.slice(0, 5) ?? null,
    stop_order: job.stop_order, estimated_minutes: job.estimated_minutes, legacy_job_number: job.legacy_job_number, notes: job.notes,
  } : {
    job_type: 'backflow_test', status: 'scheduled', assigned_tester_id: null, scheduled_date: null, target_month: null,
    window_start: null, window_end: null, stop_order: null, estimated_minutes: null, legacy_job_number: null, notes: null,
  })
  const active = assemblies.filter((a) => a.status === 'active')
  const [chosen, setChosen] = useState<string[]>(job ? jobAssemblyIds : active.map((a) => a.id))
  const [saved, setSaved] = useState(false)
  const tested = new Set(tests.map((t) => t.assembly_id))

  const save = useMutation({
    mutationFn: async () => {
      const row = blankToNull({ ...draft }) as Record<string, unknown>
      if (row.target_month && typeof row.target_month === 'string' && row.target_month.length === 7) row.target_month = `${row.target_month}-01`
      if (row.scheduled_date && !row.target_month) row.target_month = `${String(row.scheduled_date).slice(0, 7)}-01`
      if (row.status === 'confirmed' && job?.status !== 'confirmed') row.confirmed_at = new Date().toISOString()
      let jobId = job?.id
      if (job) {
        const { error } = await supabase.from('jobs').update(row).eq('id', job.id)
        if (error) throw error
      } else {
        const { data, error } = await supabase.from('jobs').insert({ ...row, organization_id: site.organization_id, site_id: site.id }).select('id').single()
        if (error) throw error
        jobId = data.id
      }
      const add = chosen.filter((a) => !jobAssemblyIds.includes(a))
      const remove = jobAssemblyIds.filter((a) => !chosen.includes(a))
      if (add.length) {
        const { error } = await supabase.from('job_assemblies').insert(add.map((assembly_id) => ({ organization_id: site.organization_id, job_id: jobId, assembly_id })))
        if (error) throw error
      }
      if (remove.length) {
        const { error } = await supabase.from('job_assemblies').update({ deleted_at: new Date().toISOString() })
          .eq('job_id', jobId!).in('assembly_id', remove).is('deleted_at', null)
        if (error) throw error
      }
      return jobId!
    },
    onSuccess: (jobId) => {
      qc.invalidateQueries({ queryKey: ['jobs'] }); qc.invalidateQueries({ queryKey: ['job', jobId] }); qc.invalidateQueries({ queryKey: ['today'] })
      if (!job) navigate(`/jobs/${jobId}`, { replace: true })
      else { setSaved(true); setTimeout(() => setSaved(false), 2500) }
    },
  })
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('jobs').update({ deleted_at: new Date().toISOString() }).eq('id', job!.id)
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['jobs'] }); navigate('/jobs') },
  })

  const p = { draft, set }
  const offersRepairs = useOffersRepairs()
  const typeOptions = Object.entries(JOB_TYPE_LABELS).filter(([v]) => v !== 'repair' || offersRepairs || draft.job_type === 'repair')
    .map(([value, label]) => ({ value, label }))
  const testerOptions = testers.map((t) => ({ value: t.id, label: `${t.name}${t.role === 'owner' ? ' (owner)' : ''}${t.bat_cert_number ? '' : ' · no BAT cert on file'}` }))
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">{job ? 'Job details' : 'Plan the visit'}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField {...p} k="job_type" label="Type" options={typeOptions} />
          <SelectField {...p} k="status" label="Status" options={JOB_STATUSES} />
          <SelectField {...p} k="assigned_tester_id" label="Tester" allowEmpty="Not assigned" options={testerOptions} />
          <TextField {...p} k="scheduled_date" label="Date" type="date" />
          <Field label="Or month" hint="When there's no exact date yet.">
            <input className="input" type="month" value={draft.target_month?.slice(0, 7) ?? ''} onChange={(e) => set('target_month', e.target.value || null)} />
          </Field>
          <TextField {...p} k="stop_order" label="Stop # on the day" type="number" inputMode="numeric" />
          <TextField {...p} k="window_start" label="Arrive after" type="time" />
          <TextField {...p} k="window_end" label="Arrive before" type="time" />
          <TextField {...p} k="estimated_minutes" label="Minutes on site" type="number" inputMode="numeric" />
          <TextField {...p} k="legacy_job_number" label="Old job #" hint="From the Old Job Tracker, if any." />
        </div>
        <TextArea {...p} k="notes" label="Notes for the tester" />
      </section>

      <section className="card space-y-2">
        <h2 className="text-lg font-semibold">Assemblies on this job</h2>
        {active.length === 0 && <p className="text-slate-600">This site has no active assemblies. <Link className="text-brand-700 underline" to={`/sites/${site.id}/assemblies/new`}>Add one</Link>.</p>}
        {active.map((a) => (
          <label key={a.id} className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={chosen.includes(a.id)} disabled={tested.has(a.id)}
              onChange={(e) => setChosen((c) => (e.target.checked ? [...c, a.id] : c.filter((x) => x !== a.id)))} />
            <span>{a.assembly_type} · {a.serial_number ? `SN ${a.serial_number}` : 'No serial'}{a.location ? ` · ${a.location}` : ''}
              {tested.has(a.id) && <span className="text-sm text-slate-500"> (has a test)</span>}</span>
          </label>
        ))}
      </section>

      <ErrorNote error={save.error ?? remove.error} />
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50/95 py-3">
        <button className="btn-primary" disabled={save.isPending}>{job ? 'Save' : 'Create job'}</button>
        <SavedNote show={saved} />
        {job && tests.length === 0 && <button type="button" className="btn-secondary ml-auto" disabled={remove.isPending}
          onClick={() => { if (window.confirm('Delete this job? It is hidden, not erased.')) remove.mutate() }}>Delete</button>}
      </div>
    </form>
  )
}
