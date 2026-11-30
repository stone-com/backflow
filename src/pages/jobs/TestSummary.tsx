import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { formatDate, formatDateTime } from '../../lib/dates'
import { readingGroups, repairComponents, type ReadingField, type Readings } from '../../lib/readings'
import { TEST_REASONS } from '../../lib/jobs'
import type { Assembly, Site, Test, TestSignature } from '../../lib/types'
import { ErrorNote, Loading, PageHeader } from '../../components/ui'
import { Photos } from '../../components/Photos'
import { ReviewPanel } from '../review/ReviewPanel'

function show(f: ReadingField, r: Readings): string {
  if (f.orFlag && r[f.orFlag.key] === true) return f.orFlag.label
  const v = r[f.key]
  if (v === null || v === undefined || v === '') return '—'
  if (f.kind === 'yesno') return v === true ? (f.yesLabel ?? 'Yes') : (f.noLabel ?? 'No')
  if (f.kind === 'psid') return `${v} psid`
  if (f.kind === 'inches') return `${v} in`
  return String(v)
}

const cap = (v: string | null | undefined) => (v ? v[0].toUpperCase() + v.slice(1) : '—')
const yn = (v: boolean | null | undefined) => (v === true ? 'Yes' : v === false ? 'No' : '—')

export function ReadingsTable({ typeCode, readings }: { typeCode: string; readings: Readings }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {readingGroups(typeCode).map((g) => (
        <div key={g.key} className="rounded-lg border border-slate-200 p-3">
          <div className="mb-1 text-sm font-semibold text-slate-700">{g.title}</div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-sm">
            {g.fields.map((f) => <div key={f.key} className="contents"><dt className="text-slate-600">{f.label}</dt><dd className="text-right font-medium">{show(f, readings)}</dd></div>)}
          </dl>
        </div>
      ))}
    </div>
  )
}

