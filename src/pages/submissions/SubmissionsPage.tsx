// Owner: reports to send to water systems (spec M9). Email ones are sent from here (or right after approval);
// portal ones (Olympia/Syncta, Yelm/HydroSoft, DuPont/SwiftComply) get a copy-ready view and "Mark submitted".
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { formatDate, formatDateTime } from '../../lib/dates'
import { readingGroups, type Readings } from '../../lib/readings'
import { loadReport } from '../../lib/report/load'
import { buildReportData } from '../../lib/report/data'
import { reportUrl } from '../../lib/report/load'
import { SUBMISSION_STATUS, sendSubmissions, type Submission } from '../../lib/submissions'
import { ErrorNote, Field, Loading, PageHeader } from '../../components/ui'
import { ResultBadge } from '../jobs/TestSummary'

type Row = Submission & {
  test: { id: string; job_id: string; test_date: string; overall_result: 'pass' | 'fail' | null; initial_result: 'pass' | 'fail' | null;
    assembly: { assembly_type: string; serial_number: string | null } | null
    job: { site: { street: string; city: string | null; customer: { name: string } | null } | null } | null } | null
  purveyor: { id: string; name: string; portal_name: string | null; portal_url: string | null; file_failed_tests_immediately: boolean } | null
  report: { storage_path: string } | null
}

const SELECT = '*, test:tests(id, job_id, test_date, overall_result, initial_result, assembly:assemblies(assembly_type, serial_number), '
  + 'job:jobs(site:sites(street, city, customer:customers(name)))), purveyor:purveyors(id, name, portal_name, portal_url, file_failed_tests_immediately), report:reports(storage_path)'

const KEYS = ['submissions', 'work-summary', 'dashboard']

function useRefresh() {
  const qc = useQueryClient()
  return () => { for (const k of KEYS) qc.invalidateQueries({ queryKey: [k] }) }
}

function What({ r }: { r: Row }) {
  const s = r.test?.job?.site
  return (
    <span className="min-w-0">
      <Link to={`/tests/${r.test_id}`} className="block font-medium hover:underline">
        {r.test?.assembly?.assembly_type}{r.test?.assembly?.serial_number ? ` · SN ${r.test.assembly.serial_number}` : ''} · {s?.street}{s?.city ? `, ${s.city}` : ''}
      </Link>
      <span className="block text-sm text-slate-600">{s?.customer?.name} · tested {formatDate(r.test?.test_date)}</span>
    </span>
  )
}

function readingLines(type: string, r: Readings): [string, string][] {
  return readingGroups(type).flatMap((g) => g.fields.map((f): [string, string] => {
    let v: string
    if (f.orFlag && r[f.orFlag.key] === true) v = f.orFlag.label
    else if (r[f.key] === null || r[f.key] === undefined || r[f.key] === '') v = ''
    else if (f.kind === 'yesno') v = r[f.key] ? (f.yesLabel ?? 'Yes') : (f.noLabel ?? 'No')
    else if (f.kind === 'psid') v = `${r[f.key]}`
    else v = String(r[f.key])
    return [`${g.title}: ${f.label}${f.kind === 'psid' ? ' (psid)' : ''}`, v]
  }))
}

