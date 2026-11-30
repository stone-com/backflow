// Report submissions to water systems (spec 6.3). Email ones are sent by the send-submission Edge Function.
import { supabase } from './supabase'

export interface Submission {
  id: string
  organization_id: string
  report_id: string
  test_id: string
  purveyor_id: string | null
  method: 'email' | 'portal_assist'
  status: 'queued' | 'sent' | 'marked_submitted' | 'rejected' | 'cancelled'
  failed_test: boolean
  test_mode: boolean | null
  to_emails: string[] | null
  cc_emails: string[] | null
  message_id: string | null
  last_error: string | null
  attempts: number
  sent_at: string | null
  confirmation_number: string | null
  rejection_reason: string | null
  notes: string | null
  created_at: string
}

export const SUBMISSION_STATUS: Record<Submission['status'], string> = {
  queued: 'To send', sent: 'Emailed', marked_submitted: 'Entered in portal', rejected: 'Rejected', cancelled: 'Not sent',
}

export interface SendResult { id: string; ok: boolean; test_mode?: boolean; error?: string }

export async function sendSubmissions(ids: string[]): Promise<SendResult[]> {
  if (!ids.length) return []
  const { data, error } = await supabase.functions.invoke('send-submission', { body: { submission_ids: ids } })
  if (error) {
    // the function's own message is in the response body
    const ctx = (error as { context?: Response }).context
    const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
    throw new Error(body?.error ?? error.message)
  }
  return (data as { results: SendResult[] }).results
}

/** After approval: send right away when the water system takes email and sends immediately. */
export async function sendAfterApproval(testIds: string[]): Promise<SendResult[]> {
  if (!testIds.length) return []
  const { data, error } = await supabase.from('submissions').select('id, purveyor_id').in('test_id', testIds).eq('status', 'queued').eq('method', 'email')
  if (error) throw error
  const rows = data as { id: string; purveyor_id: string | null }[]
  const pids = [...new Set(rows.map((r) => r.purveyor_id).filter(Boolean))] as string[]
  const daily = new Set<string>()
  if (pids.length) {
    const s = await supabase.from('purveyor_settings').select('purveyor_id, batch_sending').in('purveyor_id', pids).is('deleted_at', null)
    for (const r of (s.data ?? []) as { purveyor_id: string; batch_sending: string }[]) if (r.batch_sending === 'daily') daily.add(r.purveyor_id)
  }
  return sendSubmissions(rows.filter((r) => r.purveyor_id && !daily.has(r.purveyor_id)).map((r) => r.id))
}
