// Calendar-date helpers. Dates are 'YYYY-MM-DD' strings (Postgres `date`), compared as whole days
// so time zones never shift a date. "Today" is taken in the organization's time zone.

export const APP_TIME_ZONE = 'America/Los_Angeles'

export function todayIn(timeZone = APP_TIME_ZONE, now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

function toDayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) throw new Error(`Invalid date: ${date}`)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return toDayNumber(to) - toDayNumber(from)
}

export function addDays(date: string, days: number): string {
  const n = toDayNumber(date) + days
  return new Date(n * 86_400_000).toISOString().slice(0, 10)
}

export function formatDate(date: string | null | undefined): string {
  if (!date) return '—'
  const [y, m, d] = date.split('-').map(Number)
  return `${m}/${d}/${y}`
}

export function formatDateTime(iso: string, timeZone = APP_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso))
}
