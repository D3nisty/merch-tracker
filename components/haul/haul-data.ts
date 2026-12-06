// Pure data shaping for the haul page: the viewer's purchased marks across an event.
import type { Booth, CatalogImage, Event, Location, Product } from '@/stores/events'

export interface HaulRect { x: number; y: number; w: number; h: number }
export interface HaulLine {
  key: string
  product: Product
  qty: number
  unit: number | null
  currency: string
  /** unit × qty, null when the item has no price. */
  total: number | null
  /** Picture: a catalog page crop (rect) or a whole photo (article / receipt). */
  image: { src: string; rect: HaulRect | null } | null
}
export interface HaulBooth {
  booth: Booth
  location: Location
  lines: HaulLine[]
  /** Gross per currency (before discounts). */
  gross: Record<string, number>
  qty: number
}

const hasRect = (p: Product) => p.regionX != null && p.regionY != null && p.regionW != null && p.regionH != null

function pictureFor(p: Product, images: CatalogImage[]): HaulLine['image'] {
  const img = p.catalogImageId ? images.find(i => i.id === p.catalogImageId) : undefined
  if (!img) return null
  if (img.imageType === 'catalog' && hasRect(p)) return { src: img.path, rect: { x: p.regionX!, y: p.regionY!, w: p.regionW!, h: p.regionH! } }
  return { src: img.path, rect: null }
}

/** Every product `personId` marked purchased, grouped by booth in event order. */
export function buildHaul(event: Event | null, personId: string | null): HaulBooth[] {
  if (!event || !personId) return []
  const out: HaulBooth[] = []
  for (const location of event.locations ?? []) {
    for (const booth of location.booths ?? []) {
      const images = booth.images ?? []
      const lines: HaulLine[] = []
      for (const p of booth.products ?? []) {
        const mark = (p.marks ?? []).find(m => m.personId === personId && m.isPurchased)
        if (!mark) continue
        const qty = Math.max(1, mark.quantity ?? 1)
        const currency = (p.currency || 'EUR').toUpperCase()
        lines.push({
          key: p.id,
          product: p,
          qty,
          unit: p.price,
          currency,
          total: p.price != null ? p.price * qty : null,
          image: pictureFor(p, images),
        })
      }
      if (!lines.length) continue
      const gross: Record<string, number> = {}
      for (const l of lines) if (l.total != null) gross[l.currency] = (gross[l.currency] ?? 0) + l.total
      out.push({ booth, location, lines, gross, qty: lines.reduce((s, l) => s + l.qty, 0) })
    }
  }
  return out
}

export function addInto(into: Record<string, number>, from: Record<string, number>, sign = 1) {
  for (const [c, v] of Object.entries(from)) into[c] = (into[c] ?? 0) + sign * v
  return into
}

/**
 * Sum `items` into named buckets as comparable numbers. `toValue` converts an
 * amount to the chart currency (null while a rate is loading → counted as partial).
 */
export function bucketize<T>(items: T[], keyOf: (t: T) => string, amountOf: (t: T) => { amount: number; currency: string } | null, toValue: (amount: number, currency: string) => number | null) {
  const m = new Map<string, number>()
  let partial = false
  for (const it of items) {
    const a = amountOf(it)
    if (!a) continue
    const v = toValue(a.amount, a.currency)
    if (v == null) { partial = true; continue }
    const k = keyOf(it)
    m.set(k, (m.get(k) ?? 0) + v)
  }
  const rows = [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
  return { rows, partial }
}
