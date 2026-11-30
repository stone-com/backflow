// Builds the flat report data from a test and its related records. Keys used by the layouts:
//   org.*        name, address, phone, email, license
//   purveyor.*   name, pws_id (site override first)
//   site.*       facility, address, account, meter, class, contact, facility_or_customer, use (domestic/irrigation/fire)
//   customer.*   name, phone, email, mailing
//   assembly.*   type, type_name, make, model, serial, size, location, hazard, hazard_degree, protection,
//                installation_status, ww_status, old_serial, bypass, purveyor_id, next_due,
//                wa_approved, usc_approved, proper_installation, proper_orientation
//   test.*       date_time, reason, initial_result, final_result, line_pressure, shutoff_1, shutoff_2, detector_meter,
//                rv_exercised, sov_closed, service_restored, rp_air_gap_ok, confined_space, comments, signed_at
//   airgap.*     diameter, separation, approved
//   initial.* / final.*   tester_name, tester_cert, tester_phone, date_time, kit, kit_serial, kit_verified
import { addressLine } from '../format'
import { formatDate, formatDateTime } from '../dates'
import { repairComponents } from '../readings'
import { TEST_REASONS } from '../jobs'
import type { Assembly, AssemblyType, Customer, Organization, Profile, Purveyor, Site, Test } from '../types'
import type { ReportData, Value } from './types'

export interface ReportInput {
  test: Test
  assembly: Assembly
  assemblyType: Pick<AssemblyType, 'code' | 'name'> | null
  site: Site
  customer: Customer
  purveyor: Purveyor | null
  org: Organization
  tester: Pick<Profile, 'name' | 'phone' | 'bat_cert_number'> | null
  signatures: { initial?: string | null; final?: string | null }
  logo?: ReportData['logo']
  certificationStatement: string
  version: number
  amendedNote?: string | null
  now?: Date
}

const time = (t: string | null | undefined) => (t ? t.slice(0, 5) : '')

