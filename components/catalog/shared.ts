// Shared helpers for the catalog picker (catalog / article / receipt views).
import type { CatalogImage, Product } from '@/stores/events'

import { CURRENCIES as CURRENCY_OPTIONS, DEFAULT_CATEGORIES as CATS, DEFAULT_SIZES as SIZES, currencySymbol } from '@/lib/merch-constants'

export const CURRENCIES = CURRENCY_OPTIONS.map(c => c.code)
export const DEFAULT_SIZES: string[] = [...SIZES]
export const DEFAULT_CATEGORIES: string[] = [...CATS]
export const symbolFor = (code: string) => currencySymbol(code)

/** Defaults first, then every other value already used on a product in this booth, then session extras. */
export function mergeValues(defaults: string[], used: Array<string | null | undefined>, extras: string[] = []): string[] {
  const rest = new Set<string>([...used.filter((v): v is string => !!v), ...extras])
  for (const d of defaults) rest.delete(d)
  return [...defaults, ...rest]
}

export interface Rect { x: number; y: number; w: number; h: number }

export const hasRegion = (p: Product) => p.regionX != null && p.regionY != null && p.regionW != null && p.regionH != null
export const rectOf = (p: Product): Rect => ({ x: p.regionX ?? 0, y: p.regionY ?? 0, w: p.regionW ?? 0, h: p.regionH ?? 0 })

/**
 * Products that share one drawn rectangle form one "item" (one product row per
 * size variant). Grouped by exact rectangle — rounded to 0.01% so float noise
 * from the DB doesn't split a group, but two genuinely different boxes never merge.
 */
export function regionKey(p: Product): string {
  const r = rectOf(p)
  return [r.x, r.y, r.w, r.h].map(v => Math.round(v * 100)).join(',')
}

export interface ItemGroup {
  key: string
  name: string
  rect: Rect | null
  variants: Product[]
}

export function groupProducts(products: Product[]): ItemGroup[] {
  const map = new Map<string, ItemGroup>()
  for (const p of products) {
    const key = hasRegion(p) ? `r:${regionKey(p)}` : `n:${p.name.trim().toLowerCase()}|${p.category ?? ''}`
    let g = map.get(key)
    if (!g) {
      g = { key, name: p.name, rect: hasRegion(p) ? rectOf(p) : null, variants: [] }
      map.set(key, g)
    }
    g.variants.push(p)
  }
  const sizeRank = (s: string | null) => {
    const i = s ? DEFAULT_SIZES.indexOf(s) : -1
    return i === -1 ? 999 : i
  }
  for (const g of map.values()) g.variants.sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || (a.price ?? 0) - (b.price ?? 0))
  // Reading order: top-to-bottom, then left-to-right (rows within ~4%).
  return [...map.values()].sort((a, b) => {
    if (a.rect && b.rect) {
      if (Math.abs(a.rect.y - b.rect.y) > 4) return a.rect.y - b.rect.y
      return a.rect.x - b.rect.x
    }
    if (a.rect) return -1
    if (b.rect) return 1
    return a.name.localeCompare(b.name)
  })
}

export type ItemState = 'bought' | 'planned' | 'open'
export function groupState(g: ItemGroup): ItemState {
  if (g.variants.some(v => v.isPurchased)) return 'bought'
  if (g.variants.some(v => v.isPlanned)) return 'planned'
  return 'open'
}

/** Tailwind classes per state (region outline + fill, dot). */
export const STATE_STYLES: Record<ItemState, { box: string; dot: string; text: string }> = {
  bought: { box: 'border-bought bg-bought/15', dot: 'bg-bought', text: 'text-bought' },
  planned: { box: 'border-planned bg-planned/15', dot: 'bg-planned', text: 'text-planned' },
  open: { box: 'border-sky bg-sky/10', dot: 'bg-sky', text: 'text-sky' },
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export const imageTitle = (img: CatalogImage) => img.customName || img.originalName || 'Image'

export function mapsUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

/**
 * Pull price lines out of OCR text. Keeps the currency the vendor printed
 * (¥ / $ / £ / € / "EUR" / "円") instead of assuming euros.
 */
export function parseOcrPrices(text: string, fallbackCurrency: string): Array<{ text: string; price: number; currency: string }> {
  const CUR: Array<[RegExp, string]> = [
    [/€|\bEUR\b/i, 'EUR'], [/¥|円|\bJPY\b/i, 'JPY'], [/£|\bGBP\b/i, 'GBP'], [/\bUSD\b|US\$|\$/i, 'USD'],
    [/\bCHF\b/i, 'CHF'], [/₩|\bKRW\b/i, 'KRW'], [/\bCNY\b|\bRMB\b/i, 'CNY'],
  ]
  const priceRe = /(?:[€$¥£₩]\s*(\d{1,6}(?:[.,]\d{1,2})?))|(?:(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:[€$¥£₩円]|EUR|USD|JPY|GBP|CHF|KRW|CNY))/i
  const out: Array<{ text: string; price: number; currency: string }> = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(priceRe)
    if (!m) continue
    const num = (m[1] ?? m[2] ?? '').replace(',', '.')
    const price = parseFloat(num)
    if (!Number.isFinite(price)) continue
    const currency = CUR.find(([re]) => re.test(m[0]))?.[1] ?? fallbackCurrency
    const label = line.replace(m[0], '').replace(/[\s.:\-–|]+$/g, '').replace(/^[\s.:\-–|]+/g, '').trim()
    out.push({ text: label || line, price, currency })
    if (out.length >= 40) break
  }
  return out
}
