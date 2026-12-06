'use client'

import { useEffect, useState } from 'react'
import { useEventsStore } from '@/stores/events'
import { ApiError } from '@/lib/api'

/** Background refresh interval for live updates (booth status, marks by others, …). */
export const LIVE_REFRESH_MS = 30_000

/**
 * Loads `currentEvent` for an event detail route (slug or id) and reports status.
 * Re-fetches when the slug changes. Pages render a skeleton while `status === 'loading'`
 * and a not-found state on 'missing' (404/403).
 *
 * Once loaded it also keeps the event fresh in the background (see `useLiveEvent`);
 * pass `{ live: false }` to pause that, e.g. while the user is editing a layout.
 */
export function useLoadEvent(slug: string, opts: { live?: boolean } = {}) {
  const fetchEvent = useEventsStore((s) => s.fetchEvent)
  const event = useEventsStore((s) => s.currentEvent)
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    const matches = (e: typeof event) => !!e && (e.slug === slug || e.id === slug)
    if (!matches(useEventsStore.getState().currentEvent)) setStatus('loading')
    fetchEvent(slug)
      .then(() => { if (!cancelled) setStatus('ready') })
      .catch((e) => { if (!cancelled) setStatus(e instanceof ApiError && (e.status === 404 || e.status === 403) ? 'missing' : 'error') })
    return () => { cancelled = true }
  }, [slug, fetchEvent])

  const ready = !!event && (event.slug === slug || event.id === slug)
  useLiveEvent(slug, ready && opts.live !== false)
  return { event: ready ? event : null, status: ready && status === 'loading' ? 'ready' : status }
}

/**
 * Live updates: while `enabled`, the tab is visible and the browser is online,
 * re-fetch the event every LIVE_REFRESH_MS via `refreshEvent` (no loading flag,
 * no skeleton, and the result is dropped if local state changed mid-flight so
 * optimistic updates aren't clobbered). Returning to the tab / coming back
 * online refreshes immediately when the last refresh is older than the interval.
 */
export function useLiveEvent(slug: string, enabled: boolean) {
  const refreshEvent = useEventsStore((s) => s.refreshEvent)

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return
    let last = Date.now()
    let inFlight = false
    let timer: ReturnType<typeof setInterval> | null = null

    const canRun = () => document.visibilityState === 'visible' && navigator.onLine !== false
    const tick = () => {
      if (inFlight || !canRun()) return
      inFlight = true
      last = Date.now()
      refreshEvent(slug).catch(() => { /* transient — next tick retries */ }).finally(() => { inFlight = false })
    }
    const start = () => { if (!timer) timer = setInterval(tick, LIVE_REFRESH_MS) }
    const stop = () => { if (timer) { clearInterval(timer); timer = null } }
    const onWake = () => {
      if (!canRun()) { stop(); return }
      if (Date.now() - last >= LIVE_REFRESH_MS) tick()
      start()
    }

    if (canRun()) start()
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('online', onWake)
    window.addEventListener('offline', stop)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('online', onWake)
      window.removeEventListener('offline', stop)
    }
  }, [slug, enabled, refreshEvent])
}
