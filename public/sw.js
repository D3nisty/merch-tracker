/* Kaimono service worker — keeps the app usable in convention halls with bad reception.
 *
 * Caches
 *   static  /_next/static/* (content-hashed), icons, manifest      cache-first
 *   media   /uploads/* + remote images (catalog pages, floor plans) cache-first
 *   pages   HTML of visited / saved pages                            network-first, falls back offline
 *   data    read-only API responses the UI needs to render           network-first, falls back offline
 *
 * Network-first requests give up after a few seconds when a cached copy exists, so a
 * flaky hall connection doesn't leave the page hanging. Mutations are never cached;
 * marks made offline are queued by the app (lib/offline.ts), not here.
 * RSC (client navigation) requests are not cached: when one fails offline, Next falls
 * back to a full navigation, which this worker answers from the pages cache.
 *
 * `lib/offline.ts` writes into the same caches when an event is saved for offline use —
 * keep the names in sync.
 */
const STATIC = 'kaimono-static-v1'
const MEDIA = 'kaimono-media-v1'
const PAGES = 'kaimono-pages-v1'
const DATA = 'kaimono-data-v1'
const KEEP = [STATIC, MEDIA, PAGES, DATA]
const NETWORK_TIMEOUT_MS = 4000

// Read-only API endpoints worth serving offline.
const DATA_PATHS = [
  /^\/api\/events(\/[^/]+)?$/,
  /^\/api\/auth\/me$/,
  /^\/api\/settings\/public$/,
  /^\/api\/currency\/rate$/,
  /^\/api\/persons$/,
  /^\/api\/me\/purchases$/,
  /^\/api\/booths\/[^/]+\/presets$/,
  /^\/api\/events\/[^/]+\/budget$/,
]

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('kaimono-') && !KEEP.includes(key)) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  // Logout: drop everything that belongs to the signed-in user.
  if (event.data?.type === 'clear-user-data') {
    event.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(DATA)]))
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (url.origin !== self.location.origin) {
    // Remote catalog images / floor plans (external URLs).
    if (req.destination === 'image') event.respondWith(cacheFirst(MEDIA, req))
    return
  }

  const p = url.pathname
  if (p === '/sw.js') return
  if (p.startsWith('/_next/static/') || p.startsWith('/icons/') || p === '/favicon.svg' || p === '/manifest.webmanifest') {
    event.respondWith(cacheFirst(STATIC, req))
    return
  }
  if (p.startsWith('/uploads/')) {
    event.respondWith(cacheFirst(MEDIA, req))
    return
  }
  if (p.startsWith('/api/')) {
    if (DATA_PATHS.some((re) => re.test(p))) event.respondWith(networkFirst(DATA, req, false))
    return
  }
  if (req.headers.get('RSC') === '1' || url.searchParams.has('_rsc')) return
  if (req.mode === 'navigate') event.respondWith(networkFirst(PAGES, req, true))
})

async function cacheFirst(cacheName, req) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(req)
  if (hit) return hit
  try {
    const res = await fetch(req)
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {})
    return res
  } catch (e) {
    return Response.error()
  }
}

async function networkFirst(cacheName, req, isPage) {
  const cache = await caches.open(cacheName)
  // Pages are stored without their query (?tab=catalog …) so any tab opens offline.
  const key = isPage ? pageKey(req.url) : req
  const cached = await cache.match(key)

  const network = fetch(req).then((res) => {
    // Only keep real successes; never cache redirects (e.g. to /login) or errors.
    if (res.ok && !res.redirected) cache.put(key, res.clone()).catch(() => {})
    return res
  })

  if (!cached) {
    try {
      return await network
    } catch {
      return isPage ? offlinePage() : jsonOffline()
    }
  }
  // A cached copy exists: race the network against a timeout.
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS))
  try {
    const res = await Promise.race([network, timeout])
    if (res && (res.ok || res.status < 500)) return res
  } catch { /* offline */ }
  network.catch(() => {})
  return cached
}

function pageKey(href) {
  const u = new URL(href)
  return u.origin + u.pathname
}

function jsonOffline() {
  return new Response(JSON.stringify({ message: 'offline' }), {
    status: 503,
    headers: { 'content-type': 'application/json', 'x-kaimono-offline': '1' },
  })
}

function offlinePage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline — Kaimono</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1118;color:#e2e8f0;font:16px/1.5 system-ui,sans-serif;padding:24px;box-sizing:border-box}
main{max-width:22rem;text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#94a3b8;margin:0 0 20px}
a{display:inline-block;padding:10px 16px;border-radius:12px;background:#38bdf8;color:#04121c;font-weight:700;text-decoration:none}
</style></head><body><main><h1>You're offline</h1>
<p>This page wasn't saved for offline use. Open an event and tap “Save offline” while you still have a connection.</p>
<a href="/">Back to my trips</a></main></body></html>`
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })
}
