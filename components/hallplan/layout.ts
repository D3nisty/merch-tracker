import type { Booth, DetectedBooth, HallLayoutData, HallPlanImage, Location } from '@/stores/events'

/**
 * Hall-plan data model (stored as JSON in `locations.layout_data`):
 * one or more plan *pages* (images) each holding booth rectangles in the
 * image's NATURAL pixel space. Entries come from OCR (just a booth number) or
 * from manual placement (booth number and/or `boothId`).
 *
 * `boothId` is an optional extension over the legacy shape so booths without
 * a booth number can be placed too (legacy silently dropped those).
 */
export interface PlanEntry extends DetectedBooth { boothId?: string }
export interface PlanPage extends HallPlanImage {
  booths: PlanEntry[]
  /** Synthesised from `floorPlanImage` — not yet part of layout_data. */
  virtual?: boolean
}
export interface Rect { x: number; y: number; w: number; h: number }

export function parseLayout(raw: string | null | undefined): HallLayoutData | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as HallLayoutData
    return Array.isArray(parsed?.images) ? parsed : null
  } catch {
    return null
  }
}

/** Plan pages for a location: layout pages, with the standalone floor plan prepended when it isn't one of them. */
export function planPages(loc: Location): PlanPage[] {
  const pages: PlanPage[] = (parseLayout(loc.layoutData)?.images ?? []).map(p => ({ ...p, booths: [...(p.booths ?? [])] }))
  if (loc.floorPlanImage && !pages.some(p => p.path === loc.floorPlanImage)) {
    pages.unshift({ id: 'floorplan', path: loc.floorPlanImage, naturalWidth: 0, naturalHeight: 0, booths: [], virtual: true })
  }
  return pages
}

/**
 * Turn derived pages back into a storable layout. The virtual floor-plan page
 * is materialised (with measured dimensions) so indices stay aligned with
 * `planPages()`.
 */
export function toLayout(pages: PlanPage[], dims: Record<string, { w: number; h: number }>): HallLayoutData {
  return {
    images: pages.map(p => ({
      id: p.virtual ? crypto.randomUUID() : p.id,
      path: p.path,
      naturalWidth: p.naturalWidth || dims[p.path]?.w || 0,
      naturalHeight: p.naturalHeight || dims[p.path]?.h || 0,
      booths: p.booths.map(b => ({ ...b })),
    })),
  }
}

export const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

/** One box on a plan page: a layout entry (OCR / manual) or a legacy mapX/mapY booth. */
export interface PlanItem {
  key: string
  rect: Rect
  /** Index into the page's entries, or null for a legacy booth placed only via mapX/mapY. */
  entryIdx: number | null
  boothNr: string
  booth?: Booth
}

/**
 * Match layout entries to booths (by `boothId`, else by normalised booth number).
 * Legacy booths positioned via mapX/mapY without a layout entry land on the first page.
 */
export function matchPlanItems(pages: PlanPage[], booths: Booth[]): { itemsByPage: PlanItem[][]; shownIds: Set<string> } {
  const byId = new Map(booths.map(b => [b.id, b]))
  const byNr = new Map<string, Booth>()
  for (const b of booths) if (b.boothNr) byNr.set(norm(b.boothNr), b)
  const shown = new Set<string>()
  const out: PlanItem[][] = pages.map(p => p.booths.flatMap((e: PlanEntry, i): PlanItem[] => {
    const booth = (e.boothId && byId.get(e.boothId)) || (e.boothNr ? byNr.get(norm(e.boothNr)) : undefined)
    if (!booth && !e.boothNr) return []
    if (booth) shown.add(booth.id)
    return [{ key: `e${i}`, rect: { x: e.x, y: e.y, w: e.w, h: e.h }, entryIdx: i, boothNr: booth?.boothNr || e.boothNr, booth }]
  }))
  if (out[0]) {
    for (const b of booths) {
      if (shown.has(b.id) || b.mapX == null || b.mapY == null || !b.mapW || !b.mapH) continue
      shown.add(b.id)
      out[0].push({ key: `b${b.id}`, rect: { x: b.mapX, y: b.mapY, w: b.mapW, h: b.mapH }, entryIdx: null, boothNr: b.boothNr ?? '', booth: b })
    }
  }
  return { itemsByPage: out, shownIds: shown }
}

export type BoothStatus = 'bought' | 'planned' | 'wanted' | 'empty'

