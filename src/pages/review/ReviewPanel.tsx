// Owner review of a signed test (spec 3.3, 7.5): preview the PDF, approve, return, edit with a note.
// After approval: the report versions, regenerate, and amendment.
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { formatDateTime } from '../../lib/dates'
import { TEST_REASONS } from '../../lib/jobs'
import { unansweredReadings } from '../../lib/readings'
import { approveWithReport, loadReport, regenerateReport, renderLoaded, reportUrl, type LoadedReport } from '../../lib/report/load'
import { SUBMISSION_STATUS, sendAfterApproval, type Submission } from '../../lib/submissions'
import type { Assembly, Report, Test } from '../../lib/types'
import { ErrorNote, Field, Loading } from '../../components/ui'

const KEYS = ['test-view', 'review-queue', 'work-summary', 'jobs', 'job', 'test-reports']

function useRefresh() {
  const qc = useQueryClient()
  return () => { for (const k of KEYS) qc.invalidateQueries({ queryKey: [k] }) }
}

/** Things worth a look before approving: the tester's warnings plus blanks on the report. */
export function reviewFlags(test: Test, assembly: Assembly): string[] {
  const a = { ...assembly, ...(test.assembly_snapshot ?? {}) } as Assembly
  const type = a.assembly_type
  return [
    ...(test.warnings ?? []),
    ...(test.amended_from_test_id ? ['This is an amendment. Its report replaces the earlier one.'] : []),
    ...(!a.serial_number ? ['No serial number'] : []),
    ...(!a.manufacturer || !a.model ? ['Make or model missing'] : []),
    ...(!a.size ? ['Size missing'] : []),
    ...(!a.location ? ['Location missing'] : []),
    ...unansweredReadings(type, test.initial_readings ?? {}).map((r) => `Not answered: ${r}`),
  ]
}

function TemplateSelect({ loaded, value, onChange }: { loaded: LoadedReport; value: string; onChange: (v: string) => void }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {loaded.templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === loaded.defaultTemplateId ? ' (this purveyor)' : ''}</option>)}
    </select>
  )
}

function PdfPreview({ loaded, templateId }: { loaded: LoadedReport; templateId: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true, made: string | null = null
    renderLoaded(loaded, templateId).then((bytes) => {
      if (!live) return
      made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
      setUrl(made)
    }).catch((e) => live && setError(e))
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [loaded, templateId])
  if (error) return <ErrorNote error={error} />
  if (!url) return <Loading label="Drawing the report…" />
  return (
    <div className="space-y-1">
      <iframe title="Report preview" src={url} className="h-[70vh] w-full rounded border border-slate-200 bg-slate-100" />
      <a className="text-sm text-brand-700 underline" href={url} target="_blank" rel="noreferrer">Open the preview in a new tab</a>
    </div>
  )
}

const RESULT_OPTIONS: [string, string][] = [['pass', 'Pass'], ['fail', 'Fail']]

