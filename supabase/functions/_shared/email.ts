// Email adapter (spec 10.4) and the report submission email (spec 6.3).
//   resend: Resend HTTP API. Needs RESEND_API_KEY and EMAIL_FROM.
//   log:    nothing is sent; the message is logged and a fake id returned. Default when no key is set,
//           so dev and tests can never email a real purveyor.
// No Deno- or npm-specific imports here so it can be unit-tested with Vitest.

export interface Attachment { filename: string; content: Uint8Array; contentType: string }
export interface OutgoingEmail { to: string[]; cc: string[]; replyTo?: string | null; subject: string; text: string; attachments: Attachment[] }
export interface EmailProvider { name: string; send(m: OutgoingEmail): Promise<{ id: string }> }

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>

export function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function resendProvider(apiKey: string, from: string, fetchFn: Fetch): EmailProvider {
  return {
    name: 'resend',
    async send(m) {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from, to: m.to, cc: m.cc.length ? m.cc : undefined, reply_to: m.replyTo || undefined, subject: m.subject, text: m.text,
          attachments: m.attachments.map((a) => ({ filename: a.filename, content: base64(a.content), content_type: a.contentType })),
        }),
      })
      if (!res.ok) throw new Error(`Email provider error ${res.status}: ${(await res.text()).slice(0, 300)}`)
      const body = await res.json() as { id?: string }
      return { id: body.id ?? 'unknown' }
    },
  }
}

export function logProvider(log: (msg: string) => void = console.log): EmailProvider {
  return {
    name: 'log',
    async send(m) {
      log(`[email:log] to=${m.to.join(',')} cc=${m.cc.join(',')} subject=${m.subject} attachments=${m.attachments.map((a) => a.filename).join(',')}`)
      return { id: `log-${Date.now()}` }
    },
  }
}

export function emailProviderFromEnv(env: (k: string) => string | undefined, fetchFn: Fetch): EmailProvider {
  const key = env('RESEND_API_KEY')
  if (!key) return logProvider()
  const from = env('EMAIL_FROM')
  if (!from) throw new Error('EMAIL_FROM is not set (e.g. "Lacey Backflow <reports@yourdomain.com>")')
  return resendProvider(key, from, fetchFn)
}

export interface SubmissionFacts {
  purveyorName: string | null
  purveyorEmail: string | null
  live: boolean
  ccCustomer: boolean
  customerEmail: string | null
  ownerEmail: string
  orgName: string
  orgPhone: string | null
  assemblyType: string
  serial: string | null
  address: string
  testDate: string           // already formatted for display
  result: string | null      // 'pass' | 'fail'
  testerName: string | null
  testerCert: string | null
  amended: boolean
  missingDocs: string[]      // documents the purveyor wants that aren't on file
}

/** Recipients and text of a report submission. In test mode everything goes to the owner only. */
export function buildSubmissionEmail(f: SubmissionFacts): { to: string[]; cc: string[]; subject: string; text: string; testMode: boolean } {
  const testMode = !f.live
  if (!testMode && !f.purveyorEmail) throw new Error(`No submission email for ${f.purveyorName ?? 'this water system'}. Add it in Settings > Purveyors.`)
  const realTo = f.purveyorEmail ? [f.purveyorEmail] : []
  const realCc = f.ccCustomer && f.customerEmail ? [f.customerEmail] : []
  const what = `${f.assemblyType}${f.serial ? ` SN ${f.serial}` : ''}, ${f.address}`
  const subject = `${f.amended ? 'Amended b' : 'B'}ackflow test report: ${what} (${f.testDate})`
  const lines = [
    `Hello${f.purveyorName ? ` ${f.purveyorName}` : ''},`,
    '',
    `Attached is the ${f.amended ? 'amended ' : ''}backflow assembly test report for ${what}, tested ${f.testDate}.`,
    `Result: ${f.result === 'pass' ? 'Passed' : f.result === 'fail' ? 'Failed' : 'See report'}.`,
    f.testerName ? `Tester: ${f.testerName}${f.testerCert ? `, BAT cert # ${f.testerCert}` : ''}. The report is signed electronically.` : '',
    f.amended ? 'This report replaces the earlier report for this test.' : '',
    '',
    'Thank you,',
    f.orgName,
    f.orgPhone ?? '',
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''))
  if (testMode) {
    lines.unshift(
      'TEST MODE: this email was sent to you instead of the water system.',
      `It would go to: ${realTo.join(', ') || '(no address set)'}${realCc.length ? `, cc ${realCc.join(', ')}` : ''}.`,
      'Switch this water system to live sending in Settings > Purveyors when you are ready.',
      '',
    )
  }
  if (f.missingDocs.length) lines.push('', `Note for the office: not attached because they are not on file: ${f.missingDocs.join(', ')}.`)
  return {
    to: testMode ? [f.ownerEmail] : realTo,
    cc: testMode ? [] : realCc,
    subject: testMode ? `[TEST] ${subject}` : subject,
    text: lines.join('\n'),
    testMode,
  }
}