/** Fields in the order a tester portal asks for them, each with a copy button. */
function CopyView({ r, onDone }: { r: Row; onDone: () => void }) {
  const refresh = useRefresh()
  const [conf, setConf] = useState('')
  const [copied, setCopied] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['copy-view', r.test_id], queryFn: async () => buildReportData(await loadReport(r.test_id).then((l) => l.input)) })
  const mark = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('mark_submitted', { p_submission: r.id, p_confirmation: conf || null }); if (error) throw error },
    onSuccess: () => { refresh(); onDone() },
  })
  const pdf = useMutation({ mutationFn: async () => { window.open(await reportUrl(r.report!.storage_path), '_blank', 'noopener') } })
  if (q.isLoading) return <Loading />
  if (!q.data) return <ErrorNote error={q.error} />
  const v = q.data.values
  const t = (k: string) => { const x = v[k]; return x === true ? 'Yes' : x === false ? 'No' : x == null ? '' : String(x) }
  const fields: [string, string][] = [
    ['Service address', t('site.address')], ['Account #', t('site.account')], ['Meter #', t('site.meter')], ['Customer', t('customer.name')],
    ['Assembly type', t('assembly.type')], ['Make', t('assembly.make')], ['Model', t('assembly.model')], ['Size (in)', t('assembly.size')],
    ['Serial #', t('assembly.serial')], ['Location', t('assembly.location')], ['Hazard', t('assembly.hazard')],
    ['Purveyor assembly ID', t('assembly.purveyor_id')], ['Test date / time', t('test.date_time')], ['Reason', t('test.reason')],
    ...readingLines(q.data.typeCode, q.data.initialReadings),
    ['Initial result', t('test.initial_result') === 'pass' ? 'Pass' : t('test.initial_result') === 'fail' ? 'Fail' : ''],
    ['Line pressure (psi)', t('test.line_pressure')], ['#1 shutoff', t('test.shutoff_1')], ['#2 shutoff', t('test.shutoff_2')],
    ['Tester', t('initial.tester_name')], ['BAT cert #', t('initial.tester_cert')], ['Test kit', t('initial.kit')],
    ['Kit serial #', t('initial.kit_serial')], ['Kit verified', t('initial.kit_verified')], ['Comments', t('test.comments')],
  ].filter(([, val]) => val !== '') as [string, string][]
  const copy = async (label: string, val: string) => {
    try { await navigator.clipboard.writeText(val); setCopied(label) } catch { setCopied(null) }
  }
  return (
    <div className="mt-2 space-y-3 rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap gap-2">
        {r.purveyor?.portal_url && <a className="btn-primary" href={r.purveyor.portal_url} target="_blank" rel="noreferrer">Open {r.purveyor.portal_name ?? 'the portal'}</a>}
        <button className="btn-secondary" onClick={() => pdf.mutate()}>Download the PDF to upload</button>
      </div>
      <dl className="divide-y divide-slate-100 text-sm">
        {fields.map(([label, val]) => (
          <div key={label} className="flex items-center justify-between gap-2 py-1">
            <dt className="text-slate-600">{label}</dt>
            <dd className="flex min-w-0 items-center gap-2"><span className="truncate font-medium">{val}</span>
              <button type="button" className="rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-100" onClick={() => copy(label, val)}>{copied === label ? 'Copied' : 'Copy'}</button>
            </dd>
          </div>
        ))}
      </dl>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); mark.mutate() }}>
        <Field label="Confirmation # (optional)"><input className="input" value={conf} onChange={(e) => setConf(e.target.value)} /></Field>
        <button className="btn-primary" disabled={mark.isPending}>Mark submitted</button>
      </form>
      {mark.error && <ErrorNote error={mark.error} />}
    </div>
  )
}

function RowActions({ r, live }: { r: Row; live: boolean | undefined }) {
  const refresh = useRefresh()
  const [mode, setMode] = useState<'none' | 'copy' | 'reject' | 'cancel'>('none')
  const [note, setNote] = useState('')
  const send = useMutation({
    mutationFn: async () => { const [res] = await sendSubmissions([r.id]); if (!res.ok) throw new Error(res.error) },
    onSettled: refresh,
  })
  const act = useMutation({
    mutationFn: async (kind: 'reject' | 'cancel') => {
      const { error } = kind === 'reject'
        ? await supabase.rpc('reject_submission', { p_submission: r.id, p_reason: note })
        : await supabase.rpc('cancel_submission', { p_submission: r.id, p_note: note })
      if (error) throw error
    },
    onSuccess: () => { setMode('none'); refresh() },
  })
  const resendable = r.status === 'sent' && r.test_mode && live
  return (
    <div className="w-full space-y-2">
      <div className="flex flex-wrap gap-2">
        {r.method === 'email' && (r.status === 'queued' || resendable) && (
          <button className="btn-primary" disabled={send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? 'Sending…' : resendable ? 'Send to the water system now' : live ? 'Send' : 'Send (test mode: to you)'}
          </button>
        )}
        {r.method === 'portal_assist' && r.status === 'queued' && (
          <button className="btn-primary" onClick={() => setMode(mode === 'copy' ? 'none' : 'copy')}>{mode === 'copy' ? 'Close' : 'Enter in portal'}</button>
        )}
        {r.status === 'queued' && <button className="btn-secondary" onClick={() => setMode(mode === 'cancel' ? 'none' : 'cancel')}>Don't send</button>}
        {(r.status === 'sent' || r.status === 'marked_submitted') && <button className="btn-secondary" onClick={() => setMode(mode === 'reject' ? 'none' : 'reject')}>Rejected by the water system</button>}
        {r.status === 'rejected' && <Link className="btn-secondary" to={`/tests/${r.test_id}`}>Correct the test</Link>}
      </div>
      {send.error && <ErrorNote error={send.error} />}
      {mode === 'copy' && <CopyView r={r} onDone={() => setMode('none')} />}
      {(mode === 'reject' || mode === 'cancel') && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(mode) }}>
          <Field label={mode === 'reject' ? 'Why did they reject it?' : 'Why not? (e.g. mailed it)'}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} required /></Field>
          <button className={mode === 'reject' ? 'btn-danger' : 'btn-secondary'} disabled={act.isPending || !note.trim()}>{mode === 'reject' ? 'Mark rejected' : "Don't send it"}</button>
          {act.error && <ErrorNote error={act.error} />}
        </form>
      )}
    </div>
  )
}