function EditForm({ test, onDone }: { test: Test; onDone: () => void }) {
  const refresh = useRefresh()
  const [v, setV] = useState({
    reason: test.reason ?? 'annual', test_time: test.test_time?.slice(0, 5) ?? '', line_pressure_psi: test.line_pressure_psi?.toString() ?? '',
    comments: test.comments ?? '', initial_result: test.initial_result ?? '', note: '',
  })
  const [outcome, setOutcome] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: async () => {
      const changes: Record<string, unknown> = {
        reason: v.reason, test_time: v.test_time || null, comments: v.comments || null,
        line_pressure_psi: v.line_pressure_psi === '' ? null : Number(v.line_pressure_psi),
        initial_result: v.initial_result || null,
      }
      const { data, error } = await supabase.rpc('owner_edit_test', { p_test: test.id, p_changes: changes, p_note: v.note })
      if (error) throw error
      return data as string
    },
    onSuccess: (r) => { setOutcome(r); refresh(); if (r !== 'unchanged') onDone() },
  })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  const resultChanged = (v.initial_result || null) !== (test.initial_result ?? null)
  return (
    <form className="space-y-3 rounded-lg border border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Reason"><select className="input" value={v.reason} onChange={set('reason')}>{TEST_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></Field>
        <Field label="Test time"><input className="input" type="time" value={v.test_time} onChange={set('test_time')} /></Field>
        <Field label="Line pressure (psi)"><input className="input" inputMode="decimal" value={v.line_pressure_psi} onChange={set('line_pressure_psi')} /></Field>
        <Field label="Initial result" hint="Changing the result sends the test back to the tester to sign again.">
          <select className="input" value={v.initial_result} onChange={set('initial_result')}>
            {RESULT_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Comments"><textarea className="input" rows={3} value={v.comments} onChange={set('comments')} /></Field>
      <Field label="Why are you changing it? (kept in the audit log)"><input className="input" value={v.note} onChange={set('note')} required /></Field>
      {save.error && <ErrorNote error={save.error} />}
      {outcome === 'unchanged' && <p className="text-sm text-slate-600">Nothing was different, so nothing changed.</p>}
      <div className="flex gap-2">
        <button className={resultChanged ? 'btn-danger' : 'btn-primary'} disabled={save.isPending || !v.note.trim()}>{resultChanged ? 'Save and send back for re-signing' : 'Save changes'}</button>
        <button type="button" className="btn-secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

function AwaitingReview({ test, assembly }: { test: Test; assembly: Assembly }) {
  const refresh = useRefresh()
  const navigate = useNavigate()
  const loaded = useQuery({ queryKey: ['report-load', test.id, test.updated_at], queryFn: () => loadReport(test.id), staleTime: Infinity })
  const [tpl, setTpl] = useState<string | null>(null)
  const [mode, setMode] = useState<'none' | 'return' | 'edit'>('none')
  const [note, setNote] = useState('')
  const approve = useMutation({
    mutationFn: async () => {
      await approveWithReport(test.id, tpl ?? loaded.data!.defaultTemplateId)
      // Email it now where the water system takes email; anything that fails stays in Submissions to retry.
      try { await sendAfterApproval([test.id]) } catch { /* shown on the Submissions page */ }
    },
    onSuccess: () => { refresh(); navigate('/review') },
  })
  const ret = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('return_test', { p_test: test.id, p_note: note }); if (error) throw error },
    onSuccess: () => { refresh(); navigate('/review') },
  })
  const flags = reviewFlags(test, assembly)
  const templateId = tpl ?? loaded.data?.defaultTemplateId ?? ''
  return (
    <section className="card space-y-3 border-brand-600">
      <h2 className="text-lg font-semibold">Review</h2>
      {flags.length > 0 ? (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Check before approving</p>
          <ul className="list-disc pl-5">{flags.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
      ) : <p className="text-sm text-green-800">No warnings. Everything the report needs is filled in.</p>}
      {loaded.error && <ErrorNote error={loaded.error} />}
      {loaded.data && (
        <>
          <Field label="Report form"><TemplateSelect loaded={loaded.data} value={templateId} onChange={setTpl} /></Field>
          <PdfPreview loaded={loaded.data} templateId={templateId} />
        </>
      )}
      {approve.error && <ErrorNote error={approve.error} />}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!loaded.data || approve.isPending} onClick={() => approve.mutate()}>{approve.isPending ? 'Approving…' : 'Approve and save the report'}</button>
        <button className="btn-secondary" onClick={() => setMode(mode === 'return' ? 'none' : 'return')}>Return to tester</button>
        <button className="btn-secondary" onClick={() => setMode(mode === 'edit' ? 'none' : 'edit')}>Edit</button>
      </div>
      {mode === 'return' && (
        <form className="space-y-2 rounded-lg border border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); ret.mutate() }}>
          <Field label="What needs fixing? The tester sees this."><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} required /></Field>
          {ret.error && <ErrorNote error={ret.error} />}
          <button className="btn-danger" disabled={ret.isPending || !note.trim()}>Send back to {test.signer_name ?? 'the tester'}</button>
        </form>
      )}
      {mode === 'edit' && <EditForm test={test} onDone={() => setMode('none')} />}
    </section>
  )
}

