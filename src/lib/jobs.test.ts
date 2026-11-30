import { describe, expect, it } from 'vitest'
import { appleMapsUrl, formatTime, googleMapsUrl, monthLabel, whenLabel, windowLabel } from './jobs'

const place = { street: '4410 Ruddell Rd SE', city: 'Lacey', state: 'WA', zip: '98503', lat: null, lng: null }

describe('jobs helpers', () => {
  it('maps links use the address until the site is located', () => {
    expect(googleMapsUrl(place)).toContain(encodeURIComponent('4410 Ruddell Rd SE, Lacey, WA, 98503'))
    expect(appleMapsUrl({ ...place, lat: 47.01, lng: -122.8, geocode_status: 'ok' })).toContain(encodeURIComponent('47.01,-122.8'))
    expect(googleMapsUrl({ ...place, lat: 47.01, lng: -122.8, geocode_status: 'failed' })).not.toContain('47.01')
  })
  it('formats times and windows', () => {
    expect(formatTime('08:00:00')).toBe('8:00 AM')
    expect(formatTime('13:30')).toBe('1:30 PM')
    expect(formatTime('00:15')).toBe('12:15 AM')
    expect(windowLabel({ window_start: '08:00', window_end: '10:00' })).toBe('8:00 AM to 10:00 AM')
    expect(windowLabel({ window_start: null, window_end: null })).toBe('')
  })
  it('labels when a job is planned', () => {
    expect(monthLabel('2027-02-01')).toBe('Feb 2027')
    expect(whenLabel({ scheduled_date: '2026-12-03', target_month: '2026-12-01' })).toBe('12/3/2026')
    expect(whenLabel({ scheduled_date: null, target_month: '2027-02-01' })).toBe('Feb 2027')
    expect(whenLabel({ scheduled_date: null, target_month: null })).toBe('Not scheduled')
  })
})

describe('isAppleDevice', async () => {
  const { isAppleDevice } = await import('./jobs')
  it('offers Apple Maps on iPhone and Mac only', () => {
    expect(isAppleDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true)
    expect(isAppleDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(true)
    expect(isAppleDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe(false)
    expect(isAppleDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false)
  })
})
