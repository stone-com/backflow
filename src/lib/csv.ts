// CSV export (spec M13): every main table as a file the owner can open in Excel.

const cell = (v: unknown): string => {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Rows to CSV. Columns are the union of keys, in first-seen order. Objects and arrays become JSON. */
export function toCsv(rows: Record<string, unknown>[]): string {
  const cols: string[] = []
  const seen = new Set<string>()
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); cols.push(k) }
  // Leading BOM so Excel reads UTF-8 (names with accents, the en dash in "Lacey Backflow – ...").
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n'
}
