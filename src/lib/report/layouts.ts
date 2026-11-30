// Default report layouts (spec 7.5). A report_templates row can override one by putting a layout
// ({ "title": ..., "sections": [...] }) in its field_mappings. Keys are documented in ./data.ts.
import type { Layout, Section } from './types'

const AG = ['AG'], RP = ['RPBA', 'RPDA'], DETECTOR = ['DCDA', 'RPDA']
const yes = (label: string, key: string, span = 1) => ({ label, key, kind: 'yesno' as const, span })

const testerBlocks: Section[] = [
  { type: 'tester', title: 'Initial test by', which: 'initial' },
  { type: 'tester', title: 'Test after repair by', which: 'final' },
]

export const GENERIC_WA: Layout = {
  title: 'Backflow Prevention Assembly Test Report',
  subtitle: 'Contains the report content required by WAC 246-292-036',
  sections: [
    { type: 'fields', title: 'Facility and owner', columns: 4, fields: [
      { label: 'Facility name', key: 'site.facility', span: 2 }, { label: 'Water purveyor', key: 'purveyor.name' }, { label: 'PWS ID', key: 'purveyor.pws_id' },
      { label: 'Service address', key: 'site.address', span: 2 }, { label: 'Account / file #', key: 'site.account' }, { label: 'Meter #', key: 'site.meter' },
      { label: 'Owner or representative', key: 'customer.name', span: 2 }, { label: 'Phone', key: 'customer.phone' }, { label: 'Email', key: 'customer.email' },
      { label: 'Downstream hazard / premises', key: 'assembly.hazard', span: 2 }, { label: 'Degree of hazard', key: 'assembly.hazard_degree' }, { label: 'Protection', key: 'assembly.protection' },
    ] },
    { type: 'fields', title: 'Assembly', columns: 4, fields: [
      { label: 'Type', key: 'assembly.type_name', span: 2 }, { label: 'Size (in)', key: 'assembly.size' }, { label: 'Serial #', key: 'assembly.serial' },
      { label: 'Manufacturer', key: 'assembly.make' }, { label: 'Model', key: 'assembly.model' }, { label: 'Physical location', key: 'assembly.location', span: 2 },
      { label: 'Installation', key: 'assembly.installation_status', kind: 'choice', options: [['existing', 'Existing'], ['new', 'New'], ['replacement', 'Replacement']], span: 2 },
      { label: 'Previous serial # (replacement)', key: 'assembly.old_serial' }, { label: 'Bypass (detector)', key: 'assembly.bypass' },
      yes('Met WA approval requirements', 'assembly.wa_approved', 2), yes('Properly installed, approved orientation', 'assembly.proper_installation', 2),
      { ...yes('RPBA: air gap under relief valve OK', 'test.rp_air_gap_ok', 2), types: RP }, { label: 'Test date / time', key: 'test.date_time' }, { label: 'Reason', key: 'test.reason' },
    ] },
    { type: 'readings', title: 'Initial test', which: 'initial', resultKey: 'test.initial_result' },
    { type: 'repairs', title: 'Maintenance and repair' },
    { type: 'readings', title: 'Test after repair', which: 'final', resultKey: 'test.final_result' },
    { type: 'fields', title: 'Other', columns: 4, fields: [
      { label: 'Line pressure (psi)', key: 'test.line_pressure' }, { label: '#1 shutoff', key: 'test.shutoff_1' }, { label: '#2 shutoff', key: 'test.shutoff_2' },
      { label: 'Detector meter', key: 'test.detector_meter', types: DETECTOR },
      { label: 'Air gap: supply pipe dia. (in)', key: 'airgap.diameter', types: AG }, { label: 'Air gap separation (in)', key: 'airgap.separation', types: AG }, { ...yes('Approved air gap', 'airgap.approved', 2), types: AG },
    ] },
    { type: 'remarks', title: 'Remarks', key: 'test.comments' },
    ...testerBlocks,
    { type: 'certification' },
  ],
}

