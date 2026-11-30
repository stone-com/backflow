export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function monthName(m: number | null | undefined): string {
  return m && m >= 1 && m <= 12 ? MONTH_NAMES[m - 1] : '—'
}

export function addressLine(a: { street?: string | null; city?: string | null; state?: string | null; zip?: string | null }): string {
  const cityLine = [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return [a.street, cityLine].filter(Boolean).join(', ')
}

export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  residential_owner: 'Homeowner', business: 'Business', hoa: 'HOA', property_manager: 'Property manager', other: 'Other',
}

/** Empty strings become null so the database stores "no value" consistently. */
export function blankToNull<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v
  return out as T
}
