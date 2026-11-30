// Owner: assemblies coming due and overdue (spec M10), and jobs for them (Auto customers: confirmed).
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { addDays, formatDate, todayIn } from '../../lib/dates'
import { ErrorNote, Field, Loading, PageHeader } from '../../components/ui'

interface DueRow {
  id: string
  assembly_type: string
  serial_number: string | null
  next_due_date: string
  site: { id: string; street: string; city: string | null; purveyor: { name: string } | null; customer: { id: string; name: string; auto_renew_annual_service: boolean } | null } | null
  job_assemblies: { deleted_at: string | null; job: { id: string; job_number: string; status: string; deleted_at: string | null } | null }[]
}

const VIEWS = { overdue: 'Overdue', month: 'Due this month', upcoming: 'Next 60 days' } as const
type View = keyof typeof VIEWS

export function DuePage() {
  const { organization } = useAuth()
  const qc = useQueryClient()
  const today = todayIn(organization?.timezone)
  const [params, setParams] = useSearchParams()
  const view = (params.get('view') as View) in VIEWS ? (params.get('view') as View) : 'month'
  const monthEnd = addDays(`${addDays(`${today.slice(0, 7)}-01`, 32).slice(0, 7)}-01`, -1)
  const [through, setThrough] = useState(addDays(today, 30))
  const [preview, setPreview] = useState<{ jobs_created: number; auto_jobs: number; assemblies: number } | null>(null)

  const q = useQuery({
    queryKey: ['dashboard', 'due', view, today],
    queryFn: async () => {
      let req = supabase.from('assemblies')
        .select('id, assembly_type, serial_number, next_due_date, site:sites(id, street, city, purveyor:purveyors(name), customer:customers(id, name, auto_renew_annual_service)), job_assemblies(deleted_at, job:jobs(id, job_number, status, deleted_at))')
        .is('deleted_at', null).eq('status', 'active').not('next_due_date', 'is', null).order('next_due_date').limit(500)
      req = view === 'overdue' ? req.lt('next_due_date', today)
        : view === 'month' ? req.gte('next_due_date', today).lte('next_due_date', monthEnd)
        : req.gte('next_due_date', today).lte('next_due_date', addDays(today, 60))
      const { data, error } = await req
      if (error) throw error
      return data as unknown as DueRow[]
    },
  })
  const run = useMutation({
    mutationFn: async (dry: boolean) => {
      const { data, error } = await supabase.rpc('create_due_jobs', { p_through: through, p_dry_run: dry })
      if (error) throw error
      return { dry, r: data as { jobs_created: number; auto_jobs: number; assemblies: number } }
    },
    onSuccess: ({ dry, r }) => {
      setPreview(dry ? r : null)
      if (!dry) { for (const k of ['dashboard', 'jobs', 'work-summary']) qc.invalidateQueries({ queryKey: [k] }) }
    },
  })
  const openJob = (r: DueRow) => r.job_assemblies.map((ja) => !ja.deleted_at && ja.job && !ja.job.deleted_at && !['completed', 'cancelled'].includes(ja.job.status) ? ja.job : null).find(Boolean)

  return (
    <div className="space-y-4">
      <PageHeader title="Due dates" subtitle="Each assembly is due again in its service month after a passing test is approved." />
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Make jobs for what's coming due</h2>
        <p className="text-sm text-slate-600">One job per address. Auto customers get a confirmed job; others a "due" job to schedule.
          Auto customers' jobs are also made automatically each morning, 30 days ahead.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Due on or before"><input className="input" type="date" value={through} onChange={(e) => { setThrough(e.target.value); setPreview(null) }} /></Field>
          <button className="btn-secondary" disabled={run.isPending} onClick={() => run.mutate(true)}>Preview</button>
          {preview && preview.jobs_created > 0 && <button className="btn-primary" disabled={run.isPending} onClick={() => run.mutate(false)}>Create {preview.jobs_created} jobs</button>}
        </div>
        {preview && <p className="text-sm">{preview.jobs_created === 0 ? 'Nothing new: everything due already has an open job.'
          : `${preview.jobs_created} jobs for ${preview.assemblies} assemblies (${preview.auto_jobs} for Auto customers, confirmed).`}</p>}
        {run.data && !run.data.dry && <p className="text-sm text-green-800">Created {run.data.r.jobs_created} jobs. They are on the Jobs page.</p>}
        {run.error && <ErrorNote error={run.error} />}
      </section>
      <div className="flex flex-wrap gap-2" role="tablist">
        {(Object.keys(VIEWS) as View[]).map((k) => (
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setParams({ view: k })}>{VIEWS[k]}</button>
        ))}
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (q.data.length === 0 ? <p className="card text-slate-600">Nothing here.</p> : (
        <ul className="card divide-y divide-slate-100 p-0">
          {q.data.map((r) => {
            const job = openJob(r)
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Link to={`/assemblies/${r.id}`} className="min-w-0 hover:underline">
                  <span className="block font-medium">{r.assembly_type}{r.serial_number ? ` · SN ${r.serial_number}` : ''} · {r.site?.street}{r.site?.city ? `, ${r.site.city}` : ''}</span>
                  <span className="block text-sm text-slate-600">{r.site?.customer?.name}{r.site?.customer?.auto_renew_annual_service ? ' · Auto' : ''}{r.site?.purveyor ? ` · ${r.site.purveyor.name}` : ''}</span>
                </Link>
                <span className="flex items-center gap-2 text-sm">
                  <span className={r.next_due_date < today ? 'font-semibold text-red-700' : 'text-slate-700'}>Due {formatDate(r.next_due_date)}</span>
                  {job ? <Link to={`/jobs/${job.id}`} className="badge bg-brand-50 text-brand-800 hover:underline">Job #{job.job_number}</Link>
                    : <span className="badge bg-slate-100 text-slate-600">No job yet</span>}
                </span>
              </li>
            )
          })}
        </ul>
      ))}
    </div>
  )
}
