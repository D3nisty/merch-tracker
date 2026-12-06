'use client'

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import type { BoothPreset } from '@/stores/events'

/**
 * Booth-level quick-fill price chips ("A4 Print = 5 EUR").
 * Shared by the booth page's preset editor, the product dialog and the catalog viewer.
 * `add` / `remove` throw on failure — callers toast.
 */
export function useBoothPresets(boothId: string | null | undefined) {
  const [presets, setPresets] = useState<BoothPreset[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!boothId) { setPresets([]); return }
    let cancelled = false
    setLoading(true)
    api<BoothPreset[]>(`/api/booths/${boothId}/presets`)
      .then((p) => { if (!cancelled) setPresets(p) })
      .catch(() => { if (!cancelled) setPresets([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [boothId])

  const add = useCallback(async (data: { label: string; price: number; currency: string }) => {
    if (!boothId) throw new Error('No booth')
    const created = await api<BoothPreset>('/api/presets', { method: 'POST', body: { boothId, ...data } })
    setPresets((p) => [...p, created])
    return created
  }, [boothId])

  const remove = useCallback(async (id: string) => {
    await api(`/api/presets/${id}`, { method: 'DELETE' })
    setPresets((p) => p.filter((x) => x.id !== id))
  }, [])

  return { presets, loading, add, remove }
}