export const LACEY: Layout = {
  title: 'Backflow Prevention Assembly Test Report',
  subtitle: 'City of Lacey',
  sections: [
    { type: 'fields', title: 'Water system', columns: 4, fields: [
      { label: 'Water system name', key: 'purveyor.name', span: 2 }, { label: 'PWS ID', key: 'purveyor.pws_id' }, { label: 'File #', key: 'site.account' },
      { label: 'Premises', key: 'site.class', kind: 'choice', options: [['residential', 'Residential'], ['commercial', 'Non-residential']], span: 2 },
      { label: 'Meter #', key: 'site.meter' }, yes('Confined space', 'test.confined_space'),
    ] },
    { type: 'fields', title: 'Location', columns: 4, fields: [
      { label: 'Facility / owner', key: 'site.facility_or_customer', span: 2 }, { label: 'Phone', key: 'customer.phone' }, { label: 'Contact', key: 'site.contact' },
      { label: 'Service address', key: 'site.address', span: 2 }, { label: 'Mailing address', key: 'customer.mailing', span: 2 },
    ] },
    { type: 'fields', title: 'Assembly', columns: 4, fields: [
      { label: 'Type', key: 'assembly.type' }, { label: 'Manufacturer', key: 'assembly.make' }, { label: 'Model', key: 'assembly.model' }, { label: 'Size (in)', key: 'assembly.size' },
      { label: 'Serial #', key: 'assembly.serial' }, { label: 'Location of assembly', key: 'assembly.location', span: 2 }, { label: 'Hazard type', key: 'assembly.hazard' },
      { label: 'Installation', key: 'assembly.installation_status', kind: 'choice', options: [['new', 'New'], ['existing', 'Existing'], ['replacement', 'Replacement']], span: 2 },
      { label: 'Old serial #', key: 'assembly.old_serial' }, { label: 'Bypass (detector)', key: 'assembly.bypass' },
      yes('WA approved', 'assembly.wa_approved'), yes('USC approved', 'assembly.usc_approved'), yes('Proper installation', 'assembly.proper_installation'), yes('Proper orientation', 'assembly.proper_orientation'),
      { ...yes('RP air gap OK', 'test.rp_air_gap_ok'), types: RP }, { label: 'Line pressure (psi)', key: 'test.line_pressure' },
      { label: 'Detector meter (gal / cu ft)', key: 'test.detector_meter', types: DETECTOR }, yes('Service restored', 'test.service_restored'),
    ] },
    { type: 'readings', title: 'Initial test', which: 'initial', resultKey: 'test.initial_result' },
    { type: 'repairs', title: 'Repairs' },
    { type: 'readings', title: 'Final test (after repair)', which: 'final', resultKey: 'test.final_result' },
    { type: 'remarks', title: 'Remarks', key: 'test.comments' },
    ...testerBlocks,
    { type: 'fields', title: 'BAT company', columns: 4, fields: [
      { label: 'Company name', key: 'org.name', span: 2 }, { label: 'Phone', key: 'org.phone' }, { label: 'License #', key: 'org.license' },
      { label: 'Address', key: 'org.address', span: 4 },
    ] },
    { type: 'certification' },
  ],
}

export const WA_WATER: Layout = {
  title: 'Backflow Prevention Assembly Test Report',
  subtitle: 'Washington Water Service',
  sections: [
    { type: 'fields', title: 'Service', columns: 4, fields: [
      { label: 'Service address', key: 'site.address', span: 2 }, { label: 'Hazard ID', key: 'assembly.purveyor_id' }, { label: 'SPID / account', key: 'site.account' },
      { label: 'Customer', key: 'customer.name' }, { label: 'Phone', key: 'customer.phone' }, { label: 'Mailing address', key: 'customer.mailing', span: 2 },
      { label: 'Meter no.', key: 'site.meter' }, { label: 'Test due date', key: 'assembly.next_due' },
      { label: 'Protection', key: 'assembly.protection' }, { label: 'Location', key: 'assembly.location' },
      { label: 'Premises', key: 'site.class', kind: 'choice', options: [['commercial', 'Commercial'], ['industrial', 'Industrial'], ['residential', 'Residential'], ['construction', 'Construction']], span: 4 },
      { label: 'Use', key: 'site.use', kind: 'choice', options: [['domestic', 'Domestic'], ['irrigation', 'Irrigation'], ['fire', 'Fire']], span: 2 },
      { label: 'Status', key: 'assembly.ww_status', kind: 'choice', options: [['existing', 'Existing'], ['new', 'New'], ['removed', 'Removed'], ['replaced', 'Replaced']], span: 2 },
    ] },
    { type: 'fields', title: 'Assembly', columns: 4, fields: [
      { label: 'Type', key: 'assembly.type' }, { label: 'Make', key: 'assembly.make' }, { label: 'Model', key: 'assembly.model' }, { label: 'Size (in)', key: 'assembly.size' },
      { label: 'Serial #', key: 'assembly.serial' }, { label: 'Old serial #', key: 'assembly.old_serial' }, yes('WA approved', 'assembly.wa_approved'), yes('Proper installation', 'assembly.proper_installation'),
      { label: 'Line pressure (psi)', key: 'test.line_pressure' }, { label: 'Meter read', key: 'test.detector_meter', types: DETECTOR },
      yes('RV exercised before test', 'test.rv_exercised'), yes('S.O.V. closed on arrival', 'test.sov_closed'),
      yes('Service restored', 'test.service_restored'), { ...yes('RP air gap OK', 'test.rp_air_gap_ok'), types: RP },
    ] },
    { type: 'readings', title: 'Initial test', which: 'initial', resultKey: 'test.initial_result' },
    { type: 'repairs', title: 'Repairs' },
    { type: 'readings', title: 'Final test', which: 'final', resultKey: 'test.final_result' },
    { type: 'remarks', title: 'Remarks', key: 'test.comments' },
    ...testerBlocks,
    { type: 'certification' },
  ],
}

export const DEFAULT_LAYOUTS: Record<string, Layout> = { generic_wa: GENERIC_WA, lacey: LACEY, wa_water: WA_WATER }

/** The layout for a template: its own field_mappings if it has one, otherwise the built-in default. */
export function layoutFor(code: string, fieldMappings?: unknown): Layout {
  const m = fieldMappings as Partial<Layout> | null | undefined
  if (m && typeof m === 'object' && Array.isArray(m.sections) && typeof m.title === 'string') return m as Layout
  return DEFAULT_LAYOUTS[code] ?? GENERIC_WA
}
