import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface MapStop { id: string; lat: number; lng: number; label: string; number?: number }

// OpenStreetMap tiles: free, no key. Swap with VITE_MAP_TILE_URL (e.g. a paid provider) if usage grows.
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

/** A map of one or more stops, numbered in route order. Tapping a pin shows its address. */
export function StopsMap({ stops, className = 'h-64' }: { stops: MapStop[]; className?: string }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!el.current || map.current) return
    map.current = L.map(el.current, { scrollWheelZoom: false })
    L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map.current)
    layer.current = L.layerGroup().addTo(map.current)
    return () => { map.current?.remove(); map.current = null }
  }, [])

  const key = JSON.stringify(stops)  // re-draw only when the stops really change
  useEffect(() => {
    const m = map.current, g = layer.current
    if (!m || !g) return
    g.clearLayers()
    for (const s of stops) {
      const icon = L.divIcon({
        className: '',
        html: `<span class="map-pin">${s.number ?? ''}</span>`,
        iconSize: [30, 30], iconAnchor: [15, 15],
      })
      L.marker([s.lat, s.lng], { icon, title: s.label }).bindPopup(s.label.replace(/</g, '&lt;')).addTo(g)
    }
    if (stops.length === 1) m.setView([stops[0].lat, stops[0].lng], 15)
    else if (stops.length > 1) m.fitBounds(L.latLngBounds(stops.map((s) => [s.lat, s.lng] as [number, number])), { padding: [30, 30] })
    else m.setView([47.04, -122.82], 10) // Lacey area
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return <div ref={el} className={`z-0 w-full rounded-lg border border-slate-200 ${className}`} role="region" aria-label="Map" />
}

/** Sites that have usable coordinates. */
export function hasCoords(s: { lat: number | null; lng: number | null; geocode_status?: string }): s is { lat: number; lng: number; geocode_status?: string } {
  return s.lat != null && s.lng != null && (s.geocode_status === undefined || s.geocode_status === 'ok' || s.geocode_status === 'manual')
}
