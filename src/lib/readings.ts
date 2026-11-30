// Test readings per assembly type (docs/SPEC.md section 7.2 "Readings by assembly type").
// Readings are stored as JSON on the test (initial_readings / final_readings) using these keys.
// Pass/fail thresholds (Settings > Rules) refer to the numeric keys, so keep keys stable.

import type { PassFailThreshold } from './types'

export type ReadingKind = 'psid' | 'yesno' | 'inches' | 'text'

export interface ReadingField {
  key: string
  label: string
  kind: ReadingKind
  /** For a number: the flag that stands in for it ("Leaked", "Did not open"). One of the two is required. */
  orFlag?: { key: string; label: string }
  /** Labels for the yes / no buttons, e.g. "Closed tight" / "Leaked". */
  yesLabel?: string
  noLabel?: string
  required?: boolean
}

export interface ReadingGroup { key: string; title: string; fields: ReadingField[] }

export type Readings = Record<string, number | boolean | string | null | undefined>

const checkValve = (n: '1' | '2', prefix = ''): ReadingGroup => ({
  key: `${prefix}cv${n}`,
  title: `Check valve ${n}`,
  fields: [
    { key: `${prefix}cv${n}_held_psid`, label: 'Held at', kind: 'psid', orFlag: { key: `${prefix}cv${n}_leaked`, label: 'Leaked' } },
    { key: `${prefix}cv${n}_closed_tight`, label: 'Closed tight', kind: 'yesno', yesLabel: 'Closed tight', noLabel: 'Leaked' },
  ],
})

const DCVA = (prefix = ''): ReadingGroup[] => [checkValve('1', prefix), checkValve('2', prefix)]

const RPBA = (prefix = ''): ReadingGroup[] => [
  {
    key: `${prefix}rv`, title: 'Relief valve',
    fields: [{ key: `${prefix}relief_valve_opened_at_psid`, label: 'Opened at', kind: 'psid', orFlag: { key: `${prefix}relief_valve_did_not_open`, label: 'Did not open' } }],
  },
  {
    key: `${prefix}cv2`, title: 'Check valve 2 (backpressure)',
    fields: [{ key: `${prefix}cv2_closed_tight`, label: 'Under backpressure', kind: 'yesno', yesLabel: 'Closed tight', noLabel: 'Leaked', required: true }],
  },
  checkValve('1', prefix),
]

const PVBA: ReadingGroup[] = [
  {
    key: 'air_inlet', title: 'Air inlet',
    fields: [
      { key: 'air_inlet_opened_at_psid', label: 'Opened at', kind: 'psid', orFlag: { key: 'air_inlet_did_not_open', label: 'Did not open' } },
      { key: 'air_inlet_opened_fully', label: 'Opened fully', kind: 'yesno' },
    ],
  },
  {
    key: 'check', title: 'Check valve',
    fields: [{ key: 'check_held_psid', label: 'Held at', kind: 'psid', orFlag: { key: 'check_leaked', label: 'Leaked' } }],
  },
]

const AVB: ReadingGroup[] = [{
  key: 'avb', title: 'Inspection',
  fields: [
    { key: 'properly_installed', label: 'Properly installed', kind: 'yesno', required: true },
    { key: 'operating_properly', label: 'Operating properly', kind: 'yesno', required: true },
    { key: 'inspection_notes', label: 'Notes', kind: 'text' },
  ],
}]

const AIR_GAP: ReadingGroup[] = [{
  key: 'air_gap', title: 'Air gap',
  fields: [
    { key: 'supply_pipe_diameter_in', label: 'Supply pipe diameter', kind: 'inches', required: true },
    { key: 'separation_in', label: 'Air gap separation', kind: 'inches', required: true },
    { key: 'approved', label: 'Approved air gap', kind: 'yesno', required: true },
  ],
}]

const prefixTitles = (groups: ReadingGroup[], label: string) => groups.map((g) => ({ ...g, title: `${label}: ${g.title}` }))

/** The reading groups for an assembly type code (DCVA, RPDA, ...). */
export function readingGroups(typeCode: string): ReadingGroup[] {
  switch (typeCode) {
    case 'DCVA': return DCVA()
    case 'RPBA': return RPBA()
    case 'PVBA': case 'SVBA': return PVBA
    // Detector assemblies: main assembly readings plus the bypass assembly, same structure.
    case 'DCDA': return [...prefixTitles(DCVA('main_'), 'Main'), ...prefixTitles(DCVA('bypass_'), 'Bypass')]
    case 'RPDA': return [...prefixTitles(RPBA('main_'), 'Main'), ...prefixTitles(RPBA('bypass_'), 'Bypass')]
    case 'AVB': return AVB
    case 'AG': return AIR_GAP
    default: return []
  }
}

export interface NumericReading { key: string; label: string; unit: 'psid' }

