// Geocoding adapter (spec 10.2). Providers sit behind one interface so they can be swapped.
//   census: US Census Bureau geocoder. Free, no API key, US addresses only. Default.
//   google: Google Geocoding API. Needs GOOGLE_MAPS_API_KEY.
// No Deno- or npm-specific imports here so the parsers can be unit-tested with Vitest.

export interface GeocodeResult { lat: number; lng: number; matchedAddress: string | null }

export interface GeocodeProvider {
  name: string
  geocode(address: string): Promise<GeocodeResult | null>
}

export type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export function oneLineAddress(s: { street: string; city?: string | null; state?: string | null; zip?: string | null }): string {
  return [s.street, s.city, [s.state, s.zip].filter(Boolean).join(' ')].filter((x) => x && String(x).trim()).join(', ')
}

// deno-lint-ignore no-explicit-any
export function parseCensus(body: any): GeocodeResult | null {
  const m = body?.result?.addressMatches?.[0]
  if (!m?.coordinates) return null
  const lat = Number(m.coordinates.y), lng = Number(m.coordinates.x)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng, matchedAddress: m.matchedAddress ?? null }
}

// deno-lint-ignore no-explicit-any
export function parseGoogle(body: any): GeocodeResult | null {
  if (body?.status !== 'OK') return null
  const r = body.results?.[0]
  const loc = r?.geometry?.location
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return null
  return { lat: loc.lat, lng: loc.lng, matchedAddress: r.formatted_address ?? null }
}

export function censusProvider(fetchFn: Fetch): GeocodeProvider {
  return {
    name: 'census',
    async geocode(address) {
      const url = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address='
        + encodeURIComponent(address)
      const res = await fetchFn(url)
      if (!res.ok) throw new Error(`Census geocoder returned ${res.status}`)
      return parseCensus(await res.json())
    },
  }
}

export function googleProvider(fetchFn: Fetch, apiKey: string): GeocodeProvider {
  return {
    name: 'google',
    async geocode(address) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?region=us&address=${encodeURIComponent(address)}&key=${encodeURIComponent(apiKey)}`
      const res = await fetchFn(url)
      if (!res.ok) throw new Error(`Google geocoder returned ${res.status}`)
      return parseGoogle(await res.json())
    },
  }
}

export function providerFromEnv(get: (k: string) => string | undefined, fetchFn: Fetch): GeocodeProvider {
  const which = (get('GEOCODER') ?? 'census').toLowerCase()
  if (which === 'google') {
    const key = get('GOOGLE_MAPS_API_KEY')
    if (!key) throw new Error('GEOCODER=google needs GOOGLE_MAPS_API_KEY')
    return googleProvider(fetchFn, key)
  }
  return censusProvider(fetchFn)
}
