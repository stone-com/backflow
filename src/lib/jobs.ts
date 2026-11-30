import type { JobStatus } from './types'
import { MONTH_NAMES } from './format'
import { formatDate } from './dates'

export const JOB_STATUSES: { value: JobStatus; label: string }[] = [
  { value: 'due', label: 'Due' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'completed', label: 'Completed' },
  { value: 'needs_retest', label: 'Needs retest' },
  { value: 'cancelled', label: 'Cancelled' },
]

export const JOB_STATUS_STYLE: Record<JobStatus, string> = {
  due: 'bg-amber-100 text-amber-900',
  contacted: 'bg-sky-100 text-sky-900',
  scheduled: 'bg-indigo-100 text-indigo-900',
  confirmed: 'bg-brand-100 text-brand-800',
  completed: 'bg-green-100 text-green-800',
  needs_retest: 'bg-red-100 text-red-800',
  cancelled: 'bg-slate-200 text-slate-700',
}

export const jobStatusLabel = (s: JobStatus) => JOB_STATUSES.find((x) => x.value === s)?.label ?? s

export const JOB_TYPE_LABELS: Record<string, string> = { backflow_test: 'Backflow test', repair: 'Repair', retest: 'Retest' }

export const TEST_REASONS = [
  { value: 'annual', label: 'Annual' },
  { value: 'new_install', label: 'New installation' },
  { value: 'repair', label: 'After repair' },
  { value: 'relocation', label: 'Relocation' },
  { value: 'retest', label: 'Retest' },
]

/** "Mar 2027" for a target month stored as the first day of the month. */
export function monthLabel(firstOfMonth: string | null | undefined): string {
  if (!firstOfMonth) return ''
  const [y, m] = firstOfMonth.split('-').map(Number)
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`
}

/** When the visit is planned: exact date if set, otherwise the target month. */
export function whenLabel(j: { scheduled_date: string | null; target_month: string | null }): string {
  if (j.scheduled_date) return formatDate(j.scheduled_date)
  if (j.target_month) return monthLabel(j.target_month)
  return 'Not scheduled'
}

/** "8:00 AM" from a Postgres time "08:00:00". */
export function formatTime(t: string | null | undefined): string {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}`
}

export function windowLabel(j: { window_start: string | null; window_end: string | null }): string {
  if (j.window_start && j.window_end) return `${formatTime(j.window_start)} to ${formatTime(j.window_end)}`
  if (j.window_start) return `After ${formatTime(j.window_start)}`
  if (j.window_end) return `Before ${formatTime(j.window_end)}`
  return ''
}

interface Place { street: string; city: string | null; state: string | null; zip: string | null; lat: number | null; lng: number | null; geocode_status?: string }

function destination(p: Place): string {
  if (p.lat != null && p.lng != null && (p.geocode_status === 'ok' || p.geocode_status === 'manual')) return `${p.lat},${p.lng}`
  return [p.street, p.city, p.state, p.zip].filter(Boolean).join(', ')
}

/** Directions handoff (spec M11). Google's universal URL opens the app when installed. */
export function googleMapsUrl(p: Place): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination(p))}&travelmode=driving`
}
export function appleMapsUrl(p: Place): string {
  return `https://maps.apple.com/?daddr=${encodeURIComponent(destination(p))}&dirflg=d`
}

/** Apple Maps is only offered on Apple devices (iPads report themselves as Macs). */
export function isAppleDevice(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /iPhone|iPad|iPod|Macintosh/.test(ua)
}
