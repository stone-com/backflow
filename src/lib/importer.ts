// Spreadsheet import helpers (spec M2). Pure functions: parse cells, map columns, build rows for
// the import_records database function. Unit-tested in importer.test.ts.

export type Cell = string | number | boolean | Date | null | undefined

export interface ImportField {
  key: string
  label: string
  group: 'Customer' | 'Site' | 'Assembly' | 'History'
  /** Header names (lower-case, punctuation removed) that map to this field automatically. */
  aliases: string[]
  required?: boolean
}

export const IMPORT_FIELDS: ImportField[] = [
  { key: 'customer_name', label: 'Customer name', group: 'Customer', required: true, aliases: ['customer', 'customer name', 'name', 'owner', 'owner name', 'client', 'account name'] },
  { key: 'customer_type', label: 'Customer type', group: 'Customer', aliases: ['customer type'] },
  { key: 'contact_name', label: 'Contact name', group: 'Customer', aliases: ['contact', 'contact name'] },
  { key: 'phone', label: 'Phone', group: 'Customer', aliases: ['phone', 'phone number', 'telephone', 'tel', 'cell', 'phone 1'] },
  { key: 'phone_alt', label: 'Other phone', group: 'Customer', aliases: ['phone 2', 'alt phone', 'other phone', 'work phone'] },
  { key: 'email', label: 'Email', group: 'Customer', aliases: ['email', 'e mail', 'email address'] },
  { key: 'billing_street', label: 'Billing street', group: 'Customer', aliases: ['billing address', 'mailing address', 'bill to', 'billing street'] },
  { key: 'billing_city', label: 'Billing city', group: 'Customer', aliases: ['billing city', 'mailing city'] },
  { key: 'billing_state', label: 'Billing state', group: 'Customer', aliases: ['billing state', 'mailing state'] },
  { key: 'billing_zip', label: 'Billing ZIP', group: 'Customer', aliases: ['billing zip', 'mailing zip'] },
  { key: 'customer_legacy_id', label: 'Old customer ID', group: 'Customer', aliases: ['customer id', 'customer number', 'cust id', 'cust no'] },
  { key: 'site_street', label: 'Service address', group: 'Site', required: true, aliases: ['address', 'service address', 'street', 'site address', 'location address', 'street address'] },
  { key: 'site_city', label: 'Service city', group: 'Site', aliases: ['city', 'service city'] },
  { key: 'site_state', label: 'Service state', group: 'Site', aliases: ['state', 'st'] },
  { key: 'site_zip', label: 'Service ZIP', group: 'Site', aliases: ['zip', 'zip code', 'zipcode', 'postal code'] },
  { key: 'facility_name', label: 'Facility name', group: 'Site', aliases: ['facility', 'facility name', 'business name', 'site name'] },
  { key: 'site_class', label: 'Commercial / residential', group: 'Site', aliases: ['type of service', 'commercial', 'residential', 'commercial residential', 'residential commercial', 'class', 'site type', 'comm res', 'res comm'] },
  { key: 'purveyor_name', label: 'Purveyor (water system)', group: 'Site', aliases: ['purveyor', 'water purveyor', 'water system', 'utility', 'water district', 'city utility', 'cit', 'city code', 'water system code'] },
  { key: 'purveyor_account_number', label: 'Purveyor account #', group: 'Site', aliases: ['account', 'account number', 'acct', 'file number', 'water account'] },
  { key: 'meter_numbers', label: 'Meter #', group: 'Site', aliases: ['meter', 'meter number', 'meter no'] },
  { key: 'access_notes', label: 'Access notes', group: 'Site', aliases: ['access', 'access notes', 'directions', 'gate', 'site notes'] },
  { key: 'assembly_type', label: 'Assembly type', group: 'Assembly', aliases: ['type', 'assembly type', 'device type', 'device', 'backflow type'] },
  { key: 'manufacturer', label: 'Make', group: 'Assembly', aliases: ['make', 'manufacturer', 'mfr', 'brand'] },
  { key: 'model', label: 'Model', group: 'Assembly', aliases: ['model', 'model number'] },
  { key: 'serial_number', label: 'Serial #', group: 'Assembly', aliases: ['serial', 'serial number', 'serial no', 'sn', 's n'] },
  { key: 'size', label: 'Size', group: 'Assembly', aliases: ['size', 'pipe size'] },
  { key: 'location', label: 'Assembly location', group: 'Assembly', aliases: ['field location', 'assembly location', 'device location', 'location', 'comment'] },
  { key: 'hazard_type', label: 'Hazard type', group: 'Assembly', aliases: ['hazard', 'hazard type', 'protects', 'use'] },
  { key: 'service_month', label: 'Service month', group: 'Assembly', aliases: ['service month', 'test month', 'month', 'due month'] },
  { key: 'legacy_status_flag', label: 'Status flag (C, X, month, Auto)', group: 'Assembly', aliases: ['status', 'flag', 'status flag'] },
  { key: 'assembly_notes', label: 'Assembly notes', group: 'Assembly', aliases: ['notes', 'comments', 'remarks'] },
  { key: 'last_test_date', label: 'Last test date', group: 'History', aliases: ['last test', 'last test date', 'test date', 'date tested', 'last tested'] },
  { key: 'last_test_result', label: 'Last test result', group: 'History', aliases: ['result', 'pass fail', 'last result', 'test result'] },
  { key: 'tester_name', label: 'Tester', group: 'History', aliases: ['tester', 'tested by', 'tester name'] },
  { key: 'legacy_job_number', label: 'Job #', group: 'History', aliases: ['job', 'job number', 'job no', 'job #', 'work order'] },
]

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/#/g, ' number ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\bno\b$/, 'number')
}