export function ResultBadge({ result }: { result: 'pass' | 'fail' | null }) {
  if (!result) return <span className="badge bg-slate-200 text-slate-700">No result</span>
  return <span className={`badge text-sm ${result === 'pass' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{result === 'pass' ? 'Passed' : 'Failed'}</span>
}

const REVIEW_LABEL: Record<string, string> = { draft: 'Draft, not signed', awaiting_review: 'Signed, awaiting owner review', returned: 'Returned to tester', approved: 'Approved' }

/** Read-only view of a test (signed or someone else's draft). */
export function TestSummary({ test, assembly, site, signatures }: { test: Test; assembly: Assembly; site: Site; signatures: TestSignature[] }) {
  const snap = (test.locked ? test.assembly_snapshot : assembly) as Partial<Assembly>
  const type = (snap.assembly_type as string) ?? assembly.assembly_type
  const comps = repairComponents(type)
  const repairs = test.repairs?.components ?? {}
  const other: [string, string][] = [
    ['Line pressure', test.line_pressure_psi != null ? `${test.line_pressure_psi} psi` : '—'],
    ['#1 shutoff', cap(test.shutoff_1_status)], ['#2 shutoff', cap(test.shutoff_2_status)],
    ['Relief valve exercised before test', yn(test.relief_valve_exercised)],
    ['Shutoff closed on arrival', yn(test.shutoff_closed_on_arrival)], ['Service restored', yn(test.service_restored)],
    ...(type === 'RPBA' || type === 'RPDA' ? [['Air gap under relief valve OK', yn(test.rp_air_gap_ok)] as [string, string]] : []),
    ...(type === 'DCDA' || type === 'RPDA' ? [['Detector meter', test.detector_meter_reading != null ? `${test.detector_meter_reading} ${test.detector_meter_unit === 'cubic_feet' ? 'cu ft' : 'gal'}` : '—'] as [string, string]] : []),
    ['Confined space', yn(test.confined_space)],
    ...(test.held_backpressure != null ? [['Held backpressure', yn(test.held_backpressure)] as [string, string]] : []),
    ...(test.buffer ? [['Buffer', test.buffer] as [string, string]] : []),
  ]
  return (
    <div className="space-y-4">
      <section className="card space-y-2">
        <div className="flex flex-wrap items-center gap-2"><ResultBadge result={test.overall_result ?? test.initial_result} /><span className="text-sm text-slate-600">{REVIEW_LABEL[test.review_status]}</span></div>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-slate-600">Date</dt><dd>{formatDate(test.test_date)}{test.test_time ? ` ${test.test_time.slice(0, 5)}` : ''} · {TEST_REASONS.find((r) => r.value === test.reason)?.label}</dd>
          <dt className="text-slate-600">Assembly</dt><dd>{type} · {[snap.manufacturer, snap.model].filter(Boolean).join(' ') || 'Make unknown'}{snap.size ? ` · ${snap.size}"` : ''} · {snap.serial_number ? `SN ${snap.serial_number}` : 'No serial'}{snap.location ? ` · ${snap.location}` : ''}</dd>
          <dt className="text-slate-600">Installation</dt><dd className="capitalize">{snap.installation_status ?? '—'} · WA approved {yn(snap.wa_approved)} · Proper installation {yn(snap.proper_installation)} · Orientation OK {yn(snap.proper_orientation)}</dd>
          {test.locked && <><dt className="text-slate-600">Tester</dt><dd>{test.signer_name} · BAT {test.cert_number_snapshot}</dd>
            <dt className="text-slate-600">Test kit</dt><dd>{test.kit_snapshot ? `${test.kit_snapshot.make} ${test.kit_snapshot.model ?? ''} · SN ${test.kit_snapshot.serial_number} · verified ${formatDate(test.kit_snapshot.last_lab_verification_date)}` : '—'}</dd></>}
          <dt className="text-slate-600">Site</dt><dd><Link className="text-brand-700 underline" to={`/assemblies/${assembly.id}`}>{site.facility_name ? `${site.facility_name}, ` : ''}{site.street}</Link></dd>
        </dl>
      </section>
      <section className="card space-y-2">
        <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">Initial test</h2><ResultBadge result={test.initial_result} /></div>
        <ReadingsTable typeCode={type} readings={test.initial_readings} />
      </section>
      {!test.repaired && test.could_not_repair && (
        <section className="card"><p className="font-medium text-red-800">Failed. Not repaired on this visit; the job needs a retest.</p></section>
      )}
      {test.repaired && (
        <section className="card space-y-2">
          <h2 className="text-lg font-semibold">Repair</h2>
          <ul className="text-sm">
            {comps.filter((c) => repairs[c.key]?.cleaned || repairs[c.key]?.replaced || repairs[c.key]?.parts?.length).map((c) => (
              <li key={c.key}><strong>{c.label}:</strong> {[repairs[c.key]?.cleaned && 'cleaned', repairs[c.key]?.replaced && 'replaced'].filter(Boolean).join(', ')}{repairs[c.key]?.parts?.length ? ` (${repairs[c.key]!.parts!.join(', ')})` : ''}</li>
            ))}
          </ul>
          {test.repair_description && <p className="whitespace-pre-wrap text-sm">{test.repair_description}</p>}
          <p className="text-sm text-slate-600">{[test.repaired_by && `By ${test.repaired_by}`, test.repair_date && formatDate(test.repair_date)].filter(Boolean).join(' · ')}</p>
          {test.could_not_repair ? <p className="font-medium text-red-800">Could not be repaired on this visit.</p> : (
            <>
              <div className="flex items-center gap-2 pt-2"><h3 className="font-semibold">Test after repair</h3><ResultBadge result={test.final_result} /></div>
              <ReadingsTable typeCode={type} readings={test.final_readings} />
            </>
          )}
        </section>
      )}
      <section className="card space-y-2">
        <h2 className="text-lg font-semibold">Other</h2>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-sm sm:max-w-md">
          {other.map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-600">{k}</dt><dd className="text-right">{v}</dd></div>)}
        </dl>
        {test.comments && <p className="whitespace-pre-wrap text-sm"><strong>Comments:</strong> {test.comments}</p>}
        {test.warnings?.length > 0 && <ul className="list-disc pl-5 text-sm text-amber-900">{test.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </section>
      <section className="card"><Photos target={{ organizationId: test.organization_id, siteId: site.id, assemblyId: assembly.id, testId: test.id }} title="Photos from this test" readOnly={test.locked} /></section>
      {signatures.map((s) => (
        <section key={s.id} className="card">
          <h2 className="mb-2 text-lg font-semibold">Signature</h2>
          <img src={s.image_data} alt={`Signature of ${s.signer_name}`} className="h-28 rounded border border-slate-200 bg-white" />
          <p className="mt-1 text-sm text-slate-600">{s.signer_name} · {formatDateTime(s.signed_at)}</p>
        </section>
      ))}
    </div>
  )
}

export function TestViewPage() {
  const { id } = useParams()
  const q = useQuery({
    queryKey: ['test-view', id],
    queryFn: async () => {
      const t = await supabase.from('tests').select('*').eq('id', id!).maybeSingle()
      if (t.error) throw t.error
      if (!t.data) return null
      const test = t.data as Test
      const [a, s, sig] = await Promise.all([
        supabase.from('assemblies').select('*').eq('id', test.assembly_id).single(),
        supabase.from('jobs').select('site:sites(*)').eq('id', test.job_id).maybeSingle(),
        supabase.from('test_signatures').select('*').eq('test_id', test.id).is('deleted_at', null).order('signed_at'),
      ])
      if (a.error) throw a.error
      if (sig.error) throw sig.error
      let site = (s.data as unknown as { site: Site } | null)?.site ?? null
      if (!site) {
        const r = await supabase.from('sites').select('*').eq('id', (a.data as Assembly).site_id).single()
        if (r.error) throw r.error
        site = r.data as Site
      }
      return { test, assembly: a.data as Assembly, site, signatures: sig.data as TestSignature[] }
    },
  })
  if (q.isLoading) return <Loading />
  if (!q.data) return <ErrorNote error={q.error ?? 'Test not found.'} />
  const { test, assembly } = q.data
  return (
    <div className="space-y-4">
      <PageHeader title={`Test · ${assembly.assembly_type}${assembly.serial_number ? ` SN ${assembly.serial_number}` : ''}`}
        subtitle={<Link className="text-brand-700 underline" to={`/jobs/${test.job_id}`}>Back to the job</Link>} />
      <ReviewPanel test={test} assembly={assembly} />
      <TestSummary {...q.data} />
    </div>
  )
}
