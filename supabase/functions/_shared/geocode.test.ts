import { describe, expect, it } from 'vitest'
import { censusProvider, oneLineAddress, parseCensus, parseGoogle, providerFromEnv } from './geocode'

describe('geocode adapter', () => {
  it('builds a one-line address', () => {
    expect(oneLineAddress({ street: '420 College St SE', city: 'Lacey', state: 'WA', zip: '98503' })).toBe('420 College St SE, Lacey, WA 98503')
    expect(oneLineAddress({ street: '9 Way', city: null, state: 'WA', zip: null })).toBe('9 Way, WA')
  })
  it('parses Census responses', () => {
    const body = { result: { addressMatches: [{ matchedAddress: '420 COLLEGE ST SE, LACEY, WA, 98503', coordinates: { x: -122.8231, y: 47.0365 } }] } }
    expect(parseCensus(body)).toEqual({ lat: 47.0365, lng: -122.8231, matchedAddress: '420 COLLEGE ST SE, LACEY, WA, 98503' })
    expect(parseCensus({ result: { addressMatches: [] } })).toBeNull()
  })
  it('parses Google responses', () => {
    expect(parseGoogle({ status: 'OK', results: [{ formatted_address: 'x', geometry: { location: { lat: 47, lng: -122 } } }] }))
      .toEqual({ lat: 47, lng: -122, matchedAddress: 'x' })
    expect(parseGoogle({ status: 'ZERO_RESULTS', results: [] })).toBeNull()
  })
  it('picks the provider from env and calls the right URL', async () => {
    let called = ''
    const fake = async (url: string) => { called = url; return { ok: true, status: 200, json: async () => ({ result: { addressMatches: [] } }) } }
    expect(providerFromEnv(() => undefined, fake).name).toBe('census')
    expect(() => providerFromEnv((k) => (k === 'GEOCODER' ? 'google' : undefined), fake)).toThrow(/GOOGLE_MAPS_API_KEY/)
    await censusProvider(fake).geocode('1 Main St, Lacey, WA')
    expect(called).toContain('geocoding.geo.census.gov')
    expect(called).toContain(encodeURIComponent('1 Main St, Lacey, WA'))
  })
})
