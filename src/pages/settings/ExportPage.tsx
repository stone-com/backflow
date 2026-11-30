// Owner: download every main table as CSV (spec M13). Includes soft-deleted rows (deleted_at is filled in).
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toCsv } from '../../lib/csv'
import { todayIn } from '../../lib/dates'
import { ErrorNote, PageHeader } from '../../components/ui'

const TABLES: [string, string][] = [
  ['customers', 'Customers'], ['sites', 'Sites (service addresses)'], ['assemblies', 'Assemblies'], ['jobs', 'Jobs'],
  ['job_assemblies', 'Assemblies on jobs'], ['tests', 'Tests'], ['reports', 'Reports (PDF versions)'], ['submissions', 'Submissions'],
  ['legacy_test_records', 'Imported test history'], ['profiles', 'Team'], ['test_kits', 'Test kits'], ['purveyors', 'Purveyors'],
  ['purveyor_settings', 'Purveyor settings'], ['audit_log', 'Audit log'],
]

async function fetchAll(table: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + 999)
    if (error) throw error
    out.push(...(data as Record<string, unknown>[]))
    if (data.length < 1000) return out
  }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ExportPage() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const run = async (tables: string[]) => {
    setError(null)
    try {
      for (const t of tables) {
        setBusy(t)
        const rows = await fetchAll(t)
        setCounts((c) => ({ ...c, [t]: rows.length }))
        download(`lbf-${t}-${todayIn()}.csv`, toCsv(rows))
      }
    } catch (e) { setError(e) } finally { setBusy(null) }
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Export" subtitle="Download your data as CSV files that open in Excel. Deleted records are included, with a deleted_at date." />
      <button className="btn-primary" disabled={busy !== null} onClick={() => run(TABLES.map(([t]) => t))}>{busy ? 'Exporting…' : 'Download everything'}</button>
      {error != null && <ErrorNote error={error} />}
      <ul className="card divide-y divide-slate-100 p-0">
        {TABLES.map(([t, label]) => (
          <li key={t} className="flex items-center justify-between gap-2 p-3">
            <span>{label}{counts[t] !== undefined && <span className="text-sm text-slate-600"> · {counts[t]} rows</span>}</span>
            <button className="btn-secondary" disabled={busy !== null} onClick={() => run([t])}>{busy === t ? 'Exporting…' : 'Download CSV'}</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
