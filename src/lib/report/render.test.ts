import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { buildReportData, type ReportInput } from './data'
import { DEFAULT_LAYOUTS, layoutFor } from './layouts'
import { pdfSafe, renderReport } from './render'
import type { Assembly, Customer, Organization, Site, Test } from '../types'

const org = { id: 'o', name: 'Lacey Backflow & Irrigation', legal_name: null, logo_path: null, address_line1: '123 College St SE', address_line2: null,
  city: 'Lacey', state: 'WA', zip: '98503', phone: '360-555-0100', email: 'office@example.com', website: null, contractor_license_number: 'LACEYBI123AB',
  business_license_numbers: {}, default_invoice_terms: null, report_footer_text: 'Thank you for protecting our water.', timezone: 'America/Los_Angeles',
  jurisdiction: 'WA', default_start_address: null, owner_notification_email: null, settings: {} } as Organization
const site = { id: 's', street: '4410 Ruddell Rd SE', city: 'Lacey', state: 'WA', zip: '98503', facility_name: null, site_class: 'residential',
  purveyor_account_number: 'F-2231', meter_numbers: 'M-88', pws_id_override: null, contact_name: null, contact_phone: null, confined_space: false } as unknown as Site
const customer = { id: 'c', name: 'Maria Lopez', contact_name: null, phone: '360-555-0141', email: 'maria@example.com', billing_street: '4410 Ruddell Rd SE',
  billing_city: 'Lacey', billing_state: 'WA', billing_zip: '98503', mailing_street: null } as unknown as Customer
const assembly = { id: 'a', assembly_type: 'RPBA', manufacturer: 'Watts', model: '009M2', serial_number: 'WT-009331', size: '1', location: 'Shop, north wall',
  hazard_type: 'Process water', hazard_degree: 'high', protection: 'premises', installation_status: 'existing', wa_approved: true, usc_approved: true,
  proper_installation: true, proper_orientation: true, old_serial_number: null, meter_number: null, purveyor_assembly_id: 'HZ-77', next_due_date: '2027-09-30' } as unknown as Assembly
const test = {
  id: 't', organization_id: 'o', test_date: '2026-11-29', test_time: '09:40:00', reason: 'annual', locked: true, assembly_snapshot: {},
  initial_readings: { relief_valve_opened_at_psid: 2.6, cv2_closed_tight: false, cv1_held_psid: 5.1, cv1_closed_tight: true }, initial_result: 'fail',
  repaired: true, could_not_repair: false, repairs: { components: { cv2: { replaced: true, parts: ['Disc', 'Spring'] } } }, repair_description: 'Replaced CV2 rubber kit',
  repaired_by: 'Dev Tester', repair_date: '2026-11-29', repair_time: null,
  final_readings: { relief_valve_opened_at_psid: 2.7, cv2_closed_tight: true, cv1_held_psid: 5.4, cv1_closed_tight: true }, final_result: 'pass',
  line_pressure_psi: 64, shutoff_1_status: 'tight', shutoff_2_status: 'tight', relief_valve_exercised: true, shutoff_closed_on_arrival: false, service_restored: true,
  rp_air_gap_ok: true, detector_meter_reading: null, detector_meter_unit: null, comments: 'Customer asked for a copy “by email” – done.', confined_space: false,
  signed_at: '2026-11-29T17:50:00Z', signer_name: 'Dev Tester', cert_number_snapshot: 'BAT-DEV-1',
  kit_snapshot: { make: 'Mid-West Instrument', model: '845-5', serial_number: 'DEV-KIT-1', last_lab_verification_date: '2026-05-14' },
} as unknown as Test

