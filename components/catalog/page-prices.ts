// Page prices: the section prices a vendor prints on a catalog page
// ("A3/A4/A6 Prints | 20/15/6€"). Stored on catalog_images.price_list.
import type { CatalogImage } from '@/stores/events'

export interface PagePrice { size: string; price: number; currency: string }

/** The image's page prices — tolerates the raw JSON text (event GET) and the parsed array (image PUT). */
export function pagePrices(image: Pick<CatalogImage, 'priceList'> | null | undefined): PagePrice[] {
  let v: unknown = image?.priceList ?? null
  if (typeof v === 'string') {
    try { v = JSON.parse(v) } catch { return [] }
  }
  if (!Array.isArray(v)) return []
  return v.filter((r): r is PagePrice =>
    !!r && typeof r.size === 'string' && typeof r.price === 'number' && Number.isFinite(r.price) && typeof r.currency === 'string')
}

const sizeKey = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/** Page price for a size (case/space-insensitive), or null. */
export function priceForSize(list: PagePrice[], size: string): PagePrice | null {
  const k = sizeKey(size)
  return list.find(p => sizeKey(p.size) === k) ?? null
}

const CUR: Array<[RegExp, string]> = [
  [/€|\bEUR\b/i, 'EUR'], [/¥|円|\bJPY\b/i, 'JPY'], [/£|\bGBP\b/i, 'GBP'], [/\bUSD\b|US\$|\$/i, 'USD'],
  [/\bCHF\b/i, 'CHF'], [/₩|\bKRW\b/i, 'KRW'], [/\bCNY\b|\bRMB\b/i, 'CNY'],
]
const NUM = String.raw`\d{1,6}(?:[.,]\d{1,2})?`
// "20/15/6€", "€20/15/6", "20 / 15 / 6 EUR", "15€"
const PRICES = new RegExp(String.raw`(?:[€$¥£₩]\s*)?${NUM}(?:\s*[€$¥£₩円])?(?:\s*\/\s*(?:[€$¥£₩]\s*)?${NUM}(?:\s*[€$¥£₩円])?)*(?:\s*(?:[€$¥£₩円]|EUR|USD|JPY|GBP|CHF|KRW|CNY)\b)?`, 'gi')

/**
 * Turn price lines as printed on a page into rows:
 *   "A3/A4/A6 Prints | 20/15/6€"  → A3 20 · A4 15 · A6 6
 *   "Sticker 3€"                   → Sticker 3
 *   "A5, A4: 10/15"                → A5 10 · A4 15
 * Several lines (or `;`-separated parts) are parsed independently. One price for
 * several sizes applies to all of them. Lines that can't be paired are skipped.
 */
export function parsePriceText(text: string, fallbackCurrency: string): PagePrice[] {
  const out: PagePrice[] = []
  // "A4 15, A3 20": comma parts that each carry their own label + price are separate lines.
  const ownPrice = (x: string) => /[A-Za-z][^\n]*?[\s:|=€$¥£₩]\d/.test(x)
  const lines = text.split(/[\n;]+/).flatMap(l => {
    const parts = l.split(',')
    return parts.length > 1 && parts.every(ownPrice) ? parts : [l]
  })
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    const matches = [...line.matchAll(PRICES)].filter(m => /\d/.test(m[0]))
    // The price group is the last numeric run that isn't glued to a letter (so "A3" never counts).
    const m = [...matches].reverse().find(x => {
      const before = line[(x.index ?? 0) - 1] ?? ''
      return !/[A-Za-z0-9]/.test(before)
    })
    if (!m) continue
    const priceStr = m[0]
    const currency = CUR.find(([re]) => re.test(priceStr))?.[1] ?? fallbackCurrency
    const prices = priceStr.split('/').map(s => parseFloat(s.replace(/[^\d.,]/g, '').replace(',', '.'))).filter(Number.isFinite)
    let sizePart = line.slice(0, m.index).replace(/[|:=\-–—]+\s*$/, '').trim()
    if (!sizePart) sizePart = line.slice((m.index ?? 0) + priceStr.length).replace(/^[|:=\-–—\s]+/, '').trim()
    if (!sizePart || !prices.length) continue
    let sizes = sizePart.split(/\s*[/,]\s*/).map(s => s.trim()).filter(Boolean)
    // "A3/A4/A6 Prints": a trailing label word on the last size ("Prints") isn't part of it
    // when the other sizes are single words.
    if (sizes.length > 1 && sizes.slice(0, -1).every(s => !/\s/.test(s))) {
      sizes = sizes.map((s, i) => (i === sizes.length - 1 ? s.split(/\s+/)[0]! : s))
    }
    // "Prints A4/A3": same for a leading label on the first size.
    if (sizes.length > 1 && sizes.slice(1).every(s => !/\s/.test(s))) {
      sizes = sizes.map((s, i) => (i === 0 ? s.split(/\s+/).pop()! : s))
    }
    if (prices.length === 1) for (const s of sizes) out.push({ size: s, price: prices[0]!, currency })
    else if (prices.length === sizes.length) sizes.forEach((s, i) => out.push({ size: s, price: prices[i]!, currency }))
    else continue
  }
  // Last line wins for a repeated size.
  const seen = new Map<string, PagePrice>()
  for (const p of out) seen.set(sizeKey(p.size), { ...p, size: p.size.slice(0, 40) })
  return [...seen.values()]
}
