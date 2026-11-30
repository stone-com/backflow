import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useRuleSet } from '../../lib/useRuleSet'
import { certStatus, kitCalibrationStatus, signingBlockers } from '../../lib/compliance'
import { formatDate, todayIn } from '../../lib/dates'
import { TEST_REASONS } from '../../lib/jobs'
import {
  missingReadings, readingGroups, REPAIR_PARTS, repairComponents, suggestResult, unansweredReadings,
  type ReadingField, type Readings, type RepairEntry, type Repairs,
} from '../../lib/readings'
import type { Assembly, PassFail, PassFailThreshold, Purveyor, Site, Test, TestKit, TestSignature } from '../../lib/types'
import { ComplianceBadge, ErrorNote, Field, Loading, PageHeader, Toggle } from '../../components/ui'
import { SignaturePad } from '../../components/SignaturePad'
import { Photos } from '../../components/Photos'
import { TestSummary } from './TestSummary'
import { useOffersRepairs } from '../../lib/services'

// ---------------------------------------------------------------------------
// Draft shape: the editable part of a test, plus the assembly details the tester confirms.
// ---------------------------------------------------------------------------
const TEST_FIELDS = [
  'test_kit_id', 'reason', 'test_date', 'test_time', 'initial_readings', 'initial_result', 'repaired', 'repairs',
  'repair_description', 'repaired_by', 'repair_date', 'could_not_repair', 'final_readings', 'final_result',
  'line_pressure_psi', 'held_backpressure', 'buffer', 'shutoff_1_status', 'shutoff_2_status', 'relief_valve_exercised',
  'shutoff_closed_on_arrival', 'service_restored', 'rp_air_gap_ok', 'detector_meter_reading', 'detector_meter_unit',
  'comments', 'confined_space',
] as const
type TestDraft = Pick<Test, (typeof TEST_FIELDS)[number]>

const ASSEMBLY_FIELDS = [
  'manufacturer', 'model', 'serial_number', 'size', 'location', 'hazard_type', 'wa_approved', 'installation_status',
  'old_serial_number', 'proper_installation', 'proper_orientation', 'bypass_manufacturer', 'bypass_model',
  'bypass_serial_number', 'bypass_size',
] as const
type AssemblyDraft = Pick<Assembly, (typeof ASSEMBLY_FIELDS)[number]>

