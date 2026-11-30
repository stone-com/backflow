import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import readXlsxFile from 'read-excel-file/browser'
import Papa from 'papaparse'
import { supabase } from '../../lib/supabase'
import { autoMap, buildRows, cellText, IMPORT_FIELDS, type Cell } from '../../lib/importer'
import { formatDateTime } from '../../lib/dates'
import type { ImportBatch, ImportResult } from '../../lib/types'
import { ErrorNote, Field, Loading, PageHeader } from '../../components/ui'

interface Sheet { name: string; rows: Cell[][] }

async function readFile(file: File): Promise<Sheet[]> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = await file.text()
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' })
    return [{ name: file.name, rows: parsed.data }]
  }
  if (lower.endsWith('.xls')) {
    throw new Error('Old .xls files can\'t be read. Open it in Excel and "Save As" .xlsx (or .csv), then upload that.')
  }
  const sheets = await readXlsxFile(file)
  return sheets.map((s) => ({ name: s.sheet, rows: s.data as Cell[][] }))
}

const SUMMARY_LABELS: [string, string][] = [
  ['customers_created', 'New customers'], ['customers_matched', 'Existing customers matched'],
  ['sites_created', 'New sites'], ['sites_matched', 'Existing sites matched'],
  ['assemblies_created', 'New assemblies'], ['assemblies_updated', 'Assemblies filled in'], ['assemblies_matched', 'Duplicate assemblies'],
  ['history_created', 'Past test records'], ['rows_error', 'Rows with errors'],
]

