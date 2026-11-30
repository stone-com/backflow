import { describe, expect, it } from 'vitest'
import { autoMap, buildRows, normalizeAssemblyType, parseDate, parseFlags, parseMonth, parseResult, parseSiteClass, splitOneLineAddress } from './importer'

describe('parseDate', () => {
  it('reads Dates, Excel serials and common text formats', () => {
    expect(parseDate(new Date(Date.UTC(2025, 1, 14)))).toBe('2025-02-14')
    expect(parseDate(45702)).toBe('2025-02-14')
    expect(parseDate('2/14/2025')).toBe('2025-02-14')
    expect(parseDate('02-14-25')).toBe('2025-02-14')
    expect(parseDate('2025-02-14')).toBe('2025-02-14')
    expect(parseDate('Feb 14, 2025')).toBe('2025-02-14')
  })
  it('rejects nonsense', () => {
    expect(parseDate('2/30/2025')).toBeNull()
    expect(parseDate('soon')).toBeNull()
    expect(parseDate('')).toBeNull()
  })
})

describe('months and flags', () => {
  it('parses month names and numbers', () => {
    expect(parseMonth('Feb')).toBe(2)
    expect(parseMonth('february')).toBe(2)
    expect(parseMonth('Sept')).toBe(9)
    expect(parseMonth('12')).toBe(12)
    expect(parseMonth('13')).toBeNull()
    expect(parseMonth('Auto')).toBeNull()
  })
  it('maps the owner flags C, X, month, Auto', () => {
    expect(parseFlags('C')).toMatchObject({ completed: true, auto: false, serviceMonth: null })
    expect(parseFlags('X')).toMatchObject({ confirmed: true })
    expect(parseFlags('Feb')).toMatchObject({ serviceMonth: 2 })
    expect(parseFlags('Auto')).toMatchObject({ auto: true })
    expect(parseFlags('Jun Auto')).toMatchObject({ auto: true, serviceMonth: 6 })
  })
})

describe('value normalizers', () => {
  it('normalizes assembly type aliases', () => {
    expect(normalizeAssemblyType('RP')).toBe('RPBA')
    expect(normalizeAssemblyType('rpz')).toBe('RPBA')
    expect(normalizeAssemblyType('Double Check')).toBe('DCVA')
    expect(normalizeAssemblyType('DC')).toBe('DCVA')
    expect(normalizeAssemblyType('PVB')).toBe('PVBA')
    expect(normalizeAssemblyType('Air Gap')).toBe('AG')
    expect(normalizeAssemblyType('widget')).toBe('WIDGET')
  })
  it('parses results and site class', () => {
    expect(parseResult('P')).toBe('pass')
    expect(parseResult('Failed')).toBe('fail')
    expect(parseResult('?')).toBe('')
    expect(parseSiteClass('Comm')).toBe('commercial')
    expect(parseSiteClass('Res')).toBe('residential')
  })
})

describe('autoMap and buildRows', () => {
  const headers = ['Name', 'Phone #', 'Address', 'City', 'Type', 'Serial No', 'Make', 'Status', 'Last Test', 'Job #', 'Something Else']
  it('maps known headers and leaves unknown ones', () => {
    const m = autoMap(headers)
    expect(m).toMatchObject({ Name: 'customer_name', 'Phone #': 'phone', Address: 'site_street', City: 'site_city',
      Type: 'assembly_type', 'Serial No': 'serial_number', Make: 'manufacturer', Status: 'legacy_status_flag',
      'Last Test': 'last_test_date', 'Job #': 'legacy_job_number' })
    expect(m['Something Else']).toBeUndefined()
  })
  it('builds rows, applies flags and keeps the raw row', () => {
    const m = autoMap(headers)
    const rows = buildRows(headers, [
      ['Jane Smith', '360-555-0101', '123 Main St', 'Lacey', 'RP', 'ABC123', 'Watts', 'Feb Auto', 45702, 1044, 'keep me'],
      [null, '', '', '', '', '', '', '', '', '', ''],
    ], m)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ customer_name: 'Jane Smith', assembly_type: 'RPBA', service_month: '2', auto_renew: 'true',
      last_test_date: '2025-02-14', legacy_job_number: '1044', legacy_status_flag: 'Feb Auto' })
    expect(rows[0]._raw).toMatchObject({ 'Something Else': 'keep me' })
  })
})

describe('route sheets', () => {
  it('splits one-cell addresses', () => {
    expect(splitOneLineAddress('1074 Bell Hill Pl Dupont, WA 98327')).toEqual({ street: '1074 Bell Hill Pl', city: 'DuPont', state: 'WA', zip: '98327' })
    expect(splitOneLineAddress('8805 28TH WAY SE, LACEY WA, 98513')).toEqual({ street: '8805 28TH WAY SE', city: 'Lacey', state: 'WA', zip: '98513' })
    expect(splitOneLineAddress('7629 Countrywood Dr SE Olympia WA 98501')?.street).toBe('7629 Countrywood Dr SE')
    expect(splitOneLineAddress('1460 Heron Ct DuPont, Washington 98327')?.city).toBe('DuPont')
    expect(splitOneLineAddress('711 axis st SE Lacey, WA')).toEqual({ street: '711 axis st SE', city: 'Lacey', state: 'WA', zip: '' })
    expect(splitOneLineAddress('2302 Mill St NE City: Olympia Zip: 98506')).toEqual({ street: '2302 Mill St NE', city: 'Olympia', state: 'WA', zip: '98506' })
    expect(splitOneLineAddress('12 Main St, Centralia, WA 98531')).toEqual({ street: '12 Main St', city: 'Centralia', state: 'WA', zip: '98531' })
    expect(splitOneLineAddress('1786 Mcleod Circle')).toBeNull()
  })
  it('reads a route sheet row', () => {
    const headers = ['', 'Name', 'E-MAIL', 'Phone #', 'Address', 'Cit', 'Comment']
    const mapping: Record<string, string> = { ...autoMap(headers), '': 'legacy_status_flag' }
    expect(mapping['Comment']).toBe('location')
    const [r, u] = buildRows(headers, [
      ['c feb', 'Sandra B', 's@example.com', '919-555-0100', '1074 Bell Hill Pl Dupont, WA 98327', 'dd', 'Bell Hill, left side home behind gate'],
      ['x', 'Pat Q', '', '', '7624 Countrywood Dr SE Olympia WA 98501', 'p', 'Next to meter'],
    ], mapping)
    expect(r).toMatchObject({ customer_name: 'Sandra B', site_street: '1074 Bell Hill Pl', site_city: 'DuPont', site_zip: '98327',
      purveyor_name: 'DuPont', location: 'Bell Hill, left side home behind gate', service_month: '2' })
    expect(u.purveyor_name).toBeUndefined()
    expect(u._raw).toMatchObject({ Cit: 'p' })
  })
  it('treats a letter code in a City column as the water system', () => {
    const [r] = buildRows(['Address', 'City'], [['1112 Aldrich Pl Dupont, WA 98327', 'd']], { Address: 'site_street', City: 'site_city' })
    expect(r).toMatchObject({ site_street: '1112 Aldrich Pl', site_city: 'DuPont', purveyor_name: 'DuPont' })
  })
})
