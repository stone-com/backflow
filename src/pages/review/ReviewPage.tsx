import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { formatDate } from '../../lib/dates'
import { approveWithReport } from '../../lib/report/load'
import { sendAfterApproval } from '../../lib/submissions'
import { ErrorNote, Loading, PageHeader } from '../../components/ui'
import { ResultBadge } from '../jobs/TestSummary'

export interface QueueRow {
  id: string
  test_date: string
  review_status: string
  overall_result: 'pass' | 'fail' | null
  initial_result: 'pass' | 'fail' | null
  warnings: string[]
  review_notes: string | null
  signed_at: string | null
  amended_from_test_id: string | null
  job: { id: string; job_number: number; site: { street: string; city: string | null; facility_name: string | null; customer: { name: string } | null } | null } | null
  assembly: { id: string; assembly_type: string; serial_number: string | null } | null
  tester: { name: string } | null
}

const SELECT = 'id, test_date, review_status, overall_result, initial_result, warnings, review_notes, signed_at, amended_from_test_id, '
  + 'job:jobs(id, job_number, site:sites(street, city, facility_name, customer:customers(name))), '
  + 'assembly:assemblies(id, assembly_type, serial_number), tester:profiles!tests_tester_id_fkey(name)'

/** A test can be approved from the list only when nothing about it needs a closer look. */
export const isClean = (r: Pick<QueueRow, 'warnings' | 'amended_from_test_id'>) => (r.warnings ?? []).length === 0 && !r.amended_from_test_id

function Where({ r }: { r: QueueRow }) {
  const s = r.job?.site
  return (
    <>
      <span className="block font-medium">{r.assembly?.assembly_type}{r.assembly?.serial_number ? ` · SN ${r.assembly.serial_number}` : ''} · {s?.facility_name || s?.street}</span>
      <span className="block text-sm text-slate-600">{s?.customer?.name} · Job #{r.job?.job_number} · {formatDate(r.test_date)} · {r.tester?.name ?? 'Unknown tester'}</span>
    </>
  )
}

/** Owner: tests waiting for review, with bulk approval of clean ones. Tester: tests returned to them. */
export function ReviewPage() {
  const { isOwner, profile } = useAuth()
  const qc = useQueryClient()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<{ done: number; total: number; failed: string[] } | null>(null)

  const q = useQuery({
    queryKey: ['review-queue', isOwner, profile?.id],
    refetchInterval: 60_000,
    queryFn: async () => {
      const base = () => supabase.from('tests').select(SELECT).is('deleted_at', null).order('test_date').order('created_at')
      const [awaiting, returned] = await Promise.all([
        isOwner ? base().eq('review_status', 'awaiting_review') : Promise.resolve({ data: [], error: null }),
        isOwner ? base().eq('review_status', 'returned') : base().eq('review_status', 'returned').eq('tester_id', profile!.id),
      ])
      if (awaiting.error) throw awaiting.error
      if (returned.error) throw returned.error
      return { awaiting: awaiting.data as unknown as QueueRow[], returned: returned.data as unknown as QueueRow[] }
    },
  })

  const approve = useMutation({
    mutationFn: async (ids: string[]) => {
      const failed: string[] = [], approved: string[] = []
      setProgress({ done: 0, total: ids.length, failed })
      for (const [i, id] of ids.entries()) {
        try { await approveWithReport(id); approved.push(id) } catch (e) { failed.push(`${id}: ${e instanceof Error ? e.message : String(e)}`) }
        setProgress({ done: i + 1, total: ids.length, failed: [...failed] })
      }
      try { await sendAfterApproval(approved) } catch { /* shown on the Submissions page */ }
      if (failed.length) throw new Error(`${failed.length} of ${ids.length} could not be approved.`)
    },
    onSettled: () => {
      setPicked(new Set())
      for (const k of ['review-queue', 'work-summary', 'jobs', 'job']) qc.invalidateQueries({ queryKey: [k] })
    },
  })

  if (q.isLoading) return <Loading />
  if (!q.data) return <ErrorNote error={q.error} />
  const { awaiting, returned } = q.data
  const clean = awaiting.filter(isClean)
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  if (!isOwner) {
    return (
      <div className="space-y-4">
        <PageHeader title="Returned to you" subtitle="The office sent these back. Open one, fix it and sign again." />
        {returned.length === 0 ? <p className="card text-slate-600">Nothing to fix.</p> : (
          <ul className="card divide-y divide-slate-100 p-0">
            {returned.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0"><Where r={r} />{r.review_notes && <span className="block text-sm text-amber-900">{r.review_notes.split('\n').at(-1)}</span>}</div>
                <Link className="btn-primary" to={`/jobs/${r.job?.id}/test/${r.assembly?.id}`}>Fix and re-sign</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Review" subtitle="Signed tests waiting for you. Approving one creates its PDF report." />
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Awaiting review ({awaiting.length})</h2>
          {clean.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary" onClick={() => setPicked(new Set(picked.size === clean.length ? [] : clean.map((r) => r.id)))}>
                {picked.size === clean.length ? 'Clear selection' : `Select all ${clean.length} with no warnings`}
              </button>
              <button className="btn-primary" disabled={picked.size === 0 || approve.isPending} onClick={() => approve.mutate([...picked])}>
                {approve.isPending && progress ? `Approving ${progress.done + 1} of ${progress.total}…` : `Approve ${picked.size || ''} selected`.replace('  ', ' ')}
              </button>
            </div>
          )}
        </div>
        {approve.error && <ErrorNote error={approve.error} />}
        {progress && !approve.isPending && progress.failed.length === 0 && <p className="text-sm text-green-800">Approved {progress.total}. Their reports are saved on each test.</p>}
        {awaiting.length === 0 ? <p className="text-slate-600">Nothing waiting. Signed tests show up here.</p> : (
          <ul className="divide-y divide-slate-100">
            {awaiting.map((r) => {
              const ok = isClean(r)
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <input type="checkbox" className="h-5 w-5" aria-label="Select for approval" disabled={!ok || approve.isPending}
                    checked={picked.has(r.id)} onChange={() => toggle(r.id)} title={ok ? undefined : 'Open this one to review it'} />
                  <Link to={`/tests/${r.id}`} className="min-w-0 flex-1 hover:underline">
                    <Where r={r} />
                    {!ok && <span className="block text-sm text-amber-800">
                      {r.amended_from_test_id ? 'Amendment. ' : ''}{r.warnings?.length ? `${r.warnings.length} warning${r.warnings.length > 1 ? 's' : ''}: ${r.warnings[0]}` : ''}
                    </span>}
                  </Link>
                  <ResultBadge result={r.overall_result ?? r.initial_result} />
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {returned.length > 0 && (
        <section className="card space-y-2">
          <h2 className="text-lg font-semibold">Returned, waiting on the tester ({returned.length})</h2>
          <ul className="divide-y divide-slate-100">
            {returned.map((r) => (
              <li key={r.id} className="py-2"><Link to={`/tests/${r.id}`} className="hover:underline"><Where r={r} /></Link></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