/** Suggest a mapping from spreadsheet headers to fields. Each field is used at most once. */
export function autoMap(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {}
  const used = new Set<string>()
  // exact alias matches first, in header order
  for (const h of headers) {
    const n = normalizeHeader(h)
    const f = IMPORT_FIELDS.find((f) => !used.has(f.key) && f.aliases.some((a) => normalizeHeader(a) === n))
    if (f) { mapping[h] = f.key; used.add(f.key) }
  }
  return mapping
}

export function cellText(v: Cell): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return toIsoDate(v) ?? ''
  return String(v).trim()
}

function toIsoDate(d: Date): string | null {
  if (Number.isNaN(d.getTime())) return null
  // Spreadsheet dates are calendar dates; read them in UTC so the day never shifts.
  return d.toISOString().slice(0, 10)
}

/** Parse a date cell: a Date, an Excel serial number, or text like 2/14/2025, 2025-02-14, Feb 14 2025. */
export function parseDate(v: Cell): string | null {
  if (v === null || v === undefined || v === '') return null
  if (v instanceof Date) return toIsoDate(v)
  if (typeof v === 'number') {
    if (v < 1 || v > 80000) return null
    return toIsoDate(new Date(Math.round((v - 25569) * 86400 * 1000))) // Excel 1900 date system
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/)
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] - (+m[3] > 50 ? 100 : 0) : +m[3]
    return valid(y, +m[1], +m[2])
  }
  m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/i)
  if (m) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())
    if (mi >= 0) return valid(+m[3], mi + 1, +m[2])
  }
  return null
}

function valid(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** "Feb", "February", "2", "02" -> 2. */
export function parseMonth(v: Cell): number | null {
  const s = cellText(v).toLowerCase().replace(/\.$/, '')
  if (!s) return null
  if (/^\d{1,2}$/.test(s)) { const n = +s; return n >= 1 && n <= 12 ? n : null }
  const i = MONTHS.indexOf(s.slice(0, 3))
  return i >= 0 && (s.length === 3 || s.startsWith(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][i].slice(0, s.length)))
    ? i + 1 : null
}