const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAABaCAYAAAACcWsdAAADTklEQVR4nO3dTXbbIBQGUNLTJXTcNXWpWVPG2UM7aNWTurajH+A94N5pTiwknj4QlqVSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACgjZfoBjCeb99//Hz0t/e3VzVFM4qLXZ6F1DMCjJoUEw+dDalbQotaFBJ33QurvcFz5X/hGUXEPx7Nqo4GjtCiBQXEX7VDplb4weZLdAPIocWM6P3t9eXeZ9RaG2NcZ2tAYNH88k1o8dHW92dqQGAtrtdak9CilP/7/GgNWEtYVNT6ksX4ddXoe4WyoOjQiN4+/dXqc5eEi8kQFi4P11Kz5gTWQjKE1bPtCq351K45gbWITGGVZfu01aLmBNaisoTFbTvMsubQaoAUWAu4LZ4sYbURWnNpOZsXWJNz8tNT66WHr7U+aEbZZybPjPY7vve31xfhOp/a9ZayeCPtPWmynvil5Fxg3+tj20dpM7/1GOAVxB9XRvdMJ9bIYbVZLbRGnslvetXdcAemlivPJc96uTVDWJUyxwn8mTMDZNbj0LPuDj+ULetBO6Jm4GQJr1nCqpS59uXWbI+d7t1Xuz94hml6y3CJepNMlsCsbZbQajGT3/v/rUX00alndEcfqDN6HtxehTbLSf3I6PtXezDJNDhF9c2pGVYp4xROdCe32H70PvU0Yt217p/o/o8cSE4HVin5iydTm2tdMmbap15GCq1e/bNnLazXdnv2x6U3oWQtnOgR6JnaN0dm2KcestdedM3NPqvbXP5WbITCGaGNR2Tbnx4y92umts3+5qMqi39ZCqeU3G37TNQ3jaPIFAyl5DuZNzXalbUWq31bEd1JpYwdVuyTpfaytOORmksPmfar6lQx22iX6UBTT3RfR2//jFnurL/UoAwdl3VaTltRtZeh5q/Kerm3R5M7vFe4H4R4GW4GVm99DXvHtbCilD51oNbyqHbQo0c7BbSuVvVgVpXPcCORsOKeHvcfqbN43X4ycLWzjXZ8puX9R+osh66PPTna6SN/m0GcWe9BouFbc+519JFCElacVas+1Fk+IfetlHI80BQPV0Q93YC6Qn9JvpdCAkoJegnFkQATVkAaXp4JAAAAAAAAAAAAAAAAAAAAAAAAAAAAACT2C6ckkdeTBELlAAAAAElFTkSuQmCC'

const input: ReportInput = {
  test, assembly, assemblyType: { code: 'RPBA', name: 'Reduced Pressure Backflow Assembly' }, site, customer,
  purveyor: { name: 'City of Lacey', pws_id: '43150' } as never, org, tester: { name: 'Dev Tester', phone: '360-555-0199', bat_cert_number: 'BAT-DEV-1' },
  signatures: { initial: SIG, final: SIG }, certificationStatement: 'I certify that I personally inspected and field tested the assembly described above.', version: 1,
  now: new Date('2026-11-30T01:00:00Z'),
}

describe('report data', () => {
  it('flattens what the layouts need', () => {
    const d = buildReportData(input)
    expect(d.values['site.address']).toBe('4410 Ruddell Rd SE, Lacey, WA 98503')
    expect(d.values['initial.kit_serial']).toBe('DEV-KIT-1')
    expect(d.values['test.final_result']).toBe('pass')
    expect(d.hasFinal).toBe(true)
    expect(d.repairLines[0]).toBe('Check valve 2: replaced (Disc, Spring)')
    expect(d.values['site.use']).toBe('domestic')
  })
  it('notes a failed assembly that was not repaired and shows no final test', () => {
    const d = buildReportData({ ...input, test: { ...test, repaired: false, could_not_repair: true, final_result: null } })
    expect(d.hasFinal).toBe(false)
    expect(String(d.values['test.comments'])).toContain('not repaired')
  })
})

describe('renderReport', () => {
  it('replaces characters the standard fonts cannot draw', () => {
    expect(pdfSafe('“by email” – done ≥ 1 ✓')).toBe('"by email" - done >= 1 ?')
  })
  for (const code of Object.keys(DEFAULT_LAYOUTS)) {
    it(`renders the ${code} layout`, async () => {
      const bytes = await renderReport(layoutFor(code), buildReportData(input))
      const doc = await PDFDocument.load(bytes)
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1)
      expect(doc.getPageCount()).toBeLessThanOrEqual(2)
      if (process.env.REPORT_SAMPLES) { mkdirSync(process.env.REPORT_SAMPLES, { recursive: true }); writeFileSync(`${process.env.REPORT_SAMPLES}/${code}.pdf`, bytes) }
    })
  }
  it('fits a passing test without repairs on one page', async () => {
    const passing = { ...test, initial_readings: test.final_readings, initial_result: 'pass', repaired: false, final_result: null } as Test
    for (const code of Object.keys(DEFAULT_LAYOUTS)) {
      const bytes = await renderReport(layoutFor(code), buildReportData({ ...input, test: passing }))
      if (process.env.REPORT_SAMPLES) writeFileSync(`${process.env.REPORT_SAMPLES}/${code}_pass.pdf`, bytes)
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
    }
  })
  it('uses a template override from field_mappings', () => {
    expect(layoutFor('lacey', { title: 'Custom', sections: [] }).title).toBe('Custom')
    expect(layoutFor('lacey', {}).subtitle).toBe('City of Lacey')
  })
})