function Reports({ test }: { test: Test }) {
  const { isOwner } = useAuth()
  const refresh = useRefresh()
  const navigate = useNavigate()
  const reports = useQuery({
    queryKey: ['test-reports', test.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('reports').select('*').eq('test_id', test.id).is('deleted_at', null).order('version', { ascending: false })
      if (error) throw error
      return data as Report[]
    },
  })
  const loaded = useQuery({ queryKey: ['report-load', test.id, test.updated_at], queryFn: () => loadReport(test.id), enabled: isOwner, staleTime: Infinity })
  const subs = useQuery({
    queryKey: ['submissions', 'test', test.id], enabled: isOwner,
    queryFn: async () => {
      const { data, error } = await supabase.from('submissions').select('*, purveyor:purveyors(name)').eq('test_id', test.id).order('created_at')
      if (error) throw error
      return data as (Submission & { purveyor: { name: string } | null })[]
    },
  })
  const [mode, setMode] = useState<'none' | 'regen' | 'amend'>('none')
  const [tpl, setTpl] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const open = useMutation({ mutationFn: async (path: string) => { window.open(await reportUrl(path), '_blank', 'noopener') } })
  const regen = useMutation({
    mutationFn: () => regenerateReport(test.id, tpl ?? reports.data?.[0]?.template_id ?? loaded.data!.defaultTemplateId, note || undefined),
    onSuccess: () => { setMode('none'); setNote(''); refresh() },
  })
  const amend = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('amend_test', { p_test: test.id, p_note: note })
      if (error) throw error
      return data as string
    },
    onSuccess: (id) => { refresh(); navigate(`/tests/${id}`) },
  })
  const current = reports.data?.find((r) => r.is_current)
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Report</h2>
      {reports.isLoading && <Loading />}
      {reports.error && <ErrorNote error={reports.error} />}
      {reports.data?.length === 0 && <p className="text-sm text-slate-600">No report saved yet.</p>}
      <ul className="divide-y divide-slate-100">
        {reports.data?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-sm">
              <strong>Version {r.version}</strong>{r.is_current ? ' (current)' : ''} · {formatDateTime(r.generated_at)}
              {r.notes && <span className="block text-slate-600">{r.notes}</span>}
            </span>
            <button className="btn-secondary" disabled={open.isPending} onClick={() => open.mutate(r.storage_path)}>Download PDF</button>
          </li>
        ))}
      </ul>
      {open.error && <ErrorNote error={open.error} />}
      {subs.data?.map((s) => (
        <p key={s.id} className="text-sm">
          <Link to="/submissions" className="text-brand-700 underline">{s.purveyor?.name ?? 'No water system'}</Link>: {SUBMISSION_STATUS[s.status]}
          {s.test_mode ? ' to you (test mode)' : ''}{s.sent_at ? ` · ${formatDateTime(s.sent_at)}` : ''}{s.last_error && s.status === 'queued' ? ` · last try failed: ${s.last_error}` : ''}
        </p>
      ))}
      {test.amended_by_test_id && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This test has a correction. <Link className="underline" to={`/tests/${test.amended_by_test_id}`}>Open the amended test</Link>.</p>
      )}
      {isOwner && !test.amended_by_test_id && (
        <>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => setMode(mode === 'regen' ? 'none' : 'regen')}>Make a new PDF</button>
            <button className="btn-secondary" onClick={() => setMode(mode === 'amend' ? 'none' : 'amend')}>Correct this test</button>
          </div>
          {mode === 'regen' && loaded.data && (
            <form className="space-y-2 rounded-lg border border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); regen.mutate() }}>
              <p className="text-sm text-slate-600">Draws the report again from the signed test, for example after changing the logo or the report form. The test itself doesn't change.</p>
              <Field label="Report form"><TemplateSelect loaded={loaded.data} value={tpl ?? current?.template_id ?? loaded.data.defaultTemplateId} onChange={setTpl} /></Field>
              <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              {regen.error && <ErrorNote error={regen.error} />}
              <button className="btn-primary" disabled={regen.isPending}>{regen.isPending ? 'Saving…' : 'Save as a new version'}</button>
            </form>
          )}
          {mode === 'amend' && (
            <form className="space-y-2 rounded-lg border border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); amend.mutate() }}>
              <p className="text-sm text-slate-600">An approved test can't be changed. This makes a linked copy that goes back to the tester to correct and sign. When you approve it, its report replaces this one; this test stays on record.</p>
              <Field label="What needs correcting? The tester sees this."><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} required /></Field>
              {amend.error && <ErrorNote error={amend.error} />}
              <button className="btn-danger" disabled={amend.isPending || !note.trim()}>Send a correction to the tester</button>
            </form>
          )}
        </>
      )}
    </section>
  )
}

export function ReviewPanel({ test, assembly }: { test: Test; assembly: Assembly }) {
  const { isOwner } = useAuth()
  if (test.review_status === 'awaiting_review' && isOwner) return <AwaitingReview test={test} assembly={assembly} />
  if (test.review_status === 'approved') return <Reports test={test} />
  if (test.review_status === 'returned') {
    return (
      <section className="card space-y-1 border-amber-300 bg-amber-50 text-amber-900">
        <h2 className="font-semibold">{test.amended_from_test_id ? 'Correction sent to the tester' : 'Returned to the tester'}</h2>
        {test.review_notes && <p className="whitespace-pre-wrap text-sm">{test.review_notes}</p>}
        {test.amended_from_test_id && <p className="text-sm"><Link className="underline" to={`/tests/${test.amended_from_test_id}`}>Open the original test</Link></p>}
        {!isOwner && <Link className="btn-primary mt-2" to={`/jobs/${test.job_id}/test/${test.assembly_id}`}>Fix and re-sign</Link>}
      </section>
    )
  }
  return null
}