/**
 * The owner's printed-list flags (spec 6.5): C = completed, X = confirmed, a month = service month,
 * Auto = auto-renew annual service. Flags can be combined, e.g. "Feb Auto".
 */
export function parseFlags(v: Cell): { serviceMonth: number | null; auto: boolean; completed: boolean; confirmed: boolean } {
  const tokens = cellText(v).split(/[\s,/;]+/).filter(Boolean)
  let serviceMonth: number | null = null
  let auto = false, completed = false, confirmed = false
  for (const t of tokens) {
    const l = t.toLowerCase()
    if (l === 'auto') auto = true
    else if (l === 'c') completed = true
    else if (l === 'x') confirmed = true
    else if (!/^\d+$/.test(l)) serviceMonth = parseMonth(l) ?? serviceMonth
  }
  return { serviceMonth, auto, completed, confirmed }
}

const TYPE_ALIASES: Record<string, string> = {
  dc: 'DCVA', dcva: 'DCVA', dcv: 'DCVA', 'double check': 'DCVA', 'double check valve': 'DCVA', dbl: 'DCVA',
  rp: 'RPBA', rpz: 'RPBA', rpba: 'RPBA', rpa: 'RPBA', 'reduced pressure': 'RPBA',
  pvb: 'PVBA', pvba: 'PVBA', 'pressure vacuum breaker': 'PVBA',
  svb: 'SVBA', svba: 'SVBA', 'spill resistant': 'SVBA', srvb: 'SVBA',
  dcda: 'DCDA', 'double check detector': 'DCDA', dcdc: 'DCDA',
  rpda: 'RPDA', 'reduced pressure detector': 'RPDA',
  avb: 'AVB', 'atmospheric vacuum breaker': 'AVB',
  ag: 'AG', 'air gap': 'AG', airgap: 'AG',
}

/** "RP", "rpz", "Double Check" -> RPBA / DCVA. Unknown values are returned upper-cased for the server to reject. */
export function normalizeAssemblyType(v: Cell): string {
  const s = cellText(v).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return TYPE_ALIASES[s] ?? TYPE_ALIASES[s.replace(/ assembly$/, '')] ?? s.toUpperCase().replace(/\s/g, '')
}

export function parseResult(v: Cell): 'pass' | 'fail' | '' {
  const s = cellText(v).toLowerCase()
  if (['p', 'pass', 'passed', 'ok', 'yes', 'y'].includes(s)) return 'pass'
  if (['f', 'fail', 'failed', 'no', 'n'].includes(s)) return 'fail'
  return ''
}

export function parseSiteClass(v: Cell): 'commercial' | 'residential' | '' {
  const s = cellText(v).toLowerCase()
  if (!s) return ''
  if (/^(c|com|comm|commercial|business|non ?-?res(idential)?|industrial)$/.test(s)) return 'commercial'
  return 'residential'
}

export interface BuiltRow { [field: string]: string | Record<string, string> }

/** Turn spreadsheet rows into import rows using the column mapping (header -> field key). */
// ---- The owner's monthly route sheets (docs/REFERENCE-existing-tools.md) ----

const CITIES: Record<string, string> = {
  lacey: 'Lacey', olympia: 'Olympia', tumwater: 'Tumwater', dupont: 'DuPont', yelm: 'Yelm', tenino: 'Tenino', rainier: 'Rainier',
  steilacoom: 'Steilacoom', 'gig harbor': 'Gig Harbor', shelton: 'Shelton', rochester: 'Rochester', lakewood: 'Lakewood', tacoma: 'Tacoma',
}

