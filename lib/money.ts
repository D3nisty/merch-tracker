// Pure money helpers for the "money" features: bundle hints, the budget tile's
// committed spend, and cash-left. No store/React imports — the discount engine
// functions are passed in so this stays unit-testable.

import type { Booth, BoothDiscount, DiscountUnit, Event, Product } from '@/stores/events'

type UnitsFn = (booth: Booth, personId: string | null | undefined, pick: 'planned' | 'purchased') => DiscountUnit[]
type ApplyFn = (units: DiscountUnit[], discounts: BoothDiscount[]) => Record<string, number>

export interface BundleHint {
  discount: BoothDiscount
  currency: string
  /** Complete batches already in the viewer's plan. */
  batches: number
  /** Savings of the complete batches (in `currency`). */
  saved: number
  /** Units still missing for the next batch (0 = nothing to suggest). */
  need: number
  /** Extra saving if `need` more of the cheapest matching item were added. */
  extra: number
}

const EPS = 0.005

function inScope(d: BoothDiscount, x: { size: string | null; category: string | null }) {
  return d.scopeType === 'size' ? x.size === d.scopeValue : x.category === d.scopeValue
}

/** Does a discount concern this product (same size / category)? */
export function discountMatches(d: BoothDiscount, p: Pick<Product, 'size' | 'category'>): boolean {
  return inScope(d, p)
}

/**
 * For each booth discount: has the viewer's plan (planned + bought units) already
 * completed a batch, and how many more matching units would complete the next one?
 * The saving of "one more" is simulated by adding the cheapest matching item the
 * viewer hasn't marked yet (or, if they marked them all, another copy of the cheapest).
 */
export function bundleHints(
  booth: Booth,
  personId: string | null | undefined,
  unitsForBooth: UnitsFn,
  applyBoothDiscounts: ApplyFn,
): BundleHint[] {
  const discounts = booth.discounts ?? []
  if (!discounts.length || !personId) return []
  const units = unitsForBooth(booth, personId, 'planned')
  const images = booth.images ?? []
  const articleIds = new Set(images.filter(i => i.imageType === 'article').map(i => i.id))
  const out: BundleHint[] = []

  for (const d of discounts) {
    const T = d.triggerQty
    if (!T || T < 1) continue
    if (d.type === 'bundle' && (d.bundlePrice == null || !d.bundleCurrency)) continue
    if (d.type !== 'bundle' && (!d.freeQty || d.freeQty < 1 || d.freeQty >= T)) continue

    const matching = units.filter(u => u.price > 0 && inScope(d, u) && (d.type !== 'bundle' || u.currency === d.bundleCurrency))
    const currencies = d.type === 'bundle' ? [d.bundleCurrency!] : [...new Set(matching.map(u => u.currency))]

    for (const cur of currencies) {
      const n = matching.filter(u => u.currency === cur).length
      if (n === 0) continue
      const before = applyBoothDiscounts(units, [d])[cur] ?? 0
      const batches = Math.floor(n / T)
      const r = n % T
      let need = 0
      let extra = 0
      if (r > 0) {
        const candidates = (booth.products ?? []).filter(p =>
          p.price != null && p.price > 0 && (p.currency || 'EUR') === cur && inScope(d, p)
          && !(p.catalogImageId && articleIds.has(p.catalogImageId)))
        const unmarked = candidates.filter(p => !(p.marks ?? []).some(m => m.personId === personId && (m.isPlanned || m.isPurchased)))
        const pool = unmarked.length ? unmarked : candidates
        const cheapest = pool.reduce<Product | null>((a, p) => (!a || p.price! < a.price! ? p : a), null)
        if (cheapest) {
          need = T - r
          const add: DiscountUnit[] = Array.from({ length: need }, () => ({ price: cheapest.price!, currency: cur, size: cheapest.size, category: cheapest.category }))
          extra = (applyBoothDiscounts([...units, ...add], [d])[cur] ?? 0) - before
          if (extra < EPS) { need = 0; extra = 0 }
        }
      }
      if ((batches > 0 && before > EPS) || need > 0) {
        out.push({ discount: d, currency: cur, batches: before > EPS ? batches : 0, saved: before, need, extra })
      }
    }
  }
  return out
}

/** Net committed spend (planned + bought, minus bundle savings on that plan) per currency. */
export function committedSpend(ev: Event | null, personId: string | null | undefined, unitsForBooth: UnitsFn, applyBoothDiscounts: ApplyFn) {
  const planned: Record<string, number> = {}
  const bought: Record<string, number> = {}
  if (!personId) return { planned, bought }
  const net = (booth: Booth, pick: 'planned' | 'purchased', into: Record<string, number>) => {
    const units = unitsForBooth(booth, personId, pick)
    for (const u of units) into[u.currency] = (into[u.currency] ?? 0) + u.price
    for (const [c, v] of Object.entries(applyBoothDiscounts(units, booth.discounts ?? []))) into[c] = (into[c] ?? 0) - v
  }
  for (const loc of ev?.locations ?? []) for (const booth of loc.booths ?? []) {
    net(booth, 'planned', planned) // 'planned' already includes bought units
    net(booth, 'purchased', bought)
  }
  return { planned, bought }
}

/**
 * Cash paid out by `personId` in `currency`: their own cash purchases plus cash
 * purchases they made for others ("paid by me"), net of booth discounts on those units.
 * `otherCurrencies` = cash spent in other currencies (not subtracted from the wallet).
 */
export function cashSpent(ev: Event | null, personId: string | null | undefined, currency: string, applyBoothDiscounts: ApplyFn) {
  const otherCurrencies: Record<string, number> = {}
  let spent = 0
  if (!personId) return { spent, otherCurrencies }
  const cur = currency.toUpperCase()
  for (const loc of ev?.locations ?? []) for (const booth of loc.booths ?? []) {
    const units: DiscountUnit[] = []
    for (const p of booth.products ?? []) {
      if (p.price == null || p.price <= 0) continue
      for (const m of p.marks ?? []) {
        if (!m.isPurchased || m.paymentMethod !== 'cash') continue
        const payer = m.paidByPersonId || m.personId
        if (payer !== personId) continue
        const qty = Math.max(1, m.quantity ?? 1)
        for (let i = 0; i < qty; i++) units.push({ price: p.price, currency: (p.currency || 'EUR').toUpperCase(), size: p.size, category: p.category })
      }
    }
    if (!units.length) continue
    const byCur: Record<string, number> = {}
    for (const u of units) byCur[u.currency] = (byCur[u.currency] ?? 0) + u.price
    for (const [c, v] of Object.entries(applyBoothDiscounts(units, booth.discounts ?? []))) byCur[c] = (byCur[c] ?? 0) - v
    for (const [c, v] of Object.entries(byCur)) {
      if (c === cur) spent += v
      else otherCurrencies[c] = (otherCurrencies[c] ?? 0) + v
    }
  }
  return { spent, otherCurrencies }
}
