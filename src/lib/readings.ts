// Numeric readings that can carry a pass/fail threshold, per reading form (assembly_types.reading_schema).
// Field structure follows docs/SPEC.md section 7.2 "Readings by assembly type".
// The full test-entry form (including leaked / closed-tight / did-not-open flags) is built in M-C.

export interface NumericReading { key: string; label: string; unit: 'psid' | 'psi' }

const DCVA: NumericReading[] = [
  { key: 'cv1_held_psid', label: 'Check valve 1 held at', unit: 'psid' },
  { key: 'cv2_held_psid', label: 'Check valve 2 held at', unit: 'psid' },
]
const RPBA: NumericReading[] = [
  { key: 'relief_valve_opened_at_psid', label: 'Relief valve opened at', unit: 'psid' },
  { key: 'cv1_held_psid', label: 'Check valve 1 held at', unit: 'psid' },
]
const PVBA: NumericReading[] = [
  { key: 'air_inlet_opened_at_psid', label: 'Air inlet opened at', unit: 'psid' },
  { key: 'check_held_psid', label: 'Check valve held at', unit: 'psid' },
]

export const NUMERIC_READINGS: Record<string, NumericReading[]> = {
  dcva: DCVA,
  rpba: RPBA,
  pvba: PVBA,
  // Detector assemblies: main assembly readings (DCVA or RPBA style) + bypass
  detector: [
    ...[...DCVA, ...RPBA.filter((r) => r.key !== 'cv1_held_psid')].map((r) => ({ ...r, key: `main_${r.key}`, label: `Main: ${r.label}` })),
    ...[...DCVA, ...RPBA.filter((r) => r.key !== 'cv1_held_psid')].map((r) => ({ ...r, key: `bypass_${r.key}`, label: `Bypass: ${r.label}` })),
  ],
  avb: [],
  air_gap: [],
}
