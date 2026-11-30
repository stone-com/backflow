// Geocode sites (store lat/lng once, spec 10.2). Owner only.
// POST { site_id }            -> geocode one site (after it is created or its address changes)
// POST { pending: true, limit? } -> geocode up to `limit` (default 40) sites still pending, e.g. after an import
// Provider: env GEOCODER=census (default, free) or google (+ GOOGLE_MAPS_API_KEY).
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import { oneLineAddress, providerFromEnv } from '../_shared/geocode.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  // Act as the caller: RLS limits which sites can be read and updated.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: me } = await db.auth.getUser()
  if (!me.user) return json({ error: 'Not signed in' }, 401)
  const { data: profile } = await db.from('profiles').select('role').eq('id', me.user.id).maybeSingle()
  if (profile?.role !== 'owner') return json({ error: 'Only the owner can geocode sites' }, 403)

  let body: { site_id?: string; pending?: boolean; limit?: number }
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }

  let query = db.from('sites').select('id, street, city, state, zip').is('deleted_at', null)
  if (body.site_id) query = query.eq('id', body.site_id)
  else if (body.pending) query = query.eq('geocode_status', 'pending').limit(Math.min(Math.max(body.limit ?? 40, 1), 100))
  else return json({ error: 'Pass site_id or pending: true' }, 400)
  const { data: sites, error } = await query
  if (error) return json({ error: error.message }, 400)

  const provider = providerFromEnv((k) => Deno.env.get(k), (url) => fetch(url))
  const results: { id: string; status: string }[] = []
  for (const s of sites ?? []) {
    let status = 'failed', lat: number | null = null, lng: number | null = null
    try {
      const r = await provider.geocode(oneLineAddress(s))
      if (r) { status = 'ok'; lat = r.lat; lng = r.lng }
    } catch (e) {
      console.error('geocode error', s.id, e)
      results.push({ id: s.id, status: 'error' })
      continue // leave as pending so it can be retried
    }
    await db.from('sites').update({ lat, lng, geocode_status: status, geocoded_at: new Date().toISOString() }).eq('id', s.id)
    results.push({ id: s.id, status })
  }
  return json({ provider: provider.name, results })
})
