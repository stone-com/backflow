import { supabase } from './supabase'

/** Ask the server to geocode a site. Best effort: failures leave it "pending" for a retry. */
export async function requestGeocode(siteId: string) {
  const { error } = await supabase.functions.invoke('geocode-sites', { body: { site_id: siteId } })
  if (error) console.warn('Geocoding request failed', error)
}