/** "1074 Bell Hill Pl Dupont, WA 98327" -> street, city, state, zip. Null when no city can be found. */
export function splitOneLineAddress(v: string): { street: string; city: string; state: string; zip: string } | null {
  const t = v.replace(/\s+/g, ' ').replace(/\bcity:\s*/i, '').replace(/\bzip:\s*/i, '').trim()
  const names = Object.keys(CITIES).sort((x, y) => y.length - x.length).join('|')
  const known = new RegExp(`^(.*?\\S)[,\\s]+(${names})\\.?(?:[,\\s]+(wa|washington))?\\.?[,\\s]*(\\d{5})?(?:-\\d{4})?\\s*$`, 'i')
  let m = t.match(known)
  if (m) return { street: m[1].replace(/[,\s]+$/, ''), city: CITIES[m[2].toLowerCase()], state: 'WA', zip: m[4] ?? '' }
  m = t.match(/^(.*\S),\s*([A-Za-z][A-Za-z .]*?),?\s+(WA|Washington)\.?,?\s*(\d{5})?\s*$/i)
  if (m) return { street: m[1], city: m[2].replace(/\b\w/g, (c) => c.toUpperCase()), state: 'WA', zip: m[4] ?? '' }
  return null
}

// One/two-letter water-system codes on the route sheet. Guessed from the addresses (to confirm with the owner):
// d/dd = DuPont (dd rows are all Bell Hill), l = Lacey, o = Olympia, t = Tumwater, ww = Washington Water. "p" is unknown.
export const WATER_SYSTEM_CODES: Record<string, string> = { d: 'DuPont', dd: 'DuPont', l: 'Lacey', o: 'Olympia', t: 'Tumwater', ww: 'Washington Water' }
const isCode = (v: string | undefined) => v !== undefined && /^[a-z]{1,2}$/i.test(v.trim())

/** Route-sheet quirks: city/state/ZIP inside the address cell, and a letter code where a city or purveyor would be. */
export function fixRouteSheetColumns(out: BuiltRow): void {
  const get = (k: string) => (typeof out[k] === 'string' ? (out[k] as string) : undefined)
  if (isCode(get('site_city')) && !get('purveyor_name')) { out.purveyor_name = get('site_city')!; delete out.site_city }
  const code = get('purveyor_name')
  if (isCode(code)) {
    const name = WATER_SYSTEM_CODES[code!.trim().toLowerCase()]
    if (name) out.purveyor_name = name; else delete out.purveyor_name  // unknown code: kept in the original row only
  }
  const street = get('site_street')
  if (street && !get('site_city') && !get('site_zip')) {
    const a = splitOneLineAddress(street)
    if (a) { out.site_street = a.street; out.site_city = a.city; out.site_state = get('site_state') || a.state; if (a.zip) out.site_zip = a.zip }
  }
}

export function buildRows(headers: string[], data: Cell[][], mapping: Record<string, string>): BuiltRow[] {
  return data
    .filter((r) => r.some((c) => cellText(c) !== ''))
    .map((r) => {
      const raw: Record<string, string> = {}
      const out: BuiltRow = {}
      headers.forEach((h, i) => {
        const v = r[i]
        if (cellText(v) !== '') raw[h || `Column ${i + 1}`] = cellText(v)
        const field = mapping[h]
        if (!field) return
        switch (field) {
          case 'last_test_date': { const d = parseDate(v); out[field] = d ?? cellText(v); break }
          case 'service_month': { const m = parseMonth(v); out[field] = m ? String(m) : cellText(v); break }
          case 'assembly_type': out[field] = normalizeAssemblyType(v); break
          case 'last_test_result': out[field] = parseResult(v) || cellText(v); break
          case 'site_class': out[field] = parseSiteClass(v); break
          case 'legacy_status_flag': {
            out[field] = cellText(v)
            const f = parseFlags(v)
            if (f.auto) out.auto_renew = 'true'
            if (f.serviceMonth && !out.service_month) out.service_month = String(f.serviceMonth)
            break
          }
          default: out[field] = cellText(v)
        }
      })
      fixRouteSheetColumns(out)
      out._raw = raw
      return out
    })
}