const pick = <T extends object, K extends keyof T>(o: T, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>

interface LocalCopy { savedAt: string; test: TestDraft; assembly: AssemblyDraft }
const localKey = (testId: string) => `lbf:test-draft:${testId}`
function readLocal(testId: string): LocalCopy | null {
  try { const raw = localStorage.getItem(localKey(testId)); return raw ? (JSON.parse(raw) as LocalCopy) : null } catch { return null }
}
function writeLocal(testId: string, copy: LocalCopy) { try { localStorage.setItem(localKey(testId), JSON.stringify(copy)) } catch { /* storage full or blocked */ } }
function clearLocal(testId: string) { try { localStorage.removeItem(localKey(testId)) } catch { /* ignore */ } }

const SIZES = ['1/2', '3/4', '1', '1 1/4', '1 1/2', '2', '2 1/2', '3', '4', '6', '8', '10', '12']

// ---------------------------------------------------------------------------
// Page: start or resume the draft, then show the form (or the summary once signed).
// ---------------------------------------------------------------------------
export function TestPage() {
  const { jobId, assemblyId } = useParams()
  const { profile } = useAuth()
  const ruleSet = useRuleSet()

  const q = useQuery({
    queryKey: ['test-form', jobId, assemblyId],
    staleTime: Infinity,
    queryFn: async () => {
      const started = await supabase.rpc('start_test', { p_job: jobId, p_assembly: assemblyId })
      if (started.error) throw started.error
      const testId = started.data as string
      const [t, a, j, kits, sig] = await Promise.all([
        supabase.from('tests').select('*').eq('id', testId).single(),
        supabase.from('assemblies').select('*').eq('id', assemblyId!).single(),
        supabase.from('jobs').select('id, job_number, site:sites(*, purveyor:purveyors(*))').eq('id', jobId!).single(),
        supabase.from('test_kits').select('*').eq('user_id', profile!.id).eq('active', true).is('deleted_at', null).order('is_primary', { ascending: false }),
        supabase.from('test_signatures').select('*').eq('test_id', testId),
      ])
      for (const r of [t, a, j, kits, sig]) if (r.error) throw r.error
      const site = (j.data as unknown as { site: Site & { purveyor: Purveyor | null } }).site
      return {
        test: t.data as Test, assembly: a.data as Assembly, site, jobNumber: (j.data as { job_number: string }).job_number,
        kits: kits.data as TestKit[], signatures: sig.data as TestSignature[],
      }
    },
  })
  const thresholds = useQuery({
    queryKey: ['thresholds-active', ruleSet.data?.id],
    enabled: Boolean(ruleSet.data?.id),
    queryFn: async () => {
      const { data, error } = await supabase.from('pass_fail_thresholds').select('*').eq('rule_set_id', ruleSet.data!.id).is('deleted_at', null)
      if (error) throw error
      return data as PassFailThreshold[]
    },
  })

  if (q.isLoading || ruleSet.isLoading) return <Loading label="Opening the test…" />
  if (!q.data) return <ErrorNote error={q.error ?? 'Could not open this test.'} />
  const { test, assembly, site, jobNumber } = q.data
  const header = (
    <PageHeader title={`${assembly.assembly_type} test`}
      subtitle={<><Link className="text-brand-700 underline" to={`/jobs/${jobId}`}>Job #{jobNumber}</Link> · {site.facility_name || site.street}</>} />
  )
  if (test.locked || test.tester_id !== profile?.id) {
    return (
      <div className="space-y-4">
        {header}
        {!test.locked && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">This draft belongs to another tester. Only they can edit and sign it.</p>}
        <TestSummary test={test} assembly={assembly} site={site} signatures={q.data.signatures} />
      </div>
    )
  }
  return (
    <div className="space-y-4">
      {header}
      {test.review_status === 'returned' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <p className="font-semibold">{test.amended_from_test_id ? 'Correction requested by the office' : 'Returned to you by the office'}</p>
          {test.review_notes && <p className="mt-1 whitespace-pre-wrap text-sm">{test.review_notes}</p>}
          <p className="mt-1 text-sm">Fix what's needed, then sign again on the last step.</p>
        </div>
      )}
      <TestForm key={test.id} {...q.data} thresholds={thresholds.data ?? []} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------
type StepKey = 'assembly' | 'initial' | 'repair' | 'other' | 'sign'

function TestForm({ test, assembly, site, kits, thresholds }: {
  test: Test; assembly: Assembly; site: Site & { purveyor: Purveyor | null }; kits: TestKit[]; thresholds: PassFailThreshold[]
}) {
  const { profile, organization } = useAuth()
  const ruleSet = useRuleSet()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const type = assembly.assembly_type
  const inspection = type === 'AVB' || type === 'AG'
  const isRP = type === 'RPBA' || type === 'RPDA'
  const isDetector = type === 'DCDA' || type === 'RPDA'
  const offersRepairs = useOffersRepairs()

  // Restore unsaved changes kept on this phone, if they're newer than the server copy.
  const local = useMemo(() => {
    const l = readLocal(test.id)
    return l && l.savedAt > test.updated_at ? l : null
  }, [test.id, test.updated_at])
  const [draft, setDraft] = useState<TestDraft>(() => local?.test ?? {
    ...pick(test, TEST_FIELDS),
    test_date: test.test_date ?? todayIn(organization?.timezone),
    test_time: test.test_time?.slice(0, 5) ?? null,
    repaired_by: test.repaired_by ?? profile?.name ?? null,
  })
  const [asm, setAsm] = useState<AssemblyDraft>(() => local?.assembly ?? pick(assembly, ASSEMBLY_FIELDS))
  const [restored, setRestored] = useState(Boolean(local))
  const [dirty, setDirty] = useState(Boolean(local))
  const [signature, setSignature] = useState<string | null>(null)
  const [step, setStep] = useState<StepKey>('assembly')
  const topRef = useRef<HTMLDivElement>(null)

  const set = <K extends keyof TestDraft>(k: K, v: TestDraft[K]) => { setDraft((d) => ({ ...d, [k]: v })); setDirty(true) }
  const setA = <K extends keyof AssemblyDraft>(k: K, v: AssemblyDraft[K]) => { setAsm((d) => ({ ...d, [k]: v })); setDirty(true) }

  // Autosave to this phone on every change (survives a dropped signal or a closed tab).
  useEffect(() => {
    if (dirty) writeLocal(test.id, { savedAt: new Date().toISOString(), test: draft, assembly: asm })
  }, [dirty, draft, asm, test.id])

  const steps: { key: StepKey; label: string }[] = [
    { key: 'assembly', label: 'Assembly' },
    { key: 'initial', label: inspection ? 'Inspection' : 'Initial test' },
    ...(repairComponents(type).length && (offersRepairs || draft.repaired) ? [{ key: 'repair' as StepKey, label: 'Repair' }] : []),
    { key: 'other', label: 'Other' },
    { key: 'sign', label: 'Sign' },
  ]
  const idx = steps.findIndex((s) => s.key === step)

  const suggestionInitial = suggestResult(type, draft.initial_readings, thresholds)
  const suggestionFinal = suggestResult(type, draft.final_readings, thresholds)
  const needsFinal = draft.initial_result === 'fail' && draft.repaired && !draft.could_not_repair

  const warnings = useMemo(() => {
    const w: string[] = []
    if (suggestionInitial && draft.initial_result && suggestionInitial.result !== draft.initial_result) {
      w.push(`Initial result: tester chose ${draft.initial_result}; the thresholds suggest ${suggestionInitial.result}.`)
    }
    if (needsFinal && suggestionFinal && draft.final_result && suggestionFinal.result !== draft.final_result) {
      w.push(`Result after repair: tester chose ${draft.final_result}; the thresholds suggest ${suggestionFinal.result}.`)
    }
    return w
  }, [suggestionInitial, suggestionFinal, draft.initial_result, draft.final_result, needsFinal])

  const save = useMutation({
    mutationFn: async () => {
      const row: Record<string, unknown> = { ...draft, warnings }
      for (const [k, v] of Object.entries(row)) if (typeof v === 'string' && v.trim() === '') row[k] = null
      if (!needsFinal) row.final_result = null
      const { error } = await supabase.from('tests').update(row).eq('id', test.id)
      if (error) throw error
      const changed = ASSEMBLY_FIELDS.filter((k) => (asm[k] ?? null) !== (assembly[k] ?? null))
      if (changed.length) {
        const patch = Object.fromEntries(changed.map((k) => [k, typeof asm[k] === 'string' && (asm[k] as string).trim() === '' ? null : asm[k]]))
        const { error: aErr } = await supabase.from('assemblies').update(patch).eq('id', assembly.id)
        if (aErr) throw aErr
        Object.assign(assembly, patch)
      }
    },
    onSuccess: () => { clearLocal(test.id); setDirty(false); setRestored(false) },
  })

  const go = async (to: StepKey) => {
    if (dirty) { try { await save.mutateAsync() } catch { return } }
    setStep(to)
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Compliance (spec M7) and completeness, shown live; the server checks the same rules again when signing.
  const kit = kits.find((k) => k.id === draft.test_kit_id) ?? null
  const rules = ruleSet.data ?? { calibration_max_age_days: 365, expiry_alert_days: [60, 30] }
  const missing = [
    ...missingReadings(type, draft.initial_readings).map((m) => `${inspection ? 'Inspection' : 'Initial test'}: ${m}`),
    ...(draft.initial_result ? [] : [inspection ? 'Choose pass or fail for the inspection.' : 'Choose pass or fail for the initial test.']),
    ...(needsFinal ? missingReadings(type, draft.final_readings).map((m) => `After repair: ${m}`) : []),
    ...(needsFinal && !draft.final_result ? ['Choose pass or fail for the test after repair.'] : []),
    ...(draft.repaired && !draft.repair_description?.trim() && !Object.values(draft.repairs?.components ?? {}).some((c) => c.cleaned || c.replaced || c.parts?.length)
      ? ['Describe the repair or tick the parts used.'] : []),
    ...(isRP && draft.rp_air_gap_ok == null ? ['Initial test: air gap under the relief valve (required on WA reports).'] : []),
    ...(asm.wa_approved == null ? ['Assembly: WA approved yes or no (required on WA reports).'] : []),
    ...(asm.proper_installation == null ? ['Assembly: properly installed yes or no (required on WA reports).'] : []),
  ]
  const compliance = signingBlockers({
    testDate: draft.test_date, certExpiry: profile?.bat_cert_expiry ?? null, certNumber: profile?.bat_cert_number ?? null,
    kitLastVerification: kit?.last_lab_verification_date ?? null, rules,
  })
  const blockers = [...(kit ? [] : ['Choose a test kit.']), ...compliance.filter((c) => kit || !c.startsWith('Test kit')), ...missing]

  const sign = useMutation({
    mutationFn: async () => {
      await save.mutateAsync()
      const { error } = await supabase.rpc('sign_test', { p_test: test.id, p_signature: signature })
      if (error) throw error
    },
    onSuccess: () => {
      clearLocal(test.id)
      qc.invalidateQueries({ queryKey: ['job', test.job_id] }); qc.invalidateQueries({ queryKey: ['today'] })
      qc.invalidateQueries({ queryKey: ['jobs'] }); qc.invalidateQueries({ queryKey: ['assembly', assembly.id] })
      qc.removeQueries({ queryKey: ['test-form', test.job_id, assembly.id] })
      navigate(`/tests/${test.id}`, { replace: true })
    },
  })

  return (
    <div ref={topRef} className="space-y-4 pb-24">
      <nav aria-label="Test steps" className="flex gap-1 overflow-x-auto">
        {steps.map((s, i) => (
          <button key={s.key} type="button" onClick={() => go(s.key)} aria-current={s.key === step ? 'step' : undefined}
            className={`min-h-11 whitespace-nowrap rounded-lg px-3 text-sm font-semibold ${s.key === step ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 border border-slate-300'}`}>
            {i + 1}. {s.label}
          </button>
        ))}
      </nav>
      {restored && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">Restored changes saved on this phone that hadn't reached the office yet. They'll be saved when you continue.</p>}

      {step === 'assembly' && (
        <Card title="Confirm the assembly" hint="Fix anything that's wrong; changes update the assembly record and are logged.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Text label="Make" value={asm.manufacturer} onChange={(v) => setA('manufacturer', v)} />
            <Text label="Model" value={asm.model} onChange={(v) => setA('model', v)} />
            <Text label="Serial #" value={asm.serial_number} onChange={(v) => setA('serial_number', v)} />
            <Field label="Size (inches)">
              <select className="input" value={asm.size ?? ''} onChange={(e) => setA('size', e.target.value || null)}>
                <option value="">Not set</option>
                {[...new Set([...(asm.size && !SIZES.includes(asm.size) ? [asm.size] : []), ...SIZES])].map((s) => <option key={s} value={s}>{s}"</option>)}
              </select>
            </Field>
            <Text label="Location" value={asm.location} onChange={(v) => setA('location', v)} />
            <Text label="Hazard / protects" value={asm.hazard_type} onChange={(v) => setA('hazard_type', v)} />
          </div>
          {isDetector && (
            <div className="grid gap-4 sm:grid-cols-4">
              <Text label="Bypass make" value={asm.bypass_manufacturer} onChange={(v) => setA('bypass_manufacturer', v)} />
              <Text label="Bypass model" value={asm.bypass_model} onChange={(v) => setA('bypass_model', v)} />
              <Text label="Bypass serial #" value={asm.bypass_serial_number} onChange={(v) => setA('bypass_serial_number', v)} />
              <Text label="Bypass size" value={asm.bypass_size} onChange={(v) => setA('bypass_size', v)} />
            </div>
          )}
          <Choice label="Installation" value={asm.installation_status} onChange={(v) => setA('installation_status', v as Assembly['installation_status'])}
            options={[['existing', 'Existing'], ['new', 'New'], ['replacement', 'Replacement']]} />
          {asm.installation_status === 'replacement' && <Text label="Old serial # (assembly replaced)" value={asm.old_serial_number} onChange={(v) => setA('old_serial_number', v)} />}
          <YesNo label="WA approved assembly" value={asm.wa_approved} onChange={(v) => setA('wa_approved', v)} />
          <YesNo label="Properly installed" value={asm.proper_installation} onChange={(v) => setA('proper_installation', v)} />
          <YesNo label="Approved orientation" value={asm.proper_orientation} onChange={(v) => setA('proper_orientation', v)} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Reason">
              <select className="input" value={draft.reason} onChange={(e) => set('reason', e.target.value as Test['reason'])}>
                {TEST_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </Field>
            <Field label="Test date"><input className="input" type="date" value={draft.test_date} onChange={(e) => e.target.value && set('test_date', e.target.value)} /></Field>
            <Field label="Time"><input className="input" type="time" value={draft.test_time ?? ''} onChange={(e) => set('test_time', e.target.value || null)} /></Field>
          </div>
          <Photos target={{ organizationId: test.organization_id, siteId: site.id, assemblyId: assembly.id }} title="Assembly photos (location, nameplate)" />
        </Card>
      )}

      {step === 'initial' && (
        <>
          <ReadingsForm typeCode={type} readings={draft.initial_readings} onChange={(r) => set('initial_readings', r)} />
          {isRP && (
            <Card title="Relief valve">
              <YesNo label="Air gap under the relief valve meets requirements" value={draft.rp_air_gap_ok} onChange={(v) => set('rp_air_gap_ok', v)} />
              <YesNo label="Relief valve exercised before test" value={draft.relief_valve_exercised} onChange={(v) => set('relief_valve_exercised', v)} />
            </Card>
          )}
          <ResultCard label={inspection ? 'Inspection result' : 'Initial test result'} value={draft.initial_result} suggestion={suggestionInitial}
            onChange={(v) => {
              set('initial_result', v)
              if (v === 'pass') { set('repaired', false); set('could_not_repair', false) }
              // Testing only: a failed assembly isn't repaired on this visit.
              if (v === 'fail' && !offersRepairs) { set('repaired', false); set('could_not_repair', true) }
            }} />
          {draft.initial_result === 'fail' && !offersRepairs && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              Recorded as failed. The job will be marked <strong>needs retest</strong> when you sign.
              {site.purveyor?.failed_repair_notice_days != null && <> {site.purveyor.name} asks to be told if a failed assembly can't be repaired within {site.purveyor.failed_repair_notice_days} days.</>}
              {site.purveyor?.file_failed_tests_immediately && <> {site.purveyor.name} wants failed tests filed right away.</>}
            </div>
          )}
        </>
      )}

      {step === 'repair' && (
        draft.initial_result !== 'fail' ? (
          <Card title="Repair"><p className="text-slate-700">{draft.initial_result === 'pass' ? 'The assembly passed. No repair needed.' : 'Choose the initial result first.'}</p></Card>
        ) : (
          <>
            <Card title="The assembly failed. What now?">
              <Choice label="" value={draft.repaired ? (draft.could_not_repair ? 'cannot' : 'repaired') : draft.could_not_repair ? 'cannot' : ''}
                onChange={(v) => { set('repaired', v === 'repaired'); set('could_not_repair', v === 'cannot') }}
                options={[['repaired', 'Repaired it now'], ['cannot', "Can't repair it now"]]} />
              {draft.could_not_repair && (
                <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
                  The job will be marked <strong>needs retest</strong> when you sign.
                  {site.purveyor?.failed_repair_notice_days != null && <> {site.purveyor.name} asks to be told if a failed assembly can't be repaired within {site.purveyor.failed_repair_notice_days} days.</>}
                  {site.purveyor?.file_failed_tests_immediately && <> {site.purveyor.name} wants failed tests filed right away.</>}
                </div>
              )}
            </Card>
            {draft.repaired && !draft.could_not_repair && (
              <>
                <RepairForm typeCode={type} repairs={draft.repairs ?? {}} onChange={(r) => set('repairs', r)}>
                  <Field label="What was done"><textarea className="input min-h-20" value={draft.repair_description ?? ''} onChange={(e) => set('repair_description', e.target.value)} /></Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Text label="Repaired by" value={draft.repaired_by} onChange={(v) => set('repaired_by', v)} />
                    <Field label="Repair date"><input className="input" type="date" value={draft.repair_date ?? draft.test_date} onChange={(e) => set('repair_date', e.target.value || null)} /></Field>
                  </div>
                </RepairForm>
                <h2 className="pt-2 text-lg font-semibold">Test after repair</h2>
                <ReadingsForm typeCode={type} readings={draft.final_readings} onChange={(r) => set('final_readings', r)} />
                <ResultCard label="Result after repair" value={draft.final_result} suggestion={suggestionFinal} onChange={(v) => set('final_result', v)} />
              </>
            )}
          </>
        )
      )}

      {step === 'other' && (
        <Card title="Other details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Num label="Line pressure (psi)" value={draft.line_pressure_psi} onChange={(v) => set('line_pressure_psi', v)} />
            {isDetector && (
              <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <Num label="Detector meter reading" value={draft.detector_meter_reading} onChange={(v) => set('detector_meter_reading', v)} />
                <select className="input w-auto" aria-label="Meter unit" value={draft.detector_meter_unit ?? 'gallons'} onChange={(e) => set('detector_meter_unit', e.target.value as Test['detector_meter_unit'])}>
                  <option value="gallons">gal</option><option value="cubic_feet">cu ft</option>
                </select>
              </div>
            )}
          </div>
          {!inspection && <>
            <Choice label="#1 shutoff valve" value={draft.shutoff_1_status ?? ''} onChange={(v) => set('shutoff_1_status', (v || null) as Test['shutoff_1_status'])} options={[['tight', 'Tight'], ['leaking', 'Leaking']]} />
            <Choice label="#2 shutoff valve" value={draft.shutoff_2_status ?? ''} onChange={(v) => set('shutoff_2_status', (v || null) as Test['shutoff_2_status'])} options={[['tight', 'Tight'], ['leaking', 'Leaking']]} />
            <YesNo label="Shutoff valve closed on arrival" value={draft.shutoff_closed_on_arrival} onChange={(v) => set('shutoff_closed_on_arrival', v)} />
          </>}
          <YesNo label="Service restored" value={draft.service_restored} onChange={(v) => set('service_restored', v)} />
          <YesNo label="Confined space" value={draft.confined_space} onChange={(v) => set('confined_space', v)} />
          {type === 'RPBA' && <YesNo label="Held backpressure (old tracker field)" value={draft.held_backpressure} onChange={(v) => set('held_backpressure', v)} />}
          <Text label="Buffer (old tracker field)" value={draft.buffer} onChange={(v) => set('buffer', v)} />
          <Field label="Comments" hint="Unapproved assembly, missing or defective parts, conditions that could affect it.">
            <textarea className="input min-h-24" value={draft.comments ?? ''} onChange={(e) => set('comments', e.target.value)} />
          </Field>
          <Photos target={{ organizationId: test.organization_id, siteId: site.id, assemblyId: assembly.id, testId: test.id }} title="Photos for this test" />
        </Card>
      )}

      {step === 'sign' && (
        <>
          <Card title="Test kit">
            {kits.length === 0 ? <p className="text-red-800">You have no active test kit. Add one under <Link className="underline" to="/me">My credentials</Link>.</p> : (
              <Field label="Kit used">
                <select className="input" value={draft.test_kit_id ?? ''} onChange={(e) => set('test_kit_id', e.target.value || null)}>
                  <option value="">Choose…</option>
                  {kits.map((k) => <option key={k.id} value={k.id}>{k.make} {k.model ?? ''} · SN {k.serial_number}{k.is_primary ? ' (primary)' : ''}</option>)}
                </select>
              </Field>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {kit && <span>Kit verified {formatDate(kit.last_lab_verification_date)} <ComplianceBadge kind="kit" result={kitCalibrationStatus(kit.last_lab_verification_date, draft.test_date, rules)} /></span>}
              <span>BAT {profile?.bat_cert_number ?? '(none on file)'} <ComplianceBadge kind="cert" result={certStatus(profile?.bat_cert_expiry ?? null, draft.test_date, rules)} /></span>
            </div>
          </Card>
          {warnings.length > 0 && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{warnings.map((w) => <p key={w}>{w} Your choice stands; the owner will see this note.</p>)}</div>}
          {unansweredReadings(type, draft.initial_readings).length > 0 && (
            <p className="text-sm text-slate-600">Not answered (optional): {unansweredReadings(type, draft.initial_readings).join('; ')}.</p>
          )}
          {blockers.length > 0 ? (
            <Card title="Before you can sign">
              <ul className="list-disc space-y-1 pl-5 text-red-800">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </Card>
          ) : (
            <Card title="Sign">
              <p className="text-sm text-slate-700">{ruleSet.data?.certification_statement}</p>
              <SignaturePad onChange={setSignature} />
              <p className="text-sm text-slate-600">Signing as {profile?.name}. After signing the test is locked and goes to the owner for review.</p>
            </Card>
          )}
        </>
      )}

      <ErrorNote error={save.error ?? sign.error} />
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 p-3 md:left-60">
        <div className="mx-auto flex max-w-5xl items-center gap-2">
          <button type="button" className="btn-secondary" disabled={idx === 0 || save.isPending} onClick={() => go(steps[idx - 1].key)}>Back</button>
          <span className="flex-1 text-center text-sm text-slate-500">{save.isPending ? 'Saving…' : dirty ? 'Saved on this phone' : 'Saved'}</span>
          {step !== 'sign'
            ? <button type="button" className="btn-primary" disabled={save.isPending} onClick={() => go(steps[idx + 1].key)}>Next</button>
            : <button type="button" className="btn-primary" disabled={blockers.length > 0 || !signature || sign.isPending} onClick={() => sign.mutate()}>{sign.isPending ? 'Signing…' : 'Sign and send'}</button>}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------
function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card space-y-4">
      <div><h2 className="text-lg font-semibold">{title}</h2>{hint && <p className="text-sm text-slate-600">{hint}</p>}</div>
      {children}
    </section>
  )
}

function Text({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string) => void }) {
  return <Field label={label}><input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>
}

function Num({ label, value, onChange, disabled }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; disabled?: boolean }) {
  return (
    <Field label={label}>
      <input className="input text-lg" type="number" inputMode="decimal" step="0.1" min="0" disabled={disabled}
        value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
    </Field>
  )
}

/** Two or three big buttons; tapping the selected one again clears it. */
function Choice({ label, value, onChange, options }: { label: string; value: string | null; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div>
      {label && <span className="label">{label}</span>}
      <div className="flex flex-wrap gap-2" role="group" aria-label={label || undefined}>
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(value === v ? '' : v)}
            className={`min-h-12 min-w-24 rounded-lg border-2 px-4 font-semibold ${value === v ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800'}`}>
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

function YesNo({ label, value, onChange, yes = 'Yes', no = 'No' }: { label: string; value: boolean | null | undefined; onChange: (v: boolean | null) => void; yes?: string; no?: string }) {
  return <Choice label={label} value={value === true ? 'y' : value === false ? 'n' : ''} onChange={(v) => onChange(v === 'y' ? true : v === 'n' ? false : null)} options={[['y', yes], ['n', no]]} />
}

function ReadingsForm({ typeCode, readings, onChange }: { typeCode: string; readings: Readings; onChange: (r: Test['initial_readings']) => void }) {
  const set = (k: string, v: number | boolean | string | null) => {
    const next = { ...readings, [k]: v } as Test['initial_readings']
    if (v === null || v === '') delete next[k]
    onChange(next)
  }
  const field = (f: ReadingField) => {
    if (f.kind === 'psid' || f.kind === 'inches') {
      const flagged = f.orFlag ? readings[f.orFlag.key] === true : false
      return (
        <div key={f.key} className="flex flex-wrap items-end gap-3">
          <div className="w-40"><Num label={`${f.label} (${f.kind === 'psid' ? 'psid' : 'in'})`} value={flagged ? null : (readings[f.key] as number | null)} disabled={flagged} onChange={(v) => set(f.key, v)} /></div>
          {f.orFlag && <Toggle label={f.orFlag.label} checked={flagged} onChange={(c) => { onChange({ ...Object.fromEntries(Object.entries(readings).filter(([k]) => k !== f.key && k !== f.orFlag!.key)), ...(c ? { [f.orFlag!.key]: true } : {}) } as Test['initial_readings']) }} />}
        </div>
      )
    }
    if (f.kind === 'yesno') return <YesNo key={f.key} label={f.label} yes={f.yesLabel} no={f.noLabel} value={readings[f.key] as boolean | null} onChange={(v) => set(f.key, v)} />
    return <Text key={f.key} label={f.label} value={(readings[f.key] as string) ?? null} onChange={(v) => set(f.key, v)} />
  }
  return <>{readingGroups(typeCode).map((g) => <Card key={g.key} title={g.title}>{g.fields.map(field)}</Card>)}</>
}

function ResultCard({ label, value, onChange, suggestion }: {
  label: string; value: PassFail | null; onChange: (v: PassFail | null) => void; suggestion: ReturnType<typeof suggestResult>
}) {
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">{label}</h2>
      {suggestion && (
        <p className={`rounded-lg p-2 text-sm ${suggestion.result === 'pass' ? 'bg-green-50 text-green-900' : 'bg-red-50 text-red-900'}`}>
          Suggested from your thresholds: <strong>{suggestion.result}</strong>{suggestion.reasons.length ? ` (${suggestion.reasons.join('; ')})` : ''}. You decide.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3" role="group" aria-label={label}>
        <button type="button" aria-pressed={value === 'pass'} onClick={() => onChange(value === 'pass' ? null : 'pass')}
          className={`min-h-16 rounded-xl border-2 text-xl font-bold ${value === 'pass' ? 'border-green-700 bg-green-700 text-white' : 'border-green-700 bg-white text-green-800'}`}>Pass</button>
        <button type="button" aria-pressed={value === 'fail'} onClick={() => onChange(value === 'fail' ? null : 'fail')}
          className={`min-h-16 rounded-xl border-2 text-xl font-bold ${value === 'fail' ? 'border-red-700 bg-red-700 text-white' : 'border-red-700 bg-white text-red-800'}`}>Fail</button>
      </div>
    </section>
  )
}

function RepairForm({ typeCode, repairs, onChange, children }: { typeCode: string; repairs: Repairs; onChange: (r: Repairs) => void; children: ReactNode }) {
  const comps = repairs.components ?? {}
  const update = (key: string, patch: Partial<RepairEntry>) => onChange({ ...repairs, components: { ...comps, [key]: { ...comps[key], ...patch } } })
  return (
    <Card title="Repair" hint="Use only original-manufacturer replacement parts (WAC 246-292-034(8)).">
      {repairComponents(typeCode).map((c) => {
        const e = comps[c.key] ?? {}
        return (
          <div key={c.key} className="space-y-2 rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-x-4">
              <span className="font-semibold">{c.label}</span>
              <Toggle label="Cleaned" checked={Boolean(e.cleaned)} onChange={(v) => update(c.key, { cleaned: v })} />
              <Toggle label="Replaced" checked={Boolean(e.replaced)} onChange={(v) => update(c.key, { replaced: v })} />
            </div>
            {(e.cleaned || e.replaced) && (
              <div className="flex flex-wrap gap-2" role="group" aria-label={`${c.label} parts`}>
                {REPAIR_PARTS.map((p) => {
                  const on = e.parts?.includes(p)
                  return (
                    <button key={p} type="button" aria-pressed={on}
                      onClick={() => update(c.key, { parts: on ? e.parts!.filter((x) => x !== p) : [...(e.parts ?? []), p] })}
                      className={`min-h-11 rounded-full border px-3 text-sm ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white'}`}>{p}</button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
      {children}
    </Card>
  )
}
