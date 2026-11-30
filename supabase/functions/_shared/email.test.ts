import { describe, expect, it } from 'vitest'
import { base64, buildSubmissionEmail, emailProviderFromEnv, resendProvider, type SubmissionFacts } from './email'

const facts: SubmissionFacts = {
  purveyorName: 'City of Lacey', purveyorEmail: 'backflow@city.example', live: false, ccCustomer: true, customerEmail: 'cust@example.com',
  ownerEmail: 'owner@example.com', orgName: 'Lacey Backflow & Irrigation', orgPhone: '360-555-0100', assemblyType: 'DCVA', serial: 'WT-1',
  address: '1 Main St, Lacey', testDate: '11/29/2026', result: 'pass', testerName: 'Dev Tester', testerCert: 'B1', amended: false, missingDocs: [],
}

describe('submission email', () => {
  it('goes only to the owner in test mode', () => {
    const e = buildSubmissionEmail(facts)
    expect(e.testMode).toBe(true)
    expect(e.to).toEqual(['owner@example.com'])
    expect(e.cc).toEqual([])
    expect(e.subject).toMatch(/^\[TEST\] Backflow test report: DCVA SN WT-1/)
    expect(e.text).toContain('It would go to: backflow@city.example, cc cust@example.com')
  })
  it('goes to the purveyor and copies the customer when live', () => {
    const e = buildSubmissionEmail({ ...facts, live: true })
    expect(e.to).toEqual(['backflow@city.example'])
    expect(e.cc).toEqual(['cust@example.com'])
    expect(e.subject.startsWith('[TEST]')).toBe(false)
  })
  it('refuses a live send without an address', () => {
    expect(() => buildSubmissionEmail({ ...facts, live: true, purveyorEmail: null })).toThrow(/No submission email/)
  })
  it('marks amendments and missing documents', () => {
    const e = buildSubmissionEmail({ ...facts, live: true, amended: true, missingDocs: ['BAT cert card'] })
    expect(e.subject).toMatch(/^Amended backflow test report/)
    expect(e.text).toContain('not on file: BAT cert card')
  })
})

describe('email providers', () => {
  it('logs instead of sending without an API key', () => {
    expect(emailProviderFromEnv(() => undefined, async () => { throw new Error('no') }).name).toBe('log')
  })
  it('posts to Resend with base64 attachments', async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null
    const p = resendProvider('k', 'Reports <r@x.example>', async (url, init) => {
      sent = { url, body: JSON.parse(init.body) }
      return { ok: true, status: 200, json: async () => ({ id: 'abc' }), text: async () => '' }
    })
    const r = await p.send({ to: ['a@x.example'], cc: [], subject: 's', text: 't', attachments: [{ filename: 'r.pdf', content: new Uint8Array([37, 80, 68, 70]), contentType: 'application/pdf' }] })
    expect(r.id).toBe('abc')
    expect(sent!.url).toBe('https://api.resend.com/emails')
    expect((sent!.body.attachments as { content: string }[])[0].content).toBe(base64(new Uint8Array([37, 80, 68, 70])))
  })
})
