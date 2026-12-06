'use client'
// Offline support: service-worker registration, the queue for marks made without a
// connection, "save this event for offline use", and clean-up on logout.
// Cache names must match public/sw.js.

import { useSyncExternalStore } from 'react'
import type { Event } from '@/stores/events'

const STATIC = 'kaimono-static-v1'
const MEDIA = 'kaimono-media-v1'
const PAGES = 'kaimono-pages-v1'
const DATA = 'kaimono-data-v1'

const QUEUE_KEY = 'kaimono:offline-queue'
const SAVED_KEY = 'kaimono:offline-saved'

// ── Service worker ──────────────────────────────────────────────────────────
export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  if (process.env.NODE_ENV !== 'production') return
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}

// ── Online state ────────────────────────────────────────────────────────────
function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb) }
}
export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
}

/** True when a fetch failed because there is no connection (not an HTTP error). */
export function isNetworkError(e: unknown) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  if (e instanceof TypeError) return true
  const status = (e as { status?: number } | null)?.status
  return status === 0
}

// ── Mark queue ──────────────────────────────────────────────────────────────
export type MarkFlags = {
  isPlanned?: boolean
  isPurchased?: boolean
  quantity?: number
  personId?: string
  /** Who paid (null clears; omitted keeps). */
  paidByPersonId?: string | null
  /** 'cash' | 'card' | 'paypal' | 'other' (null clears; omitted keeps). */
  paymentMethod?: string | null
}
export interface QueuedMark { productId: string; flags: MarkFlags; ts: number }

const listeners = new Set<() => void>()
let syncing = false
let cachedQueue: QueuedMark[] | null = null

function readQueue(): QueuedMark[] {
  if (cachedQueue) return cachedQueue
  try { cachedQueue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') as QueuedMark[] } catch { cachedQueue = [] }
  return cachedQueue
}
function writeQueue(q: QueuedMark[]) {
  cachedQueue = q
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)) } catch { /* storage blocked */ }
  listeners.forEach((l) => l())
}
const queueKey = (m: { productId: string; flags: MarkFlags }) => `${m.productId}|${m.flags.personId ?? ''}`

/** Queue a mark. Several changes to the same product (and person) merge into one. */
export function enqueueMark(productId: string, flags: MarkFlags) {
  const q = [...readQueue()]
  const k = queueKey({ productId, flags })
  const i = q.findIndex((m) => queueKey(m) === k)
  if (i === -1) q.push({ productId, flags: { ...flags }, ts: Date.now() })
  else q[i] = { productId, flags: { ...q[i]!.flags, ...flags }, ts: Date.now() }
  writeQueue(q)
}
export function pendingMarks(): QueuedMark[] { return readQueue() }

/** Send queued marks. Stops at the first network failure; drops rows the server rejects. */
export async function flushQueue(): Promise<number> {
  if (syncing || typeof window === 'undefined' || !navigator.onLine) return 0
  const start = readQueue()
  if (!start.length) return 0
  syncing = true
  listeners.forEach((l) => l())
  let sent = 0
  try {
    for (const m of start) {
      let res: Response
      try {
        res = await fetch(`/api/products/${m.productId}/marks`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(m.flags),
          credentials: 'same-origin',
        })
      } catch {
        break // still offline
      }
      if (res.status === 503 && res.headers.get('x-kaimono-offline')) break
      // Success, or a permanent rejection (deleted product, no access): either way it's done.
      writeQueue(readQueue().filter((x) => !(queueKey(x) === queueKey(m) && x.ts === m.ts)))
      if (res.ok) sent++
    }
  } finally {
    syncing = false
    listeners.forEach((l) => l())
  }
  return sent
}

function subscribeQueue(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } }
const EMPTY: QueuedMark[] = []
export function useOfflineQueue() {
  const queue = useSyncExternalStore(subscribeQueue, readQueue, () => EMPTY)
  const busy = useSyncExternalStore(subscribeQueue, () => syncing, () => false)
  return { pending: queue.length, syncing: busy }
}

// ── Save an event for offline use ───────────────────────────────────────────
export interface SavedInfo { at: number; files: number; bytes: number }

function readSaved(): Record<string, SavedInfo> {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '{}') } catch { return {} }
}
export function savedInfo(eventId: string): SavedInfo | null { return readSaved()[eventId] ?? null }
function writeSaved(eventId: string, info: SavedInfo | null) {
  const all = readSaved()
  if (info) all[eventId] = info
  else delete all[eventId]
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(all)) } catch { /* ignore */ }
}

const isRemote = (p: string) => /^https?:\/\//i.test(p)