/** Viewer-perspective purchase status (the API substitutes the viewer's own marks into isPlanned/isPurchased). */
export function boothStatus(b: Booth): BoothStatus {
  const products = b.products ?? []
  if (!products.length) return 'empty'
  if (products.every(p => p.isPurchased)) return 'bought'
  if (products.some(p => p.isPurchased || p.isPlanned)) return 'planned'
  return 'wanted'
}

export const STATUS_STYLE: Record<BoothStatus, { fill: string; stroke: string; chip: string }> = {
  bought: { fill: 'rgba(16,185,129,0.88)', stroke: '#10b981', chip: 'bg-bought' },
  planned: { fill: 'rgba(245,158,11,0.88)', stroke: '#f59e0b', chip: 'bg-planned' },
  wanted: { fill: 'rgba(56,189,248,0.88)', stroke: '#38bdf8', chip: 'bg-sky' },
  empty: { fill: 'rgba(129,140,248,0.88)', stroke: '#818cf8', chip: 'bg-conv' },
}

// ── Pattern replication (ported verbatim from legacy HallPlan.vue) ─────────
export type ReplicateDirection = 'right' | 'left' | 'up' | 'down'

/**
 * Auto-increment a booth number along a direction.
 *   - 'up' / 'down'    → step the trailing number
 *   - 'left' / 'right' → step the letter section (skipping 'I' — most venues
 *                        skip it because it looks like the digit 1)
 *
 * Defaults match a typical convention floor plan where letters DECREASE going
 * right (e.g. 10N → 10M → 10L → 10K → 10J → 10H) and numbers DECREASE going
 * down. Returns null if the increment runs out of bounds (e.g. past 'Z').
 */
export function incrementBoothNr(nr: string, direction: ReplicateDirection, step: number): string | null {
  const m = nr.match(/^(\d{0,2})([A-Z]+)?(\d{1,4})$/i)
  if (!m) return null
  const hallPart = m[1] || ''
  const letterPart = (m[2] || '').toUpperCase()
  const numPart = m[3]!
  const padLength = numPart.length

  if (direction === 'up' || direction === 'down') {
    const delta = direction === 'up' ? step : -step
    const next = parseInt(numPart, 10) + delta
    if (next < 0) return null
    return `${hallPart}${letterPart}${String(next).padStart(padLength, '0')}`
  }

  if (!letterPart) return null
  const lastChar = letterPart.charCodeAt(letterPart.length - 1)
  const delta = direction === 'left' ? step : -step
  let nextCode = lastChar + delta
  // Skip 'I' (charCode 73) if the new letter would cross it
  while ((delta > 0 && lastChar < 73 && nextCode >= 73 && nextCode <= 73 + Math.abs(delta) - 1)
      || (delta < 0 && lastChar > 73 && nextCode <= 73 && nextCode >= 73 - Math.abs(delta) + 1)) {
    nextCode += delta > 0 ? 1 : -1
  }
  if (nextCode < 65 || nextCode > 90) return null
  const newLetter = letterPart.slice(0, -1) + String.fromCharCode(nextCode)
  return `${hallPart}${newLetter}${numPart}`
}

export function computeOffset(direction: ReplicateDirection, step: number, w: number, h: number) {
  const GAP = 2 // small pixel gap so replicas don't visually merge
  switch (direction) {
    case 'right': return { dx: step * (w + GAP), dy: 0 }
    case 'left': return { dx: -step * (w + GAP), dy: 0 }
    case 'down': return { dx: 0, dy: step * (h + GAP) }
    case 'up': return { dx: 0, dy: -step * (h + GAP) }
  }
}

/** Booth numbers a replication will create, including the seed (empty when count ≤ 1 or no number). */
export function replicatePreview(seedNr: string, count: number, direction: ReplicateDirection): string[] {
  const seed = seedNr.trim()
  if (count <= 1 || !seed) return []
  const out = [seed.toUpperCase()]
  for (let i = 1; i < count; i++) {
    const next = incrementBoothNr(seed, direction, i)
    if (!next) break
    out.push(next)
  }
  return out
}

/** "10L13" → "10" — handy hall-number prefill for a detected booth. */
export function hallFromBoothNr(nr: string): string {
  return nr.match(/^(\d{1,2})[A-Z]/i)?.[1] ?? ''
}

export function measureImage(src: string): Promise<{ w: number; h: number }> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve({ w: 0, h: 0 })
    img.src = src
  })
}
