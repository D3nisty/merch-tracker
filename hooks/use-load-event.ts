'use client'

import { useEffect, useState } from 'react'
import { useEventsStore } from '@/stores/events'
import { ApiError } from '@/lib/api'

/**
 * Loads `currentEvent` for an event detail route (slug or id) and reports status.
 * Re-fetches when the slug changes. Pages render a skeleton while `status === 'loading'`
 * and a not-found state on 'missing' (404/403).
 */
export function useLoadEvent(slug: string) {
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
  return { event: ready ? event : null, status: ready && status === 'loading' ? 'ready' : status }
}