/** Every page, API response and picture an event needs to work offline. */
function collect(event: Event, displayCurrency: string | null) {
  const slug = event.slug ?? event.id
  const pages = new Set<string>([`/`, `/events/${slug}`])
  const data = new Set<string>([`/api/events/${slug}`, `/api/events/${event.id}`, '/api/events', '/api/auth/me', '/api/settings/public', '/api/persons', `/api/events/${event.id}/budget`])
  const media = new Set<string>()
  const currencies = new Set<string>()
  if (event.type === 'convention') pages.add(`/events/${slug}/hallplan`)
  pages.add(`/events/${slug}/haul`)
  for (const loc of event.locations ?? []) {
    if (loc.floorPlanImage) media.add(loc.floorPlanImage)
    if (loc.layoutData) {
      try {
        const parsed = JSON.parse(loc.layoutData) as { images?: Array<{ path?: unknown }> }
        for (const i of parsed.images ?? []) if (typeof i?.path === 'string' && i.path) media.add(i.path)
      } catch { /* ignore */ }
    }
    for (const r of loc.receipts ?? []) if (r.path) media.add(r.path)
    for (const booth of loc.booths ?? []) {
      pages.add(`/events/${slug}/booth/${booth.slug ?? booth.id}`)
      if (booth.iconPath) media.add(booth.iconPath)
      for (const img of booth.images ?? []) if (img.path) media.add(img.path)
      for (const p of booth.products ?? []) if (p.currency) currencies.add(p.currency.toUpperCase())
    }
  }
  if (displayCurrency) {
    for (const c of currencies) if (c !== displayCurrency.toUpperCase()) data.add(`/api/currency/rate?from=${c}&to=${displayCurrency.toUpperCase()}`)
  }
  return { pages: [...pages], data: [...data], media: [...media] }
}

/**
 * Download an event for offline use: its pages (+ the JS/CSS they need), the API
 * responses, and every catalog page, floor plan and receipt picture.
 */
export async function saveEventOffline(
  event: Event,
  displayCurrency: string | null,
  onProgress: (done: number, total: number) => void,
): Promise<SavedInfo> {
  if (!('caches' in window)) throw new Error('Offline storage is not supported in this browser')
  try { await navigator.storage?.persist?.() } catch { /* best effort */ }
  const { pages, data, media } = collect(event, displayCurrency)
  const [pageCache, dataCache, mediaCache, staticCache] = await Promise.all([caches.open(PAGES), caches.open(DATA), caches.open(MEDIA), caches.open(STATIC)])

  const assets = new Set<string>()
  let done = 0, bytes = 0, files = 0
  let total = pages.length + data.length + media.length
  const tick = () => onProgress(++done, total)

  const store = async (cache: Cache, url: string, key?: string, init?: RequestInit) => {
    try {
      const res = await fetch(url, { credentials: 'same-origin', ...init })
      if (!res.ok && res.type !== 'opaque') return null
      const blob = await res.clone().blob()
      bytes += blob.size
      files++
      await cache.put(key ?? url, res.clone())
      return res
    } catch {
      return null
    } finally {
      tick()
    }
  }

  // Pages first — their HTML lists the JS/CSS chunks the route needs.
  await pool(pages, 4, async (path) => {
    const res = await store(pageCache, path, new URL(path, location.origin).href)
    if (!res) return
    const html = await res.text()
    for (const m of html.matchAll(/["'(](\/_next\/static\/[^"'()\s]+)["')]/g)) assets.add(m[1]!)
  })
  total += assets.size
  onProgress(done, total)
  await pool([...assets], 6, async (path) => {
    if (await staticCache.match(path)) { tick(); return }
    await store(staticCache, path)
  })
  await pool(data, 4, (path) => store(dataCache, path).then(() => undefined))
  await pool(media, 4, async (path) => {
    if (await mediaCache.match(path)) { tick(); return }
    await store(mediaCache, path, undefined, isRemote(path) ? { mode: 'no-cors', credentials: 'omit' } : undefined)
  })

  const info = { at: Date.now(), files, bytes }
  writeSaved(event.id, info)
  return info
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]!)
  }))
}

/** Logout: forget cached user data and the offline queue on this device. */
export async function clearOfflineUserData() {
  try { localStorage.removeItem(SAVED_KEY); localStorage.removeItem(QUEUE_KEY) } catch { /* ignore */ }
  cachedQueue = []
  listeners.forEach((l) => l())
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'clear-user-data' })
    if ('caches' in window) await Promise.all([caches.delete(PAGES), caches.delete(DATA)])
  } catch { /* ignore */ }
}
