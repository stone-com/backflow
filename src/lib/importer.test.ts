import { describe, expect, it } from 'vitest'
import { autoMap, buildRows, normalizeAssemblyType, parseDate, parseFlags, parseMonth, parseResult, parseSiteClass } from './importer'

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
