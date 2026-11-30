import type { Readings } from '../readings'

export type Value = string | boolean | null | undefined

/** Everything a report shows, flattened to keys the layouts refer to (e.g. "assembly.serial"). */
export interface ReportData {
  values: Record<string, Value>
  typeCode: string
  initialReadings: Readings
  finalReadings: Readings
  /** Repaired on this visit and tested again. */
  hasFinal: boolean
  repairLines: string[]
  signatures: { initial?: string | null; final?: string | null }
  logo?: { bytes: Uint8Array; type: 'png' | 'jpg' } | null
  certificationStatement: string
  footerText?: string | null
  version: number
  amendedNote?: string | null
  generatedAt: string
}

export interface FieldSpec {
  label: string
  key: string
  /** text (default), yesno (Yes/No boxes), check (one box), choice (one box per option), result (Pass/Fail) */
  kind?: 'text' | 'yesno' | 'check' | 'choice' | 'result'
  options?: [string, string][]
  span?: number
  /** Only show for these assembly type codes (e.g. ['AG']). */
  types?: string[]
}

export type Section =
  | { type: 'fields'; title?: string; columns: number; fields: FieldSpec[] }
  | { type: 'readings'; title: string; which: 'initial' | 'final'; resultKey: string }
  | { type: 'repairs'; title: string }
  | { type: 'tester'; title: string; which: 'initial' | 'final' }
  | { type: 'remarks'; title: string; key: string }
  | { type: 'certification'; title?: string }

export interface Layout { title: string; subtitle?: string; sections: Section[] }