export function buildReportData(i: ReportInput): ReportData {
  const { test: t, site, customer: c, purveyor, org } = i
  // Signed tests carry a snapshot of the assembly as it was at the test.
  const a = { ...i.assembly, ...(t.locked && t.assembly_snapshot && Object.keys(t.assembly_snapshot).length ? t.assembly_snapshot : {}) } as Assembly
  const kit = t.kit_snapshot
  const hasFinal = t.initial_result === 'fail' && t.repaired && !t.could_not_repair
  const hazard = (a.hazard_type ?? '').toLowerCase()
  const mailing = c.mailing_street ? addressLine({ street: c.mailing_street, city: c.mailing_city, state: c.mailing_state, zip: c.mailing_zip })
    : addressLine({ street: c.billing_street, city: c.billing_city, state: c.billing_state, zip: c.billing_zip })
  const orgAddress = [org.address_line1, org.address_line2, [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ')
  const dateTime = `${formatDate(t.test_date)}${t.test_time ? ` ${time(t.test_time)}` : ''}`
  const kitText = kit ? [kit.make, kit.model].filter(Boolean).join(' ') : ''
  const testerBlock = (p: 'initial' | 'final', date: string): Record<string, Value> => ({
    [`${p}.tester_name`]: t.signer_name ?? i.tester?.name ?? null,
    [`${p}.tester_cert`]: t.cert_number_snapshot ?? i.tester?.bat_cert_number ?? null,
    [`${p}.tester_phone`]: i.tester?.phone ?? null,
    [`${p}.date_time`]: date,
    [`${p}.kit`]: kitText,
    [`${p}.kit_serial`]: kit?.serial_number ?? null,
    [`${p}.kit_verified`]: kit?.last_lab_verification_date ? formatDate(kit.last_lab_verification_date) : null,
  })
  const r = t.initial_readings ?? {}

  const values: Record<string, Value> = {
    'org.name': org.legal_name || org.name, 'org.address': orgAddress, 'org.phone': org.phone, 'org.email': org.email,
    'org.license': org.contractor_license_number,
    'purveyor.name': purveyor?.name ?? null, 'purveyor.pws_id': site.pws_id_override || purveyor?.pws_id || null,
    'site.facility': site.facility_name, 'site.address': addressLine(site), 'site.account': site.purveyor_account_number,
    'site.meter': a.meter_number || site.meter_numbers, 'site.class': site.site_class,
    'site.contact': [site.contact_name, site.contact_phone].filter(Boolean).join(', ') || null,
    'site.facility_or_customer': site.facility_name ? `${site.facility_name} (${c.name})` : c.name,
    'site.use': hazard.includes('fire') ? 'fire' : hazard.includes('irrig') ? 'irrigation' : 'domestic',
    'customer.name': [c.name, c.contact_name].filter(Boolean).join(', '), 'customer.phone': c.phone, 'customer.email': c.email, 'customer.mailing': mailing,
    'assembly.type': a.assembly_type, 'assembly.type_name': i.assemblyType ? `${i.assemblyType.code} - ${i.assemblyType.name}` : a.assembly_type,
    'assembly.make': a.manufacturer, 'assembly.model': a.model, 'assembly.serial': a.serial_number, 'assembly.size': a.size,
    'assembly.location': a.location, 'assembly.hazard': a.hazard_type,
    'assembly.hazard_degree': a.hazard_degree === 'unknown' ? null : a.hazard_degree,
    'assembly.protection': a.protection === 'premises' ? 'Premises isolation' : a.protection === 'in_premises' ? 'In-premises' : null,
    'assembly.installation_status': a.installation_status,
    'assembly.ww_status': a.installation_status === 'replacement' ? 'replaced' : a.installation_status,
    'assembly.old_serial': a.old_serial_number,
    'assembly.bypass': [a.bypass_manufacturer, a.bypass_model, a.bypass_serial_number && `SN ${a.bypass_serial_number}`, a.bypass_size && `${a.bypass_size}"`].filter(Boolean).join(' ') || null,
    'assembly.purveyor_id': a.purveyor_assembly_id, 'assembly.next_due': a.next_due_date ? formatDate(a.next_due_date) : null,
    'assembly.wa_approved': a.wa_approved, 'assembly.usc_approved': a.usc_approved,
    'assembly.proper_installation': a.proper_installation, 'assembly.proper_orientation': a.proper_orientation,
    'test.date_time': dateTime, 'test.reason': TEST_REASONS.find((x) => x.value === t.reason)?.label ?? t.reason,
    'test.initial_result': t.initial_result, 'test.final_result': hasFinal ? t.final_result : null,
    'test.line_pressure': t.line_pressure_psi != null ? String(t.line_pressure_psi) : null,
    'test.shutoff_1': t.shutoff_1_status === 'tight' ? 'Tight' : t.shutoff_1_status === 'leaking' ? 'Leaking' : null,
    'test.shutoff_2': t.shutoff_2_status === 'tight' ? 'Tight' : t.shutoff_2_status === 'leaking' ? 'Leaking' : null,
    'test.detector_meter': t.detector_meter_reading != null ? `${t.detector_meter_reading} ${t.detector_meter_unit === 'cubic_feet' ? 'cu ft' : 'gal'}` : null,
    'test.rv_exercised': t.relief_valve_exercised, 'test.sov_closed': t.shutoff_closed_on_arrival, 'test.service_restored': t.service_restored,
    'test.rp_air_gap_ok': t.rp_air_gap_ok, 'test.confined_space': t.confined_space ?? site.confined_space,
    'test.comments': [t.comments, !t.repaired && t.could_not_repair ? 'Assembly failed and was not repaired on this visit.' : null].filter(Boolean).join('\n') || null,
    'test.signed_at': t.signed_at ? formatDateTime(t.signed_at) : '',
    'airgap.diameter': r.supply_pipe_diameter_in != null ? String(r.supply_pipe_diameter_in) : null,
    'airgap.separation': r.separation_in != null ? String(r.separation_in) : null,
    'airgap.approved': typeof r.approved === 'boolean' ? r.approved : null,
    ...testerBlock('initial', dateTime),
    ...testerBlock('final', `${formatDate(t.repair_date ?? t.test_date)}${t.repair_time ? ` ${time(t.repair_time)}` : ''}`),
  }

  const comps = t.repairs?.components ?? {}
  const repairLines = !t.repaired ? [] : [
    ...repairComponents(a.assembly_type).filter((cp) => comps[cp.key]?.cleaned || comps[cp.key]?.replaced || comps[cp.key]?.parts?.length)
      .map((cp) => {
        const e = comps[cp.key]!
        return `${cp.label}: ${[e.cleaned && 'cleaned', e.replaced && 'replaced'].filter(Boolean).join(' and ')}${e.parts?.length ? ` (${e.parts.join(', ')})` : ''}`
      }),
    ...(t.repair_description ? [t.repair_description] : []),
    [t.repaired_by && `Repaired by ${t.repaired_by}`, t.repair_date && `on ${formatDate(t.repair_date)}`].filter(Boolean).join(' '),
  ].filter(Boolean)

  return {
    values, typeCode: a.assembly_type, initialReadings: t.initial_readings ?? {}, finalReadings: t.final_readings ?? {},
    hasFinal, repairLines, signatures: i.signatures, logo: i.logo ?? null,
    certificationStatement: i.certificationStatement, footerText: org.report_footer_text, version: i.version,
    amendedNote: i.amendedNote ?? null, generatedAt: formatDateTime((i.now ?? new Date()).toISOString()),
  }
}
