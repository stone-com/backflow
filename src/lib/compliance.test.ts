import { describe, expect, it } from 'vitest'
import { certStatus, defaultCertExpiry, kitCalibrationStatus, signingBlockers } from './compliance'
import { addDays, daysBetween, todayIn } from './dates'

const rules = { calibration_max_age_days: 365, expiry_alert_days: [60, 30] }

describe('dates', () => {
  it('counts whole days across DST and leap years', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2)
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('takes today in Pacific time, not UTC', () => {
    // 2026-12-01 05:00 UTC is still Nov 30 in Lacey
    expect(todayIn('America/Los_Angeles', new Date('2026-12-01T05:00:00Z'))).toBe('2026-11-30')
  })
})

describe('kitCalibrationStatus', () => {
  it('is valid through exactly max-age days after verification', () => {
    expect(kitCalibrationStatus('2026-01-15', '2027-01-15', rules).status).toBe('expiring')
    expect(kitCalibrationStatus('2026-01-15', '2027-01-16', rules).status).toBe('expired')
  })
  it('warns inside the largest alert window', () => {
    expect(kitCalibrationStatus('2026-01-15', '2026-11-16', rules).status).toBe('expiring') // 60 days left
    expect(kitCalibrationStatus('2026-01-15', '2026-11-15', rules).status).toBe('ok') // 61 days left
  })
  it('reports missing dates', () => {
    expect(kitCalibrationStatus(null, '2026-06-01', rules).status).toBe('missing')
  })
  it('uses the rule set value, not a hardcoded year', () => {
    expect(kitCalibrationStatus('2026-01-01', '2026-03-01', { ...rules, calibration_max_age_days: 30 }).status).toBe('expired')
  })
})

describe('certStatus', () => {
  it('is valid through the expiry date inclusive', () => {
    expect(certStatus('2026-12-31', '2026-12-31', rules).status).toBe('expiring')
    expect(certStatus('2026-12-31', '2027-01-01', rules).status).toBe('expired')
    expect(certStatus('2026-12-31', '2026-06-01', rules)).toEqual({ status: 'ok', validThrough: '2026-12-31', daysLeft: 213 })
  })
  it('defaults WA certificates to Dec 31', () => {
    expect(defaultCertExpiry('dec31', '2026-04-10')).toBe('2026-12-31')
    expect(defaultCertExpiry('other', '2026-04-10')).toBeNull()
  })
})

describe('signingBlockers', () => {
  const ok = { testDate: '2026-06-01', certExpiry: '2026-12-31', certNumber: 'BAT-1', kitLastVerification: '2026-01-10', rules }
  it('allows signing when cert and kit are current', () => {
    expect(signingBlockers(ok)).toEqual([])
  })
  it('blocks on expired cert or stale kit', () => {
    expect(signingBlockers({ ...ok, testDate: '2027-01-02' })).toHaveLength(1)
    expect(signingBlockers({ ...ok, kitLastVerification: '2025-05-01' })[0]).toMatch(/more than 365 days/)
    expect(signingBlockers({ ...ok, certNumber: null, certExpiry: null, kitLastVerification: null })).toHaveLength(3)
  })
})