export function ImportPage() {
  const qc = useQueryClient()
  const [fileName, setFileName] = useState<string | null>(null)
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [sheetIndex, setSheetIndex] = useState(0)
  const [headerRow, setHeaderRow] = useState(1)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [onDuplicate, setOnDuplicate] = useState<'skip' | 'fill_blanks'>('skip')
  const [preview, setPreview] = useState<ImportResult | null>(null)
  const [done, setDone] = useState<ImportResult | null>(null)
  const [readError, setReadError] = useState<unknown>(null)

  const sheet = sheets[sheetIndex]
  const headers = useMemo(() => {
    const row = sheet?.rows[headerRow - 1] ?? []
    return row.map((c, i) => cellText(c) || `Column ${i + 1}`)
  }, [sheet, headerRow])
  const dataRows = useMemo(() => sheet?.rows.slice(headerRow) ?? [], [sheet, headerRow])
  const built = useMemo(() => buildRows(headers, dataRows, mapping), [headers, dataRows, mapping])
  const mappedFields = new Set(Object.values(mapping))
  const missingRequired = IMPORT_FIELDS.filter((f) => f.required && !mappedFields.has(f.key))

  async function onFile(file: File) {
    setReadError(null); setPreview(null); setDone(null)
    try {
      const s = await readFile(file)
      if (!s.length || !s[0].rows.length) throw new Error('That file looks empty.')
      setFileName(file.name); setSheets(s); setSheetIndex(0); setHeaderRow(1)
      setMapping(autoMap((s[0].rows[0] ?? []).map((c, i) => cellText(c) || `Column ${i + 1}`)))
    } catch (e) { setReadError(e) }
  }

  function chooseHeader(sheetI: number, row: number) {
    setSheetIndex(sheetI); setHeaderRow(row); setPreview(null)
    const h = (sheets[sheetI]?.rows[row - 1] ?? []).map((c, i) => cellText(c) || `Column ${i + 1}`)
    setMapping(autoMap(h))
  }

  const run = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const { data, error } = await supabase.rpc('import_records', {
        p_rows: built, p_file_name: fileName, p_mapping: mapping, p_options: { on_duplicate: onDuplicate }, p_dry_run: dryRun,
      })
      if (error) throw error
      return data as ImportResult
    },
    onSuccess: (r) => {
      if (r.dry_run) setPreview(r)
      else {
        setDone(r); setPreview(null); setSheets([]); setFileName(null)
        qc.invalidateQueries({ queryKey: ['imports'] }); qc.invalidateQueries({ queryKey: ['customers'] })
        void supabase.functions.invoke('geocode-sites', { body: { pending: true, limit: 100 } })
      }
    },
  })

  return (
    <div className="space-y-6">
      <PageHeader title="Import records" subtitle="Bring in customers, sites, assemblies and past tests from Excel or CSV." />

      {done && (
        <div className="card space-y-2 border-green-300 bg-green-50">
          <h2 className="text-lg font-semibold text-green-900">Import finished</h2>
          <Summary result={done} />
          <p className="text-sm">Addresses are being located on the map in the background. <Link to="/customers" className="text-brand-700 underline">View customers</Link></p>
        </div>
      )}

      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">1. Choose a file</h2>
        <p className="text-sm text-slate-600">One row per assembly works best: customer, service address and assembly details on the same row. Customers and sites that repeat are matched automatically.</p>
        <input className="input" type="file" accept=".xlsx,.csv,.xls" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f) }} />
        <p className="text-sm"><a className="text-brand-700 underline" href="/import-template.csv" download>Download a template</a></p>
        <ErrorNote error={readError} />
      </section>

      {sheet && (
        <>
          <section className="card space-y-3">
            <h2 className="text-lg font-semibold">2. Where are the headings?</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {sheets.length > 1 && (
                <Field label="Sheet">
                  <select className="input" value={sheetIndex} onChange={(e) => chooseHeader(Number(e.target.value), 1)}>
                    {sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Heading row" hint={`${dataRows.length.toLocaleString()} rows below it`}>
                <input className="input" type="number" min={1} max={Math.min(20, sheet.rows.length)} value={headerRow}
                  onChange={(e) => chooseHeader(sheetIndex, Math.max(1, Number(e.target.value) || 1))} />
              </Field>
            </div>
          </section>

          <section className="card space-y-3">
            <h2 className="text-lg font-semibold">3. Match the columns</h2>
            <p className="text-sm text-slate-600">Columns left as "Don't import" are still kept with each imported assembly, so nothing is lost.</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead><tr className="border-b text-slate-500"><th className="py-2">Your column</th><th>Example</th><th>Goes into</th></tr></thead>
                <tbody>
                  {headers.map((h, i) => (
                    <tr key={`${h}-${i}`} className="border-b border-slate-100">
                      <td className="py-2 pr-2 font-medium">{h}</td>
                      <td className="max-w-48 truncate pr-2 text-slate-600">{dataRows.slice(0, 3).map((r) => cellText(r[i])).filter(Boolean).join(', ')}</td>
                      <td>
                        <select className="input" aria-label={`Field for ${h}`} value={mapping[h] ?? ''}
                          onChange={(e) => { setPreview(null); setMapping((m) => { const n = { ...m }; if (e.target.value) n[h] = e.target.value; else delete n[h]; return n }) }}>
                          <option value="">Don't import</option>
                          {(['Customer', 'Site', 'Assembly', 'History'] as const).map((g) => (
                            <optgroup key={g} label={g}>
                              {IMPORT_FIELDS.filter((f) => f.group === g).map((f) => (
                                <option key={f.key} value={f.key} disabled={mappedFields.has(f.key) && mapping[h] !== f.key}>{f.label}{f.required ? ' *' : ''}</option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {missingRequired.length > 0 && (
              <p className="text-sm text-red-700">Still needed: {missingRequired.map((f) => f.label).join(', ')}.</p>
            )}
          </section>

          <section className="card space-y-3">
            <h2 className="text-lg font-semibold">4. Check, then import</h2>
            <Field label="If an assembly already exists">
              <select className="input sm:max-w-md" value={onDuplicate} onChange={(e) => { setOnDuplicate(e.target.value as 'skip' | 'fill_blanks'); setPreview(null) }}>
                <option value="skip">Skip that row</option>
                <option value="fill_blanks">Fill in only the blank details (never overwrite)</option>
              </select>
            </Field>
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary" disabled={missingRequired.length > 0 || run.isPending} onClick={() => run.mutate(true)}>
                {run.isPending && !preview ? 'Checking…' : 'Preview import'}
              </button>
              <button className="btn-primary" disabled={!preview || run.isPending} onClick={() => run.mutate(false)}>
                {run.isPending && preview ? 'Importing…' : `Import ${built.length.toLocaleString()} rows`}
              </button>
            </div>
            <p className="text-sm text-slate-500">Preview changes nothing. An import can be undone afterwards.</p>
            <ErrorNote error={run.error} />
            {preview && <PreviewResult result={preview} />}
          </section>
        </>
      )}

      <PastImports />
    </div>
  )
}

function Summary({ result }: { result: ImportResult }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
      {SUMMARY_LABELS.map(([k, label]) => (
        <div key={k} className="flex justify-between gap-2 border-b border-slate-100 py-1">
          <dt className="text-slate-600">{label}</dt><dd className={`font-semibold ${k === 'rows_error' && result.summary[k] ? 'text-red-700' : ''}`}>{result.summary[k] ?? 0}</dd>
        </div>
      ))}
    </dl>
  )
}

function PreviewResult({ result }: { result: ImportResult }) {
  const problems = result.rows.filter((r) => r.status === 'error' || r.messages.length > 0)
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <Summary result={result} />
      {problems.length > 0 && (
        <details open={problems.some((p) => p.status === 'error')}>
          <summary className="cursor-pointer font-medium min-h-11 flex items-center">{problems.length} row{problems.length === 1 ? '' : 's'} to look at</summary>
          <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
            {problems.map((p) => (
              <li key={p.row} className={p.status === 'error' ? 'text-red-800' : 'text-amber-900'}>
                Row {p.row}{p.status === 'error' ? ' (will not import)' : p.status === 'skipped' ? ' (skipped)' : ''}: {p.messages.join(' ')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function PastImports() {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['imports'],
    queryFn: async () => {
      const { data, error } = await supabase.from('import_batches').select('id, file_name, status, row_count, summary, created_at, rolled_back_at')
        .order('created_at', { ascending: false }).limit(20)
      if (error) throw error
      return data as ImportBatch[]
    },
  })
  const undo = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('rollback_import', { p_batch: id })
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['imports'] }); qc.invalidateQueries({ queryKey: ['customers'] }) },
  })
  if (q.isLoading) return <Loading />
  if (!q.data?.length) return null
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Past imports</h2>
      <ErrorNote error={q.error ?? undo.error} />
      <ul className="divide-y divide-slate-100">
        {q.data.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="block font-medium">{b.file_name ?? 'Import'}</span>
              <span className="block text-sm text-slate-600">
                {formatDateTime(b.created_at)} · {b.row_count} rows · {b.summary.customers_created ?? 0} customers, {b.summary.assemblies_created ?? 0} assemblies
              </span>
            </span>
            {b.status === 'rolled_back'
              ? <span className="badge bg-slate-200 text-slate-700">Undone</span>
              : <button className="btn-secondary" disabled={undo.isPending}
                  onClick={() => { if (window.confirm(`Undo the import of ${b.file_name ?? 'this file'}? Everything it added is removed and anything it filled in is restored.`)) undo.mutate(b.id) }}>Undo</button>}
          </li>
        ))}
      </ul>
    </section>
  )
}
