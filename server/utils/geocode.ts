/**
 * Minimal server-side geocoder using OpenStreetMap's free Nominatim endpoint.
 * Nominatim requires a descriptive User-Agent and asks for ≤1 request/second —
 * callers should space bulk requests. Returns null on any failure so the map
 * degrades gracefully (the city just won't get a pin until retried).
 */
export async function geocode(query: string): Promise<{ lat: number; lon: number } | null> {
  const q = query.trim()
  if (!q) return null
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.search = new URLSearchParams({ q, format: 'json', limit: '1' }).toString()
    const r = await fetch(url, {
      headers: { 'User-Agent': 'merch-tracker/1.0 (travel planner)' },
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) return null
    const res = await r.json() as Array<{ lat: string; lon: string }>
    const hit = Array.isArray(res) ? res[0] : null
    if (!hit) return null
    const lat = parseFloat(hit.lat), lon = parseFloat(hit.lon)
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null
  } catch {
    return null
  }
}