/** Numeric readings that can carry a pass/fail threshold for an assembly type. */
export function numericReadings(typeCode: string): NumericReading[] {
  return readingGroups(typeCode).flatMap((g) => g.fields.filter((f) => f.kind === 'psid')
    .map((f) => ({ key: f.key, label: `${g.title}: ${f.label.toLowerCase()}`, unit: 'psid' as const })))
}

const isBlank = (v: unknown) => v === null || v === undefined || v === ''

/** Readings still needed before signing, as "Group: field" labels. */
export function missingReadings(typeCode: string, readings: Readings): string[] {
  const out: string[] = []
  for (const g of readingGroups(typeCode)) {
    for (const f of g.fields) {
      if (f.orFlag) {
        if (isBlank(readings[f.key]) && readings[f.orFlag.key] !== true) out.push(`${g.title}: ${f.label.toLowerCase()} or ${f.orFlag.label.toLowerCase()}`)
      } else if (f.required && isBlank(readings[f.key])) {
        out.push(`${g.title}: ${f.label.toLowerCase()}`)
      }
    }
  }
  return out
}

/** Yes/no readings left unanswered (shown as a reminder, not required). */
export function unansweredReadings(typeCode: string, readings: Readings): string[] {
  return readingGroups(typeCode).flatMap((g) => g.fields
    .filter((f) => f.kind === 'yesno' && !f.required && isBlank(readings[f.key]))
    .map((f) => `${g.title}: ${f.label.toLowerCase()}`))
}

function passes(value: number, t: Pick<PassFailThreshold, 'operator' | 'value'>): boolean {
  switch (t.operator) {
    case '>=': return value >= t.value
    case '>': return value > t.value
    case '<=': return value <= t.value
    case '<': return value < t.value
  }
}

export interface Suggestion { result: 'pass' | 'fail'; reasons: string[] }

/**
 * Suggested pass/fail from owner-confirmed thresholds (spec 8.3). Null when no threshold applies:
 * then the tester's choice is the only result. A suggestion never overrides the tester.
 */
export function suggestResult(
  typeCode: string, readings: Readings, thresholds: Pick<PassFailThreshold, 'assembly_type' | 'reading_key' | 'operator' | 'value' | 'unit'>[],
): Suggestion | null {
  const fields = readingGroups(typeCode).flatMap((g) => g.fields.map((f) => ({ ...f, group: g.title })))
  const reasons: string[] = []
  let evaluated = 0
  for (const t of thresholds.filter((x) => x.assembly_type === typeCode)) {
    const f = fields.find((x) => x.key === t.reading_key)
    if (!f) continue
    if (f.orFlag && readings[f.orFlag.key] === true) {
      evaluated++
      reasons.push(`${f.group}: ${f.orFlag.label.toLowerCase()}`)
      continue
    }
    const raw = readings[t.reading_key]
    if (isBlank(raw)) continue
    const value = Number(raw)
    if (Number.isNaN(value)) continue
    evaluated++
    if (!passes(value, t)) reasons.push(`${f.group}: ${value} ${t.unit}, needs ${t.operator} ${t.value}`)
  }
  if (evaluated === 0) return null
  return { result: reasons.length ? 'fail' : 'pass', reasons }
}

// ---- Repairs (spec 7.2 "repairs") ----

export interface RepairComponent { key: string; label: string }

const SHUTOFFS: RepairComponent[] = [{ key: 'shutoff_valves', label: 'Shutoff valves' }]

export function repairComponents(typeCode: string): RepairComponent[] {
  const cv: RepairComponent[] = [{ key: 'cv1', label: 'Check valve 1' }, { key: 'cv2', label: 'Check valve 2' }]
  const rv: RepairComponent = { key: 'relief_valve', label: 'Relief valve' }
  switch (typeCode) {
    case 'DCVA': return [...cv, ...SHUTOFFS]
    case 'RPBA': return [...cv, rv, ...SHUTOFFS]
    case 'PVBA': case 'SVBA': return [{ key: 'air_inlet', label: 'Air inlet' }, { key: 'pvb_check', label: 'Check valve' }, ...SHUTOFFS]
    case 'DCDA': return [...cv, { key: 'bypass', label: 'Bypass assembly' }, ...SHUTOFFS]
    case 'RPDA': return [...cv, rv, { key: 'bypass', label: 'Bypass assembly' }, ...SHUTOFFS]
    case 'AVB': return [{ key: 'avb', label: 'Vacuum breaker' }]
    default: return []
  }
}

export const REPAIR_PARTS = [
  'Disc', 'Spring', 'Guide', 'Seat', 'O-rings', 'Module', 'Rubber kit', 'Diaphragm', 'Float',
  'Air inlet disc', 'Air inlet spring', 'Check disc', 'Check spring',
]

export interface RepairEntry { cleaned?: boolean; replaced?: boolean; parts?: string[] }
export interface Repairs { components?: Record<string, RepairEntry>; parts?: { name: string; qty: number }[] }
