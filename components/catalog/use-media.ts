'use client'

import { useEffect, useSyncExternalStore } from 'react'
import type { CatalogImage } from '@/stores/events'

/** SSR-safe media query (false on the server / first paint). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** Jump to freshly uploaded images of a type (the upload dialog broadcasts them). */
export function useUploadedJump(boothId: string, type: CatalogImage['imageType'], onIds: (ids: string[]) => void) {
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ boothId: string; type: string; ids: string[] }>).detail
      if (d?.boothId === boothId && d.type === type && d.ids.length) onIds(d.ids)
    }
    window.addEventListener('mt:images-uploaded', h)
    return () => window.removeEventListener('mt:images-uploaded', h)
  }, [boothId, type, onIds])
}

