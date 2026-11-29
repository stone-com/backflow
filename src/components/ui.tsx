import type { ReactNode } from 'react'
import type { ComplianceResult } from '../lib/compliance'
import { formatDate } from '../lib/dates'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  )
}

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-sm text-red-700">{error}</span>}
    </label>
  )
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error
    ? String((error as { message: unknown }).message) : String(error)
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</div>
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <p className="p-4 text-slate-500" aria-live="polite">{label}</p>
}

export function SavedNote({ show }: { show: boolean }) {
  return show ? <span className="text-sm font-medium text-green-700" aria-live="polite">Saved</span> : null
}

const statusStyles: Record<ComplianceResult['status'], string> = {
  ok: 'bg-green-100 text-green-800',
  expiring: 'bg-amber-100 text-amber-900',
  expired: 'bg-red-100 text-red-800',
  missing: 'bg-slate-200 text-slate-700',
}

export function ComplianceBadge({ result, kind }: { result: ComplianceResult; kind: 'cert' | 'kit' }) {
  const text =
    result.status === 'missing' ? (kind === 'cert' ? 'No expiry on file' : 'No verification date')
    : result.status === 'expired' ? `Expired ${formatDate(result.validThrough)}`
    : result.status === 'expiring' ? `Expires in ${result.daysLeft} day${result.daysLeft === 1 ? '' : 's'}`
    : `Valid through ${formatDate(result.validThrough)}`
  return <span className={`badge ${statusStyles[result.status]}`}>{text}</span>
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)} />
      <span className="text-base">{label}</span>
    </label>
  )
}
