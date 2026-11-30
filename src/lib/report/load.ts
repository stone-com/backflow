// Loads everything a report needs, renders it, and stores approved PDFs (bucket "reports").
import { supabase } from '../supabase'
import type { Assembly, AssemblyType, Customer, Organization, Profile, Purveyor, PurveyorSettings, ReportTemplate, RuleSet, Site, Test, TestSignature } from '../types'
import { buildReportData, type ReportInput } from './data'
import { layoutFor } from './layouts'
import { renderReport } from './render'

export const GENERIC_TEMPLATE_ID = '00000000-0000-4000-8000-000000000101'

export interface LoadedReport {
  input: ReportInput
  templates: (ReportTemplate & { field_mappings: unknown })[]
  /** The template this purveyor uses (Settings > Purveyors), or the generic WA report. */
  defaultTemplateId: string
}

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data
}

export async function loadReport(testId: string): Promise<LoadedReport> {
  const test = await must(supabase.from('tests').select('*').eq('id', testId).single()) as Test
  const [assembly, job, signatures, tester, templates, reportCount] = await Promise.all([
    must(supabase.from('assemblies').select('*').eq('id', test.assembly_id).single()) as Promise<Assembly>,
    must(supabase.from('jobs').select('site:sites(*, customer:customers(*), purveyor:purveyors(*))').eq('id', test.job_id).single()) as Promise<{ site: Site & { customer: Customer; purveyor: Purveyor | null } }>,
    must(supabase.from('test_signatures').select('*').eq('test_id', testId).is('deleted_at', null).order('signed_at', { ascending: false })) as Promise<TestSignature[]>,
    must(supabase.from('profiles').select('name, phone, bat_cert_number').eq('id', test.tester_id).maybeSingle()) as Promise<Pick<Profile, 'name' | 'phone' | 'bat_cert_number'> | null>,
    must(supabase.from('report_templates').select('*').eq('active', true).is('deleted_at', null).order('name')) as Promise<(ReportTemplate & { field_mappings: unknown })[]>,
    supabase.from('reports').select('id', { count: 'exact', head: true }).eq('test_id', testId),
  ])
  const site = job.site
  const [org, type, settings, ruleSets] = await Promise.all([
    must(supabase.from('organizations').select('*').eq('id', test.organization_id).single()) as Promise<Organization>,
    must(supabase.from('assembly_types').select('code, name').eq('code', ((test.assembly_snapshot?.assembly_type as string) ?? assembly.assembly_type)).maybeSingle()) as Promise<Pick<AssemblyType, 'code' | 'name'> | null>,
    site.purveyor ? must(supabase.from('purveyor_settings').select('*').eq('purveyor_id', site.purveyor.id).maybeSingle()) as Promise<PurveyorSettings | null> : Promise.resolve(null),
    must(supabase.from('rule_sets').select('*').eq('active', true).is('deleted_at', null).order('organization_id', { ascending: true, nullsFirst: false }).order('effective_date', { ascending: false })) as Promise<RuleSet[]>,
  ])
  const ruleSet = ruleSets.find((r) => r.jurisdiction === org.jurisdiction) ?? ruleSets[0]

  let logo: ReportInput['logo'] = null
  if (org.logo_path && /\.(png|jpe?g)$/i.test(org.logo_path)) {
    const dl = await supabase.storage.from('branding').download(org.logo_path)
    if (dl.data) logo = { bytes: new Uint8Array(await dl.data.arrayBuffer()), type: /\.png$/i.test(org.logo_path) ? 'png' : 'jpg' }
  }

  let amendedNote: string | null = null
  if (test.amended_from_test_id) {
    const orig = await must(supabase.from('tests').select('test_date').eq('id', test.amended_from_test_id).maybeSingle()) as Pick<Test, 'test_date'> | null
    amendedNote = `replaces the report for the test of ${orig?.test_date ?? 'an earlier date'}. ${(test.review_notes ?? '').replace(/^Amendment: /, '')}`.trim()
  }

  const defaultTemplateId = settings?.report_template_id ?? site.purveyor?.report_template_id ?? GENERIC_TEMPLATE_ID
  return {
    templates, defaultTemplateId,
    input: {
      test, assembly, assemblyType: type, site, customer: site.customer, purveyor: site.purveyor, org, tester,
      signatures: { initial: signatures.find((s) => s.kind === 'initial')?.image_data ?? null, final: signatures.find((s) => s.kind === 'final')?.image_data ?? null },
      logo, certificationStatement: ruleSet?.certification_statement ?? '', version: (reportCount.count ?? 0) + 1, amendedNote,
    },
  }
}

export async function renderLoaded(loaded: LoadedReport, templateId: string): Promise<Uint8Array> {
  const tpl = loaded.templates.find((t) => t.id === templateId) ?? loaded.templates.find((t) => t.id === GENERIC_TEMPLATE_ID)
  return renderReport(layoutFor(tpl?.code ?? 'generic_wa', tpl?.field_mappings), buildReportData(loaded.input))
}

/** Render and upload the PDF; returns where it was stored. */
export async function storeReport(loaded: LoadedReport, templateId: string): Promise<{ path: string; size: number }> {
  const bytes = await renderLoaded(loaded, templateId)
  const t = loaded.input.test
  const path = `${t.organization_id}/${t.id}/v${loaded.input.version}-${crypto.randomUUID().slice(0, 8)}.pdf`
  const { error } = await supabase.storage.from('reports').upload(path, new Blob([bytes as BlobPart], { type: 'application/pdf' }), { contentType: 'application/pdf' })
  if (error) throw error
  return { path, size: bytes.byteLength }
}

/** Approve a test: store its PDF, then approve and record the report in one database call. */
export async function approveWithReport(testId: string, templateId?: string): Promise<void> {
  const loaded = await loadReport(testId)
  const tpl = templateId ?? loaded.defaultTemplateId
  const { path, size } = await storeReport(loaded, tpl)
  const { error } = await supabase.rpc('approve_test', { p_test: testId, p_report_path: path, p_template: tpl, p_file_size: size })
  if (error) throw error
}

export async function regenerateReport(testId: string, templateId: string, note?: string): Promise<void> {
  const loaded = await loadReport(testId)
  const { path, size } = await storeReport(loaded, templateId)
  const { error } = await supabase.rpc('regenerate_report', { p_test: testId, p_report_path: path, p_template: templateId, p_file_size: size, p_note: note ?? null })
  if (error) throw error
}

export async function reportUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('reports').createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}
