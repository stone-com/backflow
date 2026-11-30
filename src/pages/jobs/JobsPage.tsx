import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { JOB_STATUSES, JOB_STATUS_STYLE, JOB_TYPE_LABELS, jobStatusLabel, whenLabel } from '../../lib/jobs'
import type { Job, JobStatus, Profile } from '../../lib/types'
import { ErrorNote, Field, Loading, PageHeader } from '../../components/ui'

export type JobRow = Job & {
  site: { id: string; street: string; city: string | null; facility_name: string | null; customer: { id: string; name: string } | null } | null
  tester: { id: string; name: string } | null
  job_assemblies: { assembly_id: string; deleted_at: string | null }[]
  tests: { id: string; assembly_id: string; review_status: string; overall_result: string | null; deleted_at: string | null; amended_by_test_id: string | null }[]
}

export const JOB_ROW_SELECT = '*, site:sites(id, street, city, facility_name, customer:customers(id, name)), tester:profiles(id, name), job_assemblies(assembly_id, deleted_at), tests(id, assembly_id, review_status, overall_result, deleted_at, amended_by_test_id)'

/** "2 of 3 signed" for a job's assemblies. */
export function testProgress(j: Pick<JobRow, 'job_assemblies' | 'tests'>): { total: number; signed: number; drafts: number } {
  const ids = new Set(j.job_assemblies.filter((a) => !a.deleted_at).map((a) => a.assembly_id))
  // An amended test is superseded by its amendment; only the newest one counts.
  const tests = j.tests.filter((t) => !t.deleted_at && !t.amended_by_test_id && ids.has(t.assembly_id))
  const open = (s: string) => s === 'draft' || s === 'returned'
  return { total: ids.size, signed: tests.filter((t) => !open(t.review_status)).length, drafts: tests.filter((t) => open(t.review_status)).length }
}

const OPEN = 'open'

export function JobsPage() {
  const { isOwner } = useAuth()
  const [status, setStatus] = useState<string>(OPEN)
  const [tester, setTester] = useState('')

  const testers = useQuery({
    queryKey: ['testers'],
    enabled: isOwner,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, name, role').eq('active', true).is('deleted_at', null).order('name')
      if (error) throw error
      return data as Pick<Profile, 'id' | 'name' | 'role'>[]
    },
  })

  const q = useQuery({
    queryKey: ['jobs', status, tester],
    queryFn: async () => {
      let req = supabase.from('jobs').select(JOB_ROW_SELECT).is('deleted_at', null)
      if (status === OPEN) req = req.not('status', 'in', '(completed,cancelled)')
      else if (status) req = req.eq('status', status)
      if (tester === 'none') req = req.is('assigned_tester_id', null)
      else if (tester) req = req.eq('assigned_tester_id', tester)
      const { data, error } = await req
        .order('scheduled_date', { ascending: true, nullsFirst: false })
        .order('target_month', { ascending: true, nullsFirst: false })
        .order('stop_order', { ascending: true, nullsFirst: false })
        .limit(500)
      if (error) throw error
      return data as unknown as JobRow[]
    },
  })

  return (
    <div className="space-y-6">
      <PageHeader title="Jobs" subtitle={isOwner ? 'Every visit, with its status.' : 'Visits assigned to you.'}
        actions={isOwner ? <Link to="/jobs/new" className="btn-primary">New job</Link> : undefined} />

      <section className="card grid gap-3 sm:grid-cols-3">
        <Field label="Status">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value={OPEN}>Open (not completed or cancelled)</option>
            <option value="">All</option>
            {JOB_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        {isOwner && (
          <Field label="Tester">
            <select className="input" value={tester} onChange={(e) => setTester(e.target.value)}>
              <option value="">Everyone</option>
              <option value="none">Not assigned</option>
              {testers.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
        )}
      </section>

      <ErrorNote error={q.error} />
      {q.isLoading ? <Loading /> : (
        <section className="card">
          {q.data?.length === 0 ? <p className="text-slate-600">No jobs match.</p> : (
            <ul className="divide-y divide-slate-100">
              {q.data?.map((j) => <JobListItem key={j.id} job={j} showTester={isOwner} />)}
            </ul>
          )}
          {q.data?.length === 500 && <p className="mt-2 text-sm text-slate-500">Showing the first 500. Narrow the filters to see more.</p>}
        </section>
      )}

      {isOwner && <LegacyFlagsCard />}
    </div>
  )
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <span className={`badge ${JOB_STATUS_STYLE[status]}`}>{jobStatusLabel(status)}</span>
}

function JobListItem({ job: j, showTester }: { job: JobRow; showTester: boolean }) {
  const p = testProgress(j)
  return (
    <li>
      <Link to={`/jobs/${j.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-3 hover:bg-slate-50">
        <span className="min-w-0">
          <span className="block font-medium">{j.site?.facility_name || j.site?.street || 'Site'}{j.site?.city ? `, ${j.site.city}` : ''}</span>
          <span className="block text-sm text-slate-600">
            {[`#${j.job_number}`, j.site?.customer?.name, JOB_TYPE_LABELS[j.job_type] ?? j.job_type, whenLabel(j),
              showTester ? (j.tester?.name ?? 'Not assigned') : null].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {p.total > 0 && <span className="text-sm text-slate-600">{p.signed} of {p.total} tested</span>}
          <JobStatusBadge status={j.status} />
        </span>
      </Link>
    </li>
  )
}

interface FlagResult { jobs_created: number; assemblies: number; by_status: Record<string, number>; flags_not_understood: number; dry_run: boolean }

function LegacyFlagsCard() {
  const qc = useQueryClient()
  const [preview, setPreview] = useState<FlagResult | null>(null)
  const [done, setDone] = useState<FlagResult | null>(null)
  const run = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const { data, error } = await supabase.rpc('jobs_from_legacy_flags', { p_dry_run: dryRun })
      if (error) throw error
      return data as FlagResult
    },
    onSuccess: (r) => {
      if (r.dry_run) { setPreview(r); setDone(null) } else { setDone(r); setPreview(null); qc.invalidateQueries({ queryKey: ['jobs'] }) }
    },
  })
  const summary = (r: FlagResult) => Object.entries(r.by_status).map(([s, n]) => `${n} ${jobStatusLabel(s as JobStatus).toLowerCase()}`).join(', ')
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Jobs from imported flags</h2>
      <p className="text-sm text-slate-600">
        Turns the C / X / month / Auto flags from your spreadsheet into jobs: C becomes completed, X and Auto become confirmed,
        and a month becomes scheduled for that month. Assemblies at the same address share one job. Each assembly is only done once,
        so it's safe to run again after another import.
      </p>
      {preview && (
        <div className="rounded-lg bg-brand-50 p-3 text-sm">
          {preview.jobs_created === 0 ? 'Nothing new to create.' : <>This will create <strong>{preview.jobs_created} jobs</strong> for {preview.assemblies} assemblies ({summary(preview)}).</>}
          {preview.flags_not_understood > 0 && <> {preview.flags_not_understood} assemblies have a flag that wasn't understood and are left alone.</>}
        </div>
      )}
      {done && <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">Created {done.jobs_created} jobs ({summary(done) || 'none'}).</div>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={run.isPending} onClick={() => run.mutate(true)}>Preview</button>
        {preview && preview.jobs_created > 0 && <button className="btn-primary" disabled={run.isPending} onClick={() => run.mutate(false)}>Create {preview.jobs_created} jobs</button>}
      </div>
      <ErrorNote error={run.error} />
    </section>
  )
}