function StatusLine({ r }: { r: Row }) {
  if (r.status === 'queued') {
    return r.last_error ? <span className="text-sm text-red-700">Last try failed: {r.last_error}</span> : null
  }
  return (
    <span className="text-sm text-slate-600">
      {SUBMISSION_STATUS[r.status]}{r.test_mode ? ' to you (test mode)' : ''}
      {r.sent_at ? ` · ${formatDateTime(r.sent_at)}` : ''}{r.to_emails?.length ? ` · to ${r.to_emails.join(', ')}` : ''}
      {r.confirmation_number ? ` · confirmation ${r.confirmation_number}` : ''}
      {r.rejection_reason ? ` · ${r.rejection_reason}` : ''}{r.notes ? ` · ${r.notes}` : ''}
    </span>
  )
}

export function SubmissionsPage() {
  const refresh = useRefresh()
  const [tab, setTab] = useState<'todo' | 'done'>('todo')
  const q = useQuery({
    queryKey: ['submissions', tab],
    queryFn: async () => {
      let req = supabase.from('submissions').select(SELECT).is('deleted_at', null)
      req = tab === 'todo' ? req.in('status', ['queued', 'rejected']).order('created_at') : req.in('status', ['sent', 'marked_submitted', 'cancelled']).order('updated_at', { ascending: false }).limit(200)
      const [subs, settings] = await Promise.all([req, supabase.from('purveyor_settings').select('purveyor_id, live_sending').is('deleted_at', null)])
      if (subs.error) throw subs.error
      if (settings.error) throw settings.error
      return { rows: subs.data as unknown as Row[], live: new Map((settings.data as { purveyor_id: string; live_sending: boolean }[]).map((s) => [s.purveyor_id, s.live_sending])) }
    },
  })
  const sendAll = useMutation({ mutationFn: (ids: string[]) => sendSubmissions(ids), onSettled: refresh })

  const groups = new Map<string, Row[]>()
  for (const r of q.data?.rows ?? []) {
    const k = r.purveyor?.name ?? 'No water system set on the site'
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  return (
    <div className="space-y-4">
      <PageHeader title="Submissions" subtitle="Approved reports going to each water system. Email ones send on approval; portal ones are entered by hand." />
      <div className="flex gap-2" role="tablist">
        <button role="tab" aria-selected={tab === 'todo'} className={tab === 'todo' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('todo')}>To do</button>
        <button role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('done')}>Sent and submitted</button>
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {sendAll.data && sendAll.data.some((r) => !r.ok) && <ErrorNote error={`${sendAll.data.filter((r) => !r.ok).length} could not be sent. See each one below.`} />}
      {q.data && sorted.length === 0 && <p className="card text-slate-600">{tab === 'todo' ? 'Nothing waiting. Approved reports show up here until they are sent.' : 'Nothing sent yet.'}</p>}
      {sorted.map(([name, rows]) => {
        const p = rows[0].purveyor
        const live = p ? q.data!.live.get(p.id) ?? false : undefined
        const email = rows[0].method === 'email'
        const queuedEmail = rows.filter((r) => r.status === 'queued' && r.method === 'email')
        const ordered = [...rows].sort((a, b) => Number(b.failed_test) - Number(a.failed_test))
        return (
          <section key={name} className="card space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{name}</h2>
                <span className="badge bg-slate-100 text-slate-700">{email ? 'Email' : `Portal${p?.portal_name ? `: ${p.portal_name}` : ''}`}</span>
                {email && p && (live ? <span className="badge bg-green-100 text-green-800">Live</span>
                  : <Link to={`/settings/purveyors/${p.id}`} className="badge bg-amber-100 text-amber-900 hover:underline">Test mode: emails go to you</Link>)}
              </div>
              {tab === 'todo' && queuedEmail.length > 1 && (
                <button className="btn-secondary" disabled={sendAll.isPending} onClick={() => sendAll.mutate(queuedEmail.map((r) => r.id))}>
                  {sendAll.isPending ? 'Sending…' : `Send all ${queuedEmail.length}`}
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-100">
              {ordered.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <What r={r} />
                  <div className="flex items-center gap-2">
                    {r.failed_test && <span className="badge bg-red-100 text-red-800">{p?.file_failed_tests_immediately ? 'Failed: file right away' : 'Failed test'}</span>}
                    {!r.failed_test && <ResultBadge result={r.test?.overall_result ?? r.test?.initial_result ?? null} />}
                  </div>
                  <div className="w-full"><StatusLine r={r} /></div>
                  <RowActions r={r} live={live} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
