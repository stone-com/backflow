// Email approved reports to their water systems (spec 6.3, M9). Owner only.
// Purveyors not switched to live sending (Settings > Purveyors) are in test mode: the email goes to the owner instead.
//
// POST { submission_ids: string[] }  ->  { results: [{ id, ok, test_mode?, error? }] }
// Secrets: RESEND_API_KEY and EMAIL_FROM. Without RESEND_API_KEY nothing is sent (the email is only logged).
// Deploy: npx supabase functions deploy send-submission
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import { buildSubmissionEmail, emailProviderFromEnv, type Attachment } from '../_shared/email.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const usDate = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: userData } = await asCaller.auth.getUser()
  if (!userData.user) return json({ error: 'Not signed in' }, 401)
  const { data: caller } = await asCaller.from('profiles').select('id, organization_id, role, active, email').eq('id', userData.user.id).maybeSingle()
  if (!caller || caller.role !== 'owner' || !caller.active) return json({ error: 'Only the owner can send reports' }, 403)

  let ids: string[] = []
  try { ids = ((await req.json()) as { submission_ids?: string[] }).submission_ids ?? [] } catch { return json({ error: 'Invalid JSON' }, 400) }
  if (!ids.length || ids.length > 100) return json({ error: 'Send 1 to 100 submissions at a time' }, 400)

  let provider
  try { provider = emailProviderFromEnv((k) => Deno.env.get(k), fetch) } catch (e) { return json({ error: String((e as Error).message) }, 500) }
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: org } = await admin.from('organizations').select('name, legal_name, phone, owner_notification_email').eq('id', caller.organization_id).single()
  const results: { id: string; ok: boolean; test_mode?: boolean; error?: string }[] = []

  for (const id of ids) {
    const { data: sub } = await admin.from('submissions').select('*').eq('id', id).eq('organization_id', caller.organization_id).is('deleted_at', null).maybeSingle()
    if (!sub) { results.push({ id, ok: false, error: 'Not found' }); continue }
    if (sub.method !== 'email') { results.push({ id, ok: false, error: 'This water system uses a portal; mark it submitted instead' }); continue }
    if (!(sub.status === 'queued' || (sub.status === 'sent' && sub.test_mode))) { results.push({ id, ok: false, error: 'Already sent' }); continue }
    try {
      const { data: report } = await admin.from('reports').select('storage_path').eq('id', sub.report_id).single()
      const { data: test } = await admin.from('tests')
        .select('test_date, overall_result, initial_result, signer_name, cert_number_snapshot, tester_id, test_kit_id, amended_from_test_id, assembly_snapshot, assembly:assemblies(assembly_type, serial_number), job:jobs(site:sites(street, city, customer:customers(email)))')
        .eq('id', sub.test_id).single()
      const purveyor = sub.purveyor_id ? (await admin.from('purveyors').select('name, submission_email, requires_cert_and_kit_docs').eq('id', sub.purveyor_id).single()).data : null
      const settings = sub.purveyor_id ? (await admin.from('purveyor_settings').select('*').eq('purveyor_id', sub.purveyor_id)
        .eq('organization_id', caller.organization_id).is('deleted_at', null).maybeSingle()).data : null
      // deno-lint-ignore no-explicit-any
      const t = test as any
      const snap = t.assembly_snapshot ?? {}
      const site = t.job?.site

      const attachments: Attachment[] = []
      const pdf = await admin.storage.from('reports').download(report!.storage_path)
      if (pdf.error || !pdf.data) throw new Error('Could not read the report PDF')
      const serial = snap.serial_number ?? t.assembly?.serial_number ?? null
      attachments.push({ filename: `backflow-test-${serial ?? sub.test_id.slice(0, 8)}-${t.test_date}.pdf`, content: new Uint8Array(await pdf.data.arrayBuffer()), contentType: 'application/pdf' })

      const missingDocs: string[] = []
      if (settings?.attach_cert_and_kit_docs ?? purveyor?.requires_cert_and_kit_docs) {
        const { data: tester } = await admin.from('profiles').select('bat_cert_card_path').eq('id', t.tester_id).maybeSingle()
        const { data: kit } = t.test_kit_id ? await admin.from('test_kits').select('lab_document_path').eq('id', t.test_kit_id).maybeSingle() : { data: null }
        for (const [label, path] of [['BAT cert card', tester?.bat_cert_card_path], ['test kit accuracy verification', kit?.lab_document_path]] as const) {
          if (!path) { missingDocs.push(label); continue }
          const f = await admin.storage.from('credentials').download(path)
          if (f.error || !f.data) { missingDocs.push(label); continue }
          const ext = path.split('.').pop()?.toLowerCase() ?? 'pdf'
          attachments.push({ filename: `${label.replace(/\s+/g, '-')}.${ext}`, content: new Uint8Array(await f.data.arrayBuffer()),
            contentType: ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg' })
        }
      }

      const mail = buildSubmissionEmail({
        purveyorName: purveyor?.name ?? null,
        purveyorEmail: settings?.submission_email_override?.trim() || purveyor?.submission_email || null,
        live: Boolean(settings?.live_sending), ccCustomer: settings?.cc_customer_default ?? true, customerEmail: site?.customer?.email ?? null,
        ownerEmail: org?.owner_notification_email || caller.email, orgName: org?.legal_name || org?.name || '', orgPhone: org?.phone ?? null,
        assemblyType: snap.assembly_type ?? t.assembly?.assembly_type ?? '', serial,
        address: [site?.street, site?.city].filter(Boolean).join(', '), testDate: usDate(t.test_date),
        result: t.overall_result ?? t.initial_result, testerName: t.signer_name, testerCert: t.cert_number_snapshot,
        amended: Boolean(t.amended_from_test_id), missingDocs,
      })
      const sent = await provider.send({ ...mail, replyTo: org?.owner_notification_email || caller.email, attachments })
      await admin.from('submissions').update({
        status: 'sent', test_mode: mail.testMode, to_emails: mail.to, cc_emails: mail.cc, message_id: `${provider.name}:${sent.id}`,
        sent_at: new Date().toISOString(), sent_by: caller.id, attempts: (sub.attempts ?? 0) + 1, last_error: null,
        notes: missingDocs.length ? `Not attached (not on file): ${missingDocs.join(', ')}` : null, updated_by: caller.id,
      }).eq('id', id)
      await admin.from('audit_log').insert({ organization_id: caller.organization_id, actor_id: caller.id, action: 'send_submission',
        entity: 'submissions', entity_id: id, after: { to: mail.to, cc: mail.cc, test_mode: mail.testMode, provider: provider.name } })
      results.push({ id, ok: true, test_mode: mail.testMode })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      await admin.from('submissions').update({ last_error: msg, attempts: (sub.attempts ?? 0) + 1, updated_by: caller.id }).eq('id', id)
      results.push({ id, ok: false, error: msg })
    }
  }
  return json({ results })
})
