'use client'

import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { api } from '@/lib/api'
import { useCurrencyStore } from '@/stores/currency'
import type { Person } from '@/stores/persons'
import { enqueueMark, isNetworkError, pendingMarks, type MarkFlags } from '@/lib/offline'
import { lastPaymentMethod } from '@/lib/payment'

// Apply a mark locally (offline queue / optimistic). Mirrors the server: a mark with
// both flags false disappears, quantity defaults to 1.
function applyLocalMark(ev: Event, productId: string, flags: MarkFlags) {
  const viewer = ev.viewerPersonId ?? null
  const pid = flags.personId ?? viewer
  if (!pid) return
  for (const loc of ev.locations ?? []) {
    for (const booth of loc.booths ?? []) {
      const p = booth.products?.find(x => x.id === productId)
      if (!p) continue
      const marks: ProductMark[] = (p.marks ?? []).map(m => ({ ...m }))
      const cur: ProductMark | undefined = marks.find(m => m.personId === pid)
      const isPurchased = flags.isPurchased ?? cur?.isPurchased ?? false
      let paidBy: string | null = flags.paidByPersonId !== undefined ? flags.paidByPersonId : (cur?.paidByPersonId ?? null)
      if (!isPurchased || paidBy === pid) paidBy = null
      const method = flags.paymentMethod !== undefined ? flags.paymentMethod : (cur?.paymentMethod ?? null)
      const next: ProductMark = {
        personId: pid,
        isPlanned: flags.isPlanned ?? cur?.isPlanned ?? false,
        isPurchased,
        quantity: Math.max(1, flags.quantity ?? cur?.quantity ?? 1),
        paidByPersonId: paidBy,
        paymentMethod: isPurchased ? method : null,
        updatedAt: new Date().toISOString(),
      }
      const rest = marks.filter(m => m.personId !== pid)
      p.marks = next.isPlanned || next.isPurchased ? [...rest, next] : rest
      if (pid === viewer) { p.isPlanned = next.isPlanned; p.isPurchased = next.isPurchased }
    }
  }
}

// Format an event's date range for display. Returns:
//   - ''                  if no start date
//   - 'YYYY-MM-DD'        if no end date OR end ≤ start (single day)
//   - 'YYYY-MM-DD – YYYY-MM-DD'  for multi-day ranges
// Kept format-locale-agnostic (raw ISO) to match the rest of the app, which
// renders `event.date` directly.
export function formatEventDateRange(date: string | null | undefined, dateTo: string | null | undefined): string {
  if (!date) return ''
  if (!dateTo || dateTo <= date) return date
  return `${date} – ${dateTo}`
}

export interface Event {
  id: string
  slug: string | null
  name: string
  type: 'convention' | 'travel'
  // `date` is the start day (kept named `date` for backward compat with the
  // single-day schema). `dateTo` is an OPTIONAL end day for multi-day events
  // — when null or equal-to-or-before `date`, the UI renders a single date.
  date: string | null
  dateTo: string | null
  location: string | null
  description: string | null
  isPublic: boolean
  ownerId: string | null
  createdAt: string
  updatedAt: string
  locationCount?: number
  boothCount?: number
  totalProducts?: number
  purchasedProducts?: number
  locations?: Location[]
  // Explicit travel-companion list. When empty, the receipt modal falls back
  // to the full persons store (legacy behaviour). When set, only these
  // persons appear as chips on receipt items.
  participants?: Person[]
  // The Person id linked to the requesting user (or null for guests). The
  // server stamps this so the client can route "mark for me" actions without
  // a separate /api/auth/me call.
  viewerPersonId?: string | null
  // True when the viewer can edit the event itself (admin / editor role /
  // owner / direct edit-share). Per-booth edit is exposed via `booth.canEdit`.
  canEdit?: boolean
}

// Per-user share attached to a single booth — read by `ShareBoothModal` to
// list "shared with whom" and by the server to compute `booth.canEdit` for
// the viewer.
export interface BoothUserShare {
  id: string
  level: 'view' | 'edit'
  createdAt: string
  userId: string
  username: string
  name: string | null
  color: string | null
}

// Per-group share — every member of the group inherits the level.
export interface BoothGroupShare {
  id: string
  level: 'view' | 'edit'
  createdAt: string
  groupId: string
  groupName: string
}

// Combined payload returned by `GET /api/booths/[id]/shares` (mirrors
// `EventShares`).
export interface BoothShares {
  users: BoothUserShare[]
  groups: BoothGroupShare[]
}

// Magic-link invite for booth-level access (mirrors `EventInvite`). The
// `token` field is the secret — never log it. ShareBoothModal copies it to
// the user's clipboard as part of the full `/booth-invite/<token>` URL.
export interface BoothInvite {
  id: string
  boothId: string
  token: string
  level: 'view' | 'edit'
  createdBy: string | null
  createdAt: string
  expiresAt: string | null
}

// Server payload for the public booth-invite landing page.
export interface BoothInviteIntrospection {
  level: 'view' | 'edit'
  booth: { id: string; slug: string | null; name: string }
  event: { id: string; slug: string | null; name: string; type: 'convention' | 'travel'; location: string | null }
}

// Per-person planned/purchased mark on a product. Multiple persons can
// independently mark the same product without owning the rectangle.
// `quantity` is per-person ("I'm buying 2 of these"), used by both the booth
// totals and the discount engine — NOT the same field as `products.quantity`
// (that one is a legacy per-product default; marks override it on the UI).
export interface ProductMark {
  personId: string
  isPlanned: boolean
  isPurchased: boolean
  quantity: number
  // "Bought for you": who paid for this person's purchase (null/absent = they did).
  paidByPersonId?: string | null
  // 'cash' | 'card' | 'paypal' | 'other' while purchased.
  paymentMethod?: string | null
  // Last change (ISO) — the date mark-based settlements convert at.
  updatedAt?: string
}

// Discount rule attached to a booth, narrowed to products with the given size
// or category. Two shapes: "buy N get M free" (cheapest M in each batch are
// free) and "N for bundle price" (every batch of N is charged a fixed total
// instead of the sum of unit prices).
export interface BoothDiscount {
  id: string
  boothId: string
  label: string
  scopeType: 'size' | 'category'
  scopeValue: string
  type: 'buy_get_free' | 'bundle'
  triggerQty: number
  freeQty: number | null         // used when type='buy_get_free'
  bundlePrice: number | null     // used when type='bundle'
  bundleCurrency: string | null  // used when type='bundle'
  createdAt: string
}

export interface AdminUser {
  id: string
  username: string
  role: 'admin' | 'editor' | 'user'
  personId: string | null
  name: string | null
  color: string | null
  createdAt: string
}

export interface BasicUser {
  id: string
  username: string
  role: 'admin' | 'editor' | 'user'
  name: string | null
  color: string | null
}

export interface Group {
  id: string
  name: string
  ownerId: string | null
  createdAt: string
  memberCount: number
}

export interface GroupMember {
  id: string
  userId: string
  username: string
  role: 'admin' | 'editor' | 'user'
  createdAt: string
}

export interface EventUserShare {
  id: string
  level: 'view' | 'edit'
  createdAt: string
  userId: string
  username: string
  name: string | null
  color: string | null
}

export interface EventGroupShare {
  id: string
  level: 'view' | 'edit'
  createdAt: string
  groupId: string
  groupName: string
}

export interface EventShares {
  users: EventUserShare[]
  groups: EventGroupShare[]
}

export interface EventInvite {
  id: string
  eventId: string
  token: string
  level: 'view' | 'edit'
  createdBy: string | null
  createdAt: string
  expiresAt: string | null
}

export interface InviteIntrospection {
  level: 'view' | 'edit'
  event: { id: string; slug: string | null; name: string; type: 'convention' | 'travel'; location: string | null }
}

export interface DetectedBooth {
  boothNr: string
  x: number
  y: number
  w: number
  h: number
}

export interface HallPlanImage {
  id: string
  path: string
  naturalWidth: number
  naturalHeight: number
  booths: DetectedBooth[]
}

export interface HallLayoutData {
  images: HallPlanImage[]
}

export interface Location {
  id: string
  eventId: string
  name: string
  type: 'hall' | 'city' | 'country' | 'area' | 'district'
  floorPlanImage: string | null
  layoutData: string | null
  notes: string | null
  dateFrom: string | null
  dateTo: string | null
  transport?: string | null
  accommodation?: string | null
  latitude?: number | null
  longitude?: number | null
  createdAt: string
  booths?: Booth[]
  // Travel-mode receipts that span multiple shops within this location.
  receipts?: LocationReceipt[]
  // Travel-planner entries (activities / tickets / to-dos / day-schedule /
  // shopping wishlist) for this city.
  itinerary?: ItineraryItem[]
}

export type ItineraryKind = 'activity' | 'ticket' | 'food' | 'transport' | 'shopping' | 'note'
export interface ItineraryAttachment {
  id: string
  itemId: string
  path: string
  name: string
  sortOrder: number
  createdAt: string
}
// A person assigned to an itinerary entry. `personId` set = a known Person
// (name/color resolved server-side); `personId` null = a free-text name.
export interface ItineraryAssignee {
  id: string
  personId: string | null
  name: string
  color: string | null
}
export interface ItineraryItem {
  id: string
  eventId: string
  locationId: string
  kind: ItineraryKind
  title: string
  date: string | null
  time: string | null
  // Structured transport legs (kind='transport'): time = departure, endTime = arrival.
  fromLoc?: string | null
  toLoc?: string | null
  endTime?: string | null
  done: boolean
  price: number | null
  currency: string
  url: string | null
  attachmentPath: string | null
  attachmentName: string | null
  attachments?: ItineraryAttachment[]
  assignees?: ItineraryAssignee[]
  notes: string | null
  sortOrder: number
  createdAt: string
}

// City-wide receipt: one image, products checked off come from any booth
// under the same location. Per-person marks still live on `products.marks`.
export interface LocationReceipt {
  id: string
  locationId: string
  filename: string
  originalName: string
  path: string
  displayMode: 'full' | 'split'
  splitCount: number
  sortOrder: number
  customName: string | null
  latitude: number | null
  longitude: number | null
  // Person who paid the bill. Settlement math: everyone else with assigned
  // items owes the payer for their share.
  paidByPersonId: string | null
  createdAt: string
  // Ad-hoc items added directly to the receipt (not tied to any booth product).
  items?: LocationReceiptItem[]
}

// Receipt-only item (e.g. tip, cover charge, side purchase from a vendor not
// in the trip plan). Per-person claims live in `marks`.
export interface LocationReceiptItem {
  id: string
  receiptId: string
  name: string
  price: number | null
  currency: string
  sortOrder: number
  // When true, settlement math splits `price × sum(per-person quantities)`
  // equally among the persons who claimed the item (group-shared item).
  // Default false: each marker owes the full price × their own quantity.
  splitAmongMarked: boolean
  createdAt: string
  marks: ReceiptItemMark[]
}

export interface ReceiptItemMark {
  personId: string
  quantity: number
}

export interface Booth {
  id: string
  slug: string | null
  locationId: string
  name: string
  boothNr: string | null
  hallNr: string | null
  mapX: number | null
  mapY: number | null
  mapW: number | null
  mapH: number | null
  website: string | null
  notes: string | null
  shopCategory: string | null
  personId: string | null
  // Optional booth icon (`/uploads/icon-…` for local upload, or `http(s)://…`
  // for an external URL). Rendered as a small avatar on the dashboard tile
  // and next to the title on the booth detail header.
  iconPath: string | null
  createdAt: string
  products?: Product[]
  images?: CatalogImage[]
  discounts?: BoothDiscount[]
  // Server-stamped per-viewer flag — true when the viewer can edit THIS
  // booth (event-edit OR direct booth-edit-share). Pages should prefer
  // this over `authStore.isEditing` so booth-share users with role='user'
  // still see edit affordances on the booths they're shared on.
  canEdit?: boolean
  // Booth intel: fandom tags, planned visit day (ISO date) and the live
  // group-shared status (null = nobody has reported anything).
  tags?: string[] | null
  visitDay?: string | null
  status?: BoothLiveStatus | null
}

export type BoothStatusKind = 'open' | 'closed' | 'sold_out' | 'restock'

export interface BoothLiveStatus {
  boothId: string
  status: BoothStatusKind
  note: string | null
  restockAt: string | null
  updatedByPersonId: string | null
  updatedByName: string | null
  updatedByColor: string | null
  updatedAt: string
}

export interface CatalogImage {
  id: string
  boothId: string
  filename: string
  originalName: string
  path: string
  displayMode: 'full' | 'split'
  splitCount: number
  sortOrder: number
  customName: string | null
  imageType: 'catalog' | 'article' | 'receipt'
  personId: string | null
  parentId: string | null
  latitude: number | null
  longitude: number | null
  // Page prices ("A3/A4/A6 | 20/15/6€"). The event GET sends the raw JSON text,
  // the image PUT the parsed array — read it through pagePrices() in components/catalog/shared.ts.
  priceList?: Array<{ size: string; price: number; currency: string }> | string | null
  createdAt: string
}

export interface Product {
  id: string
  boothId: string
  catalogImageId: string | null
  personId: string | null
  ownerId: string | null
  name: string
  description: string | null
  price: number | null
  currency: string
  quantity: number
  size: string | null
  category: string | null
  // Server substitutes these to reflect the REQUESTING USER's per-person mark.
  // (The legacy DB columns now act as ANY-person aggregates internally, but
  // this is the per-viewer perspective the API exposes.)
  isPurchased: boolean
  isPlanned: boolean
  priority: number
  notes: string | null
  website: string | null
  regionX: number | null
  regionY: number | null
  regionW: number | null
  regionH: number | null
  // When true, on receipts that include this product the settlement math
  // splits `price × sum(per-person quantities)` equally among all persons
  // who marked it purchased — for items the group is sharing.
  splitAmongMarked: boolean
  createdAt: string
  updatedAt: string
  // All per-person marks on this product. Includes the requesting user's own
  // mark too, so UIs that want "everyone except me" must filter on personId.
  marks?: ProductMark[]
}

export interface BoothPreset {
  id: string
  boothId: string
  label: string
  price: number
  currency: string
  createdAt: string
}

// ── Pure helpers (no store state) ─────────────────────────────────────────
// Exposed as store methods below too, so component ports map 1:1 onto the
// old Pinia API (`store.isPlannedFor(...)`, `store.matchingQty(...)`, …).

export type DiscountUnit = { price: number; currency: string; size: string | null; category: string | null }

export type ReceiptDebt = { debtorPersonId: string; creditorPersonId: string; byCurrency: Record<string, number> }

export type EventSettlement = {
  debtorPersonId: string
  creditorPersonId: string
  converted: number | null
  target: string
  partial: boolean
  byCurrency: Record<string, number>
}

// Per-person mark accessors. If `personId` is null/undefined, we treat it
// as "anyone has it marked" (the union across all persons).
function isPlannedFor(p: Product, personId?: string | null): boolean {
  const marks = p.marks ?? []
  if (!personId) return marks.some(m => m.isPlanned)
  return marks.some(m => m.personId === personId && m.isPlanned)
}
function isPurchasedFor(p: Product, personId?: string | null): boolean {
  const marks = p.marks ?? []
  if (!personId) return marks.some(m => m.isPurchased)
  return marks.some(m => m.personId === personId && m.isPurchased)
}

// For a product, return how many MATCHING units the relevant person(s) have
// committed to. With a `personId` it's that person's mark quantity (0 if
// they didn't mark). Without one, it sums across every person who marked
// the product — that's what the booth header / unfiltered totals show.
function matchingQty(p: Product, personId: string | null | undefined, pick: 'planned' | 'purchased'): number {
  const marks = p.marks ?? []
  const matches = (m: ProductMark) => pick === 'planned'
    ? (m.isPlanned || m.isPurchased)
    : m.isPurchased
  if (personId) {
    const mine = marks.find(m => m.personId === personId)
    return mine && matches(mine) ? Math.max(1, mine.quantity ?? 1) : 0
  }
  return marks.reduce((sum, m) => sum + (matches(m) ? Math.max(1, m.quantity ?? 1) : 0), 0)
}

// Internal: collect priced units for a booth that belong to the given
// person under the given filter. Each unit becomes one entry the discount
// engine can group into BOGO/bundle batches.
function unitsForBooth(
  booth: Booth,
  personId: string | null | undefined,
  pick: 'planned' | 'purchased',
): DiscountUnit[] {
  const images = booth.images ?? []
  const out: DiscountUnit[] = []
  for (const p of (booth.products ?? [])) {
    if (!p.price) continue
    // Article gallery: only the WINNING source per person counts. With
    // `personId` it's that person's winner; without, we still cap to a
    // single winning product per article (the first to qualify) to avoid
    // counting every catalogue source for the same article.
    const img = images.find(i => i.id === p.catalogImageId)
    if (img?.imageType === 'article') {
      const articleProducts = (booth.products ?? []).filter(q => q.catalogImageId === img.id && q.price)
      const winner = pick === 'planned'
        ? (articleProducts.find(q => isPlannedFor(q, personId)) ?? articleProducts.find(q => isPurchasedFor(q, personId)))
        : articleProducts.find(q => isPurchasedFor(q, personId))
      if (winner?.id !== p.id) continue
    }
    const qty = matchingQty(p, personId, pick)
    for (let i = 0; i < qty; i++) {
      out.push({ price: p.price, currency: p.currency || 'EUR', size: p.size, category: p.category })
    }
  }
  return out
}

// ── Discount engine ───────────────────────────────────────────────────
// Given a set of products considered "in play" for a person (e.g. planned
// or purchased), figure out how much each booth's discounts save. Returns
// savings keyed by currency.
//
// Two discount shapes (per discount.type):
//
//   'buy_get_free':
//     1. Filter units matching the scope AND with price > 0
//     2. Group by currency (each currency gets its own batches — you can't
//        mix EUR and USD into one discount group)
//     3. Sort descending. For every batch of `triggerQty`, the cheapest
//        `freeQty` items in that batch (end of the sorted-desc slice) are
//        free — sum their prices into savings for that currency.
//
//   'bundle':
//     1. Filter units matching the scope AND priced in `bundleCurrency`
//     2. Sort descending. For every batch of `triggerQty`, savings =
//        max(0, sum(batch) - bundlePrice). Never penalise: if the bundle
//        price is HIGHER than the cheapest possible batch, the user simply
//        doesn't take the bundle and we report 0 savings for that batch.
function applyBoothDiscounts(
  units: DiscountUnit[],
  discounts: BoothDiscount[],
): Record<string, number> {
  const savings: Record<string, number> = {}
  for (const d of discounts) {
    const matchingUnits = units.filter(u => {
      if (!u.price || u.price <= 0) return false
      return d.scopeType === 'size' ? u.size === d.scopeValue : u.category === d.scopeValue
    })
    if (d.type === 'bundle') {
      if (d.bundlePrice == null || !d.bundleCurrency) continue
      const cur = d.bundleCurrency
      const prices = matchingUnits.filter(u => u.currency === cur).map(u => u.price)
      prices.sort((a, b) => b - a)
      const batches = Math.floor(prices.length / d.triggerQty)
      for (let i = 0; i < batches; i++) {
        const slice = prices.slice(i * d.triggerQty, (i + 1) * d.triggerQty)
        const sum = slice.reduce((a, b) => a + b, 0)
        const save = sum - d.bundlePrice
        if (save > 0) savings[cur] = (savings[cur] ?? 0) + save
      }
    } else {
      // buy_get_free. Server validates `1 ≤ freeQty < triggerQty`, but
      // guard defensively in case a corrupt/legacy row slips through —
      // otherwise a negative index would yield NaN savings.
      if (!d.freeQty || d.freeQty < 1 || d.freeQty >= d.triggerQty) continue
      const byCurrency = new Map<string, number[]>()
      for (const u of matchingUnits) {
        if (!byCurrency.has(u.currency)) byCurrency.set(u.currency, [])
        byCurrency.get(u.currency)!.push(u.price)
      }
      for (const [cur, prices] of byCurrency) {
        prices.sort((a, b) => b - a)
        const batches = Math.floor(prices.length / d.triggerQty)
        for (let i = 0; i < batches; i++) {
          const batchEnd = (i + 1) * d.triggerQty
          for (let j = 0; j < d.freeQty; j++) {
            const idx = batchEnd - 1 - j
            const price = prices[idx]
            if (typeof price !== 'number') continue
            savings[cur] = (savings[cur] ?? 0) + price
          }
        }
      }
    }
  }
  return savings
}

function addInto(target: Record<string, number>, source: Record<string, number>) {
  for (const [k, v] of Object.entries(source)) target[k] = (target[k] ?? 0) + v
}

// ── Settlement math ───────────────────────────────────────────────────
// A "settlement entry" is one debtor owing one creditor a per-currency map.
// Per-receipt computation: walk every booth product + every receipt-only
// item; for each non-payer person who marked it purchased (with quantity),
// add `price × qty` to that person's debt to the payer. Items in the
// payer's own column are skipped (the payer can't owe themselves).
//
// Returns ONE entry per debtor (the creditor is the receipt's payer).
// Receipts with no `paidByPersonId` are skipped entirely (we don't know
// who to credit). Item rows with no price contribute nothing.
// Booth products aren't linked to a specific receipt — every receipt in a city
// lists all of the city's products. To avoid charging the same purchase once
// per receipt (and to several payers), products are settled on the city's
// FIRST paid receipt only (by sortOrder, then createdAt). Receipt-only items
// always belong to their own receipt.
export function productReceiptId(location: Location): string | null {
  const paid = (location.receipts ?? []).filter(r => r.paidByPersonId)
  if (!paid.length) return null
  return [...paid].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))[0]!.id
}

function perReceiptDebts(receipt: LocationReceipt, location: Location): ReceiptDebt[] {
  const payer = receipt.paidByPersonId
  if (!payer) return []
  const includeProducts = productReceiptId(location) === receipt.id

  // Aggregate by debtor → currency → amount.
  const byDebtor = new Map<string, Record<string, number>>()
  const add = (debtor: string, currency: string, amount: number) => {
    if (debtor === payer || amount <= 0) return
    const row = byDebtor.get(debtor) ?? {}
    row[currency] = (row[currency] ?? 0) + amount
    byDebtor.set(debtor, row)
  }

  // Booth products under this location: count purchased marks.
  // When `splitAmongMarked` is set, the price is divided EQUALLY across
  // every marker — `price / N`. Per-person quantity is intentionally
  // ignored in split mode (a "group pizza" splits by headcount, not by
  // how hungry each person is). Default behaviour (split off) charges
  // each marker `price × their own quantity` — same as before.
  //
  // To split a multi-unit line (e.g. 2 tickets at €50 split among 3
  // people), enter the line at its TOTAL price (€100) and split — don't
  // try to encode it via per-person quantities.
  for (const booth of includeProducts ? (location.booths ?? []) : []) {
    for (const p of booth.products ?? []) {
      if (p.price == null || p.price <= 0) continue
      // Marks with their own payer ("bought for you") settle via markDebts().
      const purchasedMarks = (p.marks ?? []).filter(m => m.isPurchased && !m.paidByPersonId)
      if (!purchasedMarks.length) continue
      if (p.splitAmongMarked && purchasedMarks.length > 1) {
        const perPerson = p.price / purchasedMarks.length
        for (const m of purchasedMarks) add(m.personId, p.currency, perPerson)
      } else {
        for (const m of purchasedMarks) {
          add(m.personId, p.currency, p.price * (m.quantity ?? 1))
        }
      }
    }
  }

  // Receipt-only items: every mark is a claim (no purchased flag).
  for (const item of receipt.items ?? []) {
    if (item.price == null || item.price <= 0) continue
    const marks = item.marks ?? []
    if (!marks.length) continue
    if (item.splitAmongMarked && marks.length > 1) {
      const perPerson = item.price / marks.length
      for (const m of marks) add(m.personId, item.currency, perPerson)
    } else {
      for (const m of marks) {
        add(m.personId, item.currency, item.price * (m.quantity ?? 1))
      }
    }
  }

  const out: ReceiptDebt[] = []
  for (const [debtor, byCurrency] of byDebtor) {
    // Drop empty maps that might appear if every row was zero/skipped.
    if (Object.values(byCurrency).every(v => Math.abs(v) < 0.005)) continue
    out.push({ debtorPersonId: debtor, creditorPersonId: payer, byCurrency })
  }
  return out
}

// "Bought for you" debts, for ALL event types: every purchased mark whose
// `paidByPersonId` is someone else → the marker owes the payer price × qty in
// the product's currency. `date` (YYYY-MM-DD) is the mark's last change, used
// for the historical FX rate (falls back to today).
export type MarkDebt = { debtorPersonId: string; creditorPersonId: string; currency: string; amount: number; date: string }
export function markDebts(ev: Event | null): MarkDebt[] {
  const out: MarkDebt[] = []
  const today = new Date().toISOString().slice(0, 10)
  for (const loc of ev?.locations ?? []) {
    for (const booth of loc.booths ?? []) {
      for (const p of booth.products ?? []) {
        if (p.price == null || p.price <= 0) continue
        for (const m of p.marks ?? []) {
          if (!m.isPurchased || !m.paidByPersonId || m.paidByPersonId === m.personId) continue
          out.push({
            debtorPersonId: m.personId,
            creditorPersonId: m.paidByPersonId,
            currency: p.currency || 'EUR',
            amount: p.price * Math.max(1, m.quantity ?? 1),
            date: m.updatedAt ? m.updatedAt.slice(0, 10) : today,
          })
        }
      }
    }
  }
  return out
}

// ── Tree walkers (work on plain state AND immer drafts) ──────────────────
function findBooth(ev: Event | null, boothId: string | undefined): Booth | undefined {
  for (const loc of ev?.locations ?? []) {
    const b = loc.booths?.find(x => x.id === boothId)
    if (b) return b
  }
  return undefined
}
function findReceipt(ev: Event | null, receiptId: string): LocationReceipt | undefined {
  if (!ev?.locations) return undefined
  for (const loc of ev.locations) {
    const r = loc.receipts?.find(x => x.id === receiptId)
    if (r) return r
  }
  return undefined
}
function itineraryItemById(ev: Event | null, itemId: string): ItineraryItem | undefined {
  const loc = ev?.locations?.find(l => (l.itinerary ?? []).some(i => i.id === itemId))
  return loc?.itinerary?.find(i => i.id === itemId)
}

export type MarkResponse = { productId: string; marks: ProductMark[]; aggregate: { isPlanned: boolean; isPurchased: boolean } }

export interface EventsState {
  events: Event[]
  currentEvent: Event | null
  loading: boolean

  fetchEvents: () => Promise<void>
  fetchEvent: (id: string) => Promise<void>
  /** Background refresh for live updates: no loading flag, drops the result if local state changed meanwhile. */
  refreshEvent: (id: string) => Promise<void>
  setBoothStatus: (boothId: string, data: { status: BoothStatusKind; note?: string | null; restockAt?: string | null }) => Promise<BoothLiveStatus>
  clearBoothStatus: (boothId: string) => Promise<void>
  createEvent: (data: Partial<Event>) => Promise<Event>
  updateEvent: (id: string, data: Partial<Event>) => Promise<Event>
  deleteEvent: (id: string) => Promise<void>

  createLocation: (data: Partial<Location>) => Promise<Location>
  updateLocation: (id: string, data: Partial<Location>) => Promise<Location>
  deleteLocation: (id: string) => Promise<void>

  createItineraryItem: (data: Partial<ItineraryItem> & { locationId: string; title: string }) => Promise<ItineraryItem>
  updateItineraryItem: (id: string, data: Partial<ItineraryItem>) => Promise<ItineraryItem>
  deleteItineraryItem: (id: string) => Promise<void>
  uploadItineraryAttachments: (itemId: string, files: File[]) => Promise<ItineraryAttachment[]>
  deleteItineraryAttachment: (itemId: string, attachmentId: string) => Promise<void>
  addItineraryPerson: (itemId: string, data: { personId?: string | null; name?: string | null }) => Promise<ItineraryAssignee>
  removeItineraryPerson: (itemId: string, assignId: string) => Promise<void>
  geocodeLocation: (id: string) => Promise<{ id: string; latitude: number; longitude: number }>

  createBooth: (data: Partial<Booth>) => Promise<Booth>
  updateBooth: (id: string, data: Partial<Booth>) => Promise<Booth>
  deleteBooth: (id: string, locationId: string) => Promise<void>
  uploadBoothIcon: (id: string, file: File) => Promise<{ iconPath: string }>

  reorderLocations: (eventIdOrSlug: string, orderedIds: string[]) => Promise<void>
  reorderBooths: (eventIdOrSlug: string, groups: Array<{ locationId: string; boothIds: string[] }>) => Promise<void>
  reorderImages: (boothId: string, orderedIds: string[], eventIdOrSlug?: string) => Promise<void>

  createProduct: (data: Partial<Product>) => Promise<Product>
  updateProduct: (id: string, data: Partial<Product>) => Promise<Product>
  deleteProduct: (id: string) => Promise<void>

  setMark: (productId: string, flags: MarkFlags) => Promise<MarkResponse>
  togglePurchased: (product: Product) => Promise<MarkResponse>
  myMark: (p: Product) => ProductMark | null
  myQty: (p: Product) => number
  matchingQty: (p: Product, personId: string | null | undefined, pick: 'planned' | 'purchased') => number
  isPlannedFor: (p: Product, personId?: string | null) => boolean
  isPurchasedFor: (p: Product, personId?: string | null) => boolean
  unitsForBooth: (booth: Booth, personId: string | null | undefined, pick: 'planned' | 'purchased') => DiscountUnit[]
  applyBoothDiscounts: (units: DiscountUnit[], discounts: BoothDiscount[]) => Record<string, number>

  createDiscount: (boothId: string, data: Omit<BoothDiscount, 'id' | 'boothId' | 'createdAt'>) => Promise<BoothDiscount>
  updateDiscount: (id: string, data: Partial<BoothDiscount>) => Promise<BoothDiscount>
  deleteDiscount: (id: string) => Promise<void>
  getDiscountSavingsByCurrency: (personId?: string | null) => Record<string, number>
  getBoothSavingsByCurrency: (boothId: string, personId?: string | null) => Record<string, number>
  getBoothPlannedByCurrency: (boothId: string, personId?: string | null) => Record<string, number>
  getBoothPaidByCurrency: (boothId: string, personId?: string | null) => Record<string, number>
  getBoothBuyEverythingByCurrency: (boothId: string) => Record<string, number>

  updateImage: (id: string, data: Partial<CatalogImage>) => Promise<CatalogImage>
  deleteImage: (id: string, boothId: string) => Promise<void>
  uploadSubImage: (boothId: string, parentId: string, file: File, personId?: string) => Promise<CatalogImage>
  createImageFromUrl: (data: {
    boothId: string
    url: string
    customName?: string
    imageType?: 'catalog' | 'article' | 'receipt'
    displayMode?: 'full' | 'split'
    splitCount?: number
    personId?: string
    parentId?: string
  }) => Promise<CatalogImage>
  replaceImage: (id: string, boothId: string, file: File) => Promise<CatalogImage>
  moveImage: (id: string, fromBoothId: string, toBoothId: string) => Promise<void>

  addEventParticipant: (eventId: string, personId: string) => Promise<void>
  removeEventParticipant: (eventId: string, personId: string) => Promise<void>

  uploadLocationReceipt: (data: {
    locationId: string
    file: File
    customName?: string
    displayMode?: 'full' | 'split'
    splitCount?: number
    latitude?: number | null
    longitude?: number | null
  }) => Promise<LocationReceipt>
  updateLocationReceipt: (id: string, data: Partial<LocationReceipt>) => Promise<LocationReceipt>
  deleteLocationReceipt: (id: string, locationId: string) => Promise<void>
  addReceiptItem: (receiptId: string, data: { name: string; price?: number | null; currency?: string; splitAmongMarked?: boolean }) => Promise<Omit<LocationReceiptItem, 'marks'>>
  updateReceiptItem: (itemId: string, data: { name?: string; price?: number | null; currency?: string; splitAmongMarked?: boolean }) => Promise<Omit<LocationReceiptItem, 'marks'> | undefined>
  deleteReceiptItem: (itemId: string) => Promise<void>
  setReceiptItemMark: (itemId: string, personId: string, quantity: number) => Promise<{ itemId: string; marks: ReceiptItemMark[] } | undefined>
  perReceiptDebts: (receipt: LocationReceipt, location: Location) => ReceiptDebt[]
  eventSettlements: () => EventSettlement[]

  getItemStats: (personId?: string | null) => { total: number; purchased: number }
  getPlannedCostByCurrency: (personId?: string | null) => Record<string, number>
  getPaidCostByCurrency: (personId?: string | null) => Record<string, number>

  fetchUsers: () => Promise<BasicUser[]>
  fetchEventShares: (eventIdOrSlug: string) => Promise<EventShares>
  shareEventWithUser: (eventIdOrSlug: string, userId: string, level: 'view' | 'edit') => Promise<unknown>
  shareEventWithGroup: (eventIdOrSlug: string, groupId: string, level: 'view' | 'edit') => Promise<unknown>
  removeShare: (eventIdOrSlug: string, shareId: string) => Promise<unknown>
  fetchBoothShares: (boothId: string) => Promise<BoothShares>
  shareBoothWithUser: (boothId: string, userId: string, level?: 'view' | 'edit') => Promise<unknown>
  shareBoothWithGroup: (boothId: string, groupId: string, level?: 'view' | 'edit') => Promise<unknown>
  removeBoothShare: (boothId: string, shareId: string) => Promise<unknown>
  fetchBoothInvites: (boothId: string) => Promise<BoothInvite[]>
  createBoothInvite: (boothId: string, level: 'view' | 'edit', expiresInHours?: number) => Promise<BoothInvite>
  revokeBoothInvite: (boothId: string, inviteId: string) => Promise<unknown>
  introspectBoothInvite: (token: string) => Promise<BoothInviteIntrospection>
  acceptBoothInvite: (token: string, body?: { username: string; password: string }) => Promise<{ boothId: string; boothSlug: string | null; eventId: string | null; level: 'view' | 'edit' }>
  fetchEventInvites: (eventIdOrSlug: string) => Promise<EventInvite[]>
  createInvite: (eventIdOrSlug: string, level: 'view' | 'edit', expiresInHours?: number) => Promise<EventInvite>
  revokeInvite: (eventIdOrSlug: string, inviteId: string) => Promise<unknown>
  introspectInvite: (token: string) => Promise<InviteIntrospection>
  acceptInvite: (token: string, body?: { username?: string; password?: string }) => Promise<{ eventId: string; level: 'view' | 'edit'; user: BasicUser }>
  fetchGroups: () => Promise<Group[]>
  createGroup: (name: string) => Promise<Group>
  updateGroup: (id: string, name: string) => Promise<Group>
  deleteGroup: (id: string) => Promise<unknown>
  fetchGroupMembers: (groupId: string) => Promise<GroupMember[]>
  addGroupMember: (groupId: string, userId: string) => Promise<unknown>
  removeGroupMember: (groupId: string, memberId: string) => Promise<unknown>
  fetchAdminUsers: () => Promise<AdminUser[]>
  createAdminUser: (data: { username: string; password: string; role?: 'admin' | 'editor' | 'user' }) => Promise<AdminUser>
  updateAdminUser: (id: string, data: { role?: 'admin' | 'editor' | 'user'; password?: string; color?: string; name?: string }) => Promise<unknown>
  deleteAdminUser: (id: string) => Promise<unknown>
}

export const useEventsStore = create<EventsState>()(immer((set, get) => ({
  events: [],
  currentEvent: null,
  loading: false,

  // No SSR cookie forwarding needed anymore: all event fetching happens
  // client-side, so the browser sends the session cookie itself and
  // `viewerPersonId` / per-person `isPurchased` resolve correctly.
  fetchEvents: async () => {
    set(s => { s.loading = true })
    try {
      const events = await api<Event[]>('/api/events')
      set(s => { s.events = events })
    } finally {
      set(s => { s.loading = false })
    }
  },

  fetchEvent: async (id) => {
    set(s => { s.loading = true })
    try {
      const ev = await api<Event>(`/api/events/${id}`)
      set(s => {
        s.currentEvent = ev
        // Marks made offline and not yet synced: keep showing them (the response may be a cached copy).
        for (const m of pendingMarks()) applyLocalMark(s.currentEvent as Event, m.productId, m.flags)
      })
    } finally {
      set(s => { s.loading = false })
    }
  },

  refreshEvent: async (id) => {
    const before = get().currentEvent
    if (!before || (before.id !== id && before.slug !== id)) return
    const ev = await api<Event>(`/api/events/${id}`)
    // Any local change while the request was in flight (optimistic mark, edit, …)
    // produces a new currentEvent reference — keep it and let the next tick catch up.
    if (get().currentEvent !== before) return
    set(s => {
      s.currentEvent = ev
      for (const m of pendingMarks()) applyLocalMark(s.currentEvent as Event, m.productId, m.flags)
    })
  },

  setBoothStatus: async (boothId, data) => {
    const status = await api<BoothLiveStatus>(`/api/booths/${boothId}/status`, { method: 'PUT', body: data })
    set(s => {
      for (const loc of s.currentEvent?.locations ?? []) {
        const b = loc.booths?.find(x => x.id === boothId)
        if (b) b.status = status
      }
    })
    return status
  },

  clearBoothStatus: async (boothId) => {
    await api(`/api/booths/${boothId}/status`, { method: 'DELETE' })
    set(s => {
      for (const loc of s.currentEvent?.locations ?? []) {
        const b = loc.booths?.find(x => x.id === boothId)
        if (b) b.status = null
      }
    })
  },

  createEvent: async (data) => {
    const created = await api<Event>('/api/events', { method: 'POST', body: data })
    set(s => { s.events.push(created) })
    return created
  },

  updateEvent: async (id, data) => {
    const updated = await api<Event>(`/api/events/${id}`, { method: 'PUT', body: data })
    set(s => {
      const idx = s.events.findIndex(e => e.id === id)
      if (idx !== -1) s.events[idx] = updated
      if (s.currentEvent?.id === id) s.currentEvent = { ...s.currentEvent, ...updated }
    })
    return updated
  },

  deleteEvent: async (id) => {
    await api(`/api/events/${id}`, { method: 'DELETE' })
    set(s => {
      s.events = s.events.filter(e => e.id !== id)
      if (s.currentEvent?.id === id) s.currentEvent = null
    })
  },

  createLocation: async (data) => {
    const created = await api<Location>('/api/locations', { method: 'POST', body: data })
    set(s => {
      if (s.currentEvent) {
        s.currentEvent.locations = [...(s.currentEvent.locations ?? []), { ...created, booths: [] }]
      }
    })
    return created
  },

  updateLocation: async (id, data) => {
    const updated = await api<Location>(`/api/locations/${id}`, { method: 'PUT', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        const idx = s.currentEvent.locations.findIndex(l => l.id === id)
        if (idx !== -1) s.currentEvent.locations[idx] = { ...s.currentEvent.locations[idx]!, ...updated }
      }
    })
    return updated
  },

  // ── Travel-planner itinerary items ──────────────────────────────────
  createItineraryItem: async (data) => {
    const created = await api<ItineraryItem>('/api/itinerary', { method: 'POST', body: data })
    set(s => {
      const loc = s.currentEvent?.locations?.find(l => l.id === data.locationId)
      if (loc) loc.itinerary = [...(loc.itinerary ?? []), created]
    })
    return created
  },
  updateItineraryItem: async (id, data) => {
    const updated = await api<ItineraryItem>(`/api/itinerary/${id}`, { method: 'PUT', body: data })
    set(s => {
      const loc = s.currentEvent?.locations?.find(l => (l.itinerary ?? []).some(i => i.id === id))
      if (loc?.itinerary) {
        const idx = loc.itinerary.findIndex(i => i.id === id)
        if (idx !== -1) loc.itinerary[idx] = { ...loc.itinerary[idx]!, ...updated }
      }
    })
    return updated
  },
  deleteItineraryItem: async (id) => {
    await api(`/api/itinerary/${id}`, { method: 'DELETE' })
    set(s => {
      const loc = s.currentEvent?.locations?.find(l => (l.itinerary ?? []).some(i => i.id === id))
      if (loc?.itinerary) loc.itinerary = loc.itinerary.filter(i => i.id !== id)
    })
  },
  uploadItineraryAttachments: async (itemId, files) => {
    const fd = new FormData()
    fd.append('itemId', itemId)
    for (const f of files) fd.append('file', f)
    const list = await api<ItineraryAttachment[]>('/api/upload/itinerary-attachment', { method: 'POST', body: fd })
    set(s => {
      const it = itineraryItemById(s.currentEvent, itemId)
      if (it) it.attachments = list
    })
    return list
  },
  deleteItineraryAttachment: async (itemId, attachmentId) => {
    await api(`/api/itinerary/attachments/${attachmentId}`, { method: 'DELETE' })
    set(s => {
      const it = itineraryItemById(s.currentEvent, itemId)
      if (it?.attachments) it.attachments = it.attachments.filter(a => a.id !== attachmentId)
    })
  },
  addItineraryPerson: async (itemId, data) => {
    const created = await api<ItineraryAssignee>(`/api/itinerary/${itemId}/persons`, { method: 'POST', body: data })
    set(s => {
      const it = itineraryItemById(s.currentEvent, itemId)
      if (it) {
        const list = it.assignees ?? []
        if (!list.some(a => a.id === created.id)) it.assignees = [...list, created]
      }
    })
    return created
  },
  removeItineraryPerson: async (itemId, assignId) => {
    await api(`/api/itinerary/persons/${assignId}`, { method: 'DELETE' })
    set(s => {
      const it = itineraryItemById(s.currentEvent, itemId)
      if (it?.assignees) it.assignees = it.assignees.filter(a => a.id !== assignId)
    })
  },
  geocodeLocation: async (id) => {
    const res = await api<{ id: string; latitude: number; longitude: number }>(`/api/locations/${id}/geocode`, { method: 'POST' })
    set(s => {
      const loc = s.currentEvent?.locations?.find(l => l.id === id)
      if (loc) { loc.latitude = res.latitude; loc.longitude = res.longitude }
    })
    return res
  },

  deleteLocation: async (id) => {
    await api(`/api/locations/${id}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent?.locations) {
        s.currentEvent.locations = s.currentEvent.locations.filter(l => l.id !== id)
      }
    })
  },

  createBooth: async (data) => {
    const created = await api<Booth>('/api/booths', { method: 'POST', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        const loc = s.currentEvent.locations.find(l => l.id === data.locationId)
        if (loc) loc.booths = [...(loc.booths ?? []), { ...created, products: [], images: [] }]
      }
    })
    return created
  },

  updateBooth: async (id, data) => {
    const updated = await api<Booth>(`/api/booths/${id}`, { method: 'PUT', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const idx = loc.booths?.findIndex(b => b.id === id) ?? -1
          if (idx !== -1 && loc.booths) loc.booths[idx] = { ...loc.booths[idx]!, ...updated }
        }
      }
    })
    return updated
  },

  deleteBooth: async (id, locationId) => {
    await api(`/api/booths/${id}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent?.locations) {
        const loc = s.currentEvent.locations.find(l => l.id === locationId)
        if (loc) loc.booths = loc.booths?.filter(b => b.id !== id)
      }
    })
  },

  // Persist a drag-reordered list of locations. The CALLER must already have
  // applied the new order to the local store (in Vue the draggable's v-model
  // did this; in React do it via `useEventsStore.setState(draft => …)` before
  // calling), so this is fire-and-forget: on failure we refetch the event to
  // recover the canonical order.
  reorderLocations: async (eventIdOrSlug, orderedIds) => {
    try {
      await api(`/api/events/${eventIdOrSlug}/reorder-locations`, {
        method: 'POST',
        body: { ids: orderedIds },
      })
    } catch (e) {
      await get().fetchEvent(eventIdOrSlug)
      throw e
    }
  },

  // Same idea for booths (caller applies the local move first). Caller
  // assembles `groups` from the current event tree post-drag — supports both
  // within-list reorder and cross-list move in one shot.
  reorderBooths: async (eventIdOrSlug, groups) => {
    try {
      await api(`/api/events/${eventIdOrSlug}/reorder-booths`, {
        method: 'POST',
        body: { groups },
      })
    } catch (e) {
      await get().fetchEvent(eventIdOrSlug)
      throw e
    }
  },

  // Catalog-image reorder within a booth. Persists the order the user just
  // dragged into; updates the local `sortOrder` field on each image so
  // sorted-image views reflect it immediately. On failure we refetch
  // the current event to restore the canonical order.
  reorderImages: async (boothId, orderedIds, eventIdOrSlug) => {
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === boothId)
          if (!booth?.images) continue
          const orderMap = new Map(orderedIds.map((id, i) => [id, i]))
          for (const img of booth.images) {
            if (orderMap.has(img.id)) img.sortOrder = orderMap.get(img.id)!
          }
        }
      }
    })
    try {
      await api(`/api/booths/${boothId}/reorder-images`, {
        method: 'POST',
        body: { ids: orderedIds },
      })
    } catch (e) {
      if (eventIdOrSlug) await get().fetchEvent(eventIdOrSlug)
      throw e
    }
  },

  // Upload an icon image for a booth and stamp the returned URL on the local
  // booth row so the avatar reflects the change immediately. Callers may
  // also pass `iconPath` to `updateBooth` directly for external URLs.
  uploadBoothIcon: async (id, file) => {
    const fd = new FormData()
    fd.append('image', file)
    const res = await api<{ iconPath: string }>(`/api/booths/${id}/icon`, { method: 'POST', body: fd })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const idx = loc.booths?.findIndex(b => b.id === id) ?? -1
          if (idx !== -1 && loc.booths) loc.booths[idx] = { ...loc.booths[idx]!, iconPath: res.iconPath }
        }
      }
    })
    return res
  },

  createProduct: async (data) => {
    const created = await api<Product>('/api/products', { method: 'POST', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === data.boothId)
          if (booth) booth.products = [...(booth.products ?? []), created]
        }
      }
    })
    return created
  },

  updateProduct: async (id, data) => {
    const updated = await api<Product>(`/api/products/${id}`, { method: 'PUT', body: data })
    // The PUT returns the raw DB row, whose isPlanned/isPurchased are ANY-person
    // aggregates — keep the viewer-substituted flags we already have.
    const { isPlanned: _p, isPurchased: _b, ...rest } = updated
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          for (const booth of loc.booths ?? []) {
            const idx = booth.products?.findIndex(p => p.id === id) ?? -1
            if (idx !== -1 && booth.products) booth.products[idx] = { ...booth.products[idx]!, ...rest }
          }
        }
      }
    })
    return updated
  },

  deleteProduct: async (id) => {
    await api(`/api/products/${id}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          for (const booth of loc.booths ?? []) {
            booth.products = booth.products?.filter(p => p.id !== id)
          }
        }
      }
    })
  },

  // ── Per-person marks ──────────────────────────────────────────────────
  // Set or update the requesting user's planned/purchased flags on a product.
  // Pass `personId` to mark FOR ANOTHER person (only allowed if you have edit
  // access to the event; otherwise the server 403s). `quantity` is the
  // per-person count (defaults to 1 server-side when omitted on first mark;
  // preserved on subsequent updates unless explicitly overridden).
  setMark: async (productId, inFlags) => {
    // Ticking Bought where the viewer is the one paying (own mark, or "paid by
    // me" for someone else) picks this device's last-used payment method, so
    // every Bought checkbox in the app records a method without extra taps.
    let flags = inFlags
    const viewerPid = get().currentEvent?.viewerPersonId ?? null
    if (flags.isPurchased === true && flags.paymentMethod === undefined && viewerPid) {
      const payer = flags.paidByPersonId ?? (!flags.personId || flags.personId === viewerPid ? viewerPid : null)
      if (payer === viewerPid) flags = { ...flags, paymentMethod: lastPaymentMethod() }
    }
    let res: MarkResponse
    try {
      res = await api<MarkResponse>(
        `/api/products/${productId}/marks`,
        { method: 'POST', body: flags },
      )
    } catch (e) {
      if (!isNetworkError(e)) throw e
      // No connection (convention hall): remember it, show it now, sync later.
      enqueueMark(productId, flags)
      let marks: ProductMark[] = []
      set(s => {
        if (!s.currentEvent) return
        applyLocalMark(s.currentEvent as Event, productId, flags)
        for (const loc of s.currentEvent.locations ?? []) for (const b of loc.booths ?? []) {
          const p = b.products?.find(x => x.id === productId)
          if (p) marks = (p.marks ?? []).map(m => ({ ...m }))
        }
      })
      return { productId, marks, aggregate: { isPlanned: marks.some(m => m.isPlanned), isPurchased: marks.some(m => m.isPurchased) } }
    }
    set(s => {
      if (!s.currentEvent?.locations) return
      // Derive the viewer's `isPlanned`/`isPurchased` from the FRESH server
      // response (`res.marks`) instead of trying to predict the delta from
      // `flags`. This is correct in both directions: marking for self (the
      // viewer's mark is in res.marks with the new state) AND marking for
      // someone else (viewer's mark in res.marks is unchanged but kept in
      // sync). Avoids stale-flag bugs when other-person marks arrive.
      const viewerPersonId = s.currentEvent.viewerPersonId ?? null
      for (const loc of s.currentEvent.locations) {
        for (const booth of loc.booths ?? []) {
          const idx = booth.products?.findIndex(p => p.id === productId) ?? -1
          if (idx === -1 || !booth.products) continue
          const myMarkAfter = viewerPersonId
            ? res.marks.find(m => m.personId === viewerPersonId)
            : undefined
          booth.products[idx] = {
            ...booth.products[idx]!,
            marks: res.marks,
            isPlanned: myMarkAfter?.isPlanned ?? false,
            isPurchased: myMarkAfter?.isPurchased ?? false,
          }
        }
      }
    })
    return res
  },

  // Toggles the requesting user's `isPurchased` mark. Replaces the older
  // single-aggregate flip — multiple people can each have their own state.
  togglePurchased: (product) => get().setMark(product.id, { isPurchased: !product.isPurchased }),

  // Returns the requesting viewer's own mark on a product, or null.
  myMark: (p) => {
    const pid = get().currentEvent?.viewerPersonId
    if (!pid) return null
    return (p.marks ?? []).find(m => m.personId === pid) ?? null
  },
  // Convenience: how many copies the viewer currently has marked (defaults
  // to 1 when there's a mark with no qty info; 0 if no mark at all).
  myQty: (p) => {
    const m = get().myMark(p)
    return m ? Math.max(1, m.quantity ?? 1) : 0
  },

  matchingQty,
  isPlannedFor,
  isPurchasedFor,
  unitsForBooth,
  applyBoothDiscounts,

  // ── Booth discounts ───────────────────────────────────────────────────
  createDiscount: async (boothId, data) => {
    const created = await api<BoothDiscount>(`/api/booths/${boothId}/discounts`, { method: 'POST', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === boothId)
          if (booth) booth.discounts = [...(booth.discounts ?? []), created]
        }
      }
    })
    return created
  },

  updateDiscount: async (id, data) => {
    const updated = await api<BoothDiscount>(`/api/discounts/${id}`, { method: 'PUT', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          for (const booth of loc.booths ?? []) {
            const idx = booth.discounts?.findIndex(d => d.id === id) ?? -1
            if (idx !== -1 && booth.discounts) booth.discounts[idx] = { ...booth.discounts[idx]!, ...updated }
          }
        }
      }
    })
    return updated
  },

  deleteDiscount: async (id) => {
    await api(`/api/discounts/${id}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          for (const booth of loc.booths ?? []) {
            booth.discounts = booth.discounts?.filter(d => d.id !== id)
          }
        }
      }
    })
  },

  updateImage: async (id, data) => {
    const updated = await api<CatalogImage>(`/api/images/${id}`, { method: 'PUT', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          for (const booth of loc.booths ?? []) {
            const idx = booth.images?.findIndex(i => i.id === id) ?? -1
            if (idx !== -1 && booth.images) booth.images[idx] = { ...booth.images[idx]!, ...updated }
          }
        }
      }
    })
    return updated
  },

  deleteImage: async (id, boothId) => {
    await api(`/api/images/${id}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === boothId)
          if (booth) booth.images = booth.images?.filter(i => i.id !== id)
        }
      }
    })
  },

  uploadSubImage: async (boothId, parentId, file, personId) => {
    const fd = new FormData()
    fd.append('boothId', boothId)
    fd.append('image', file)
    fd.append('imageType', 'article')
    fd.append('parentId', parentId)
    if (personId) fd.append('personId', personId)
    const created = await api<CatalogImage>('/api/upload/image', { method: 'POST', body: fd })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === boothId)
          if (booth) booth.images = [...(booth.images ?? []), created]
        }
      }
    })
    return created
  },

  createImageFromUrl: async (data) => {
    const created = await api<CatalogImage>('/api/images/from-url', { method: 'POST', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === data.boothId)
          if (booth) booth.images = [...(booth.images ?? []), created]
        }
      }
    })
    return created
  },

  moveImage: async (id, fromBoothId, toBoothId) => {
    await api(`/api/images/${id}/move`, { method: 'POST', body: { boothId: toBoothId } })
    set(s => {
      if (!s.currentEvent?.locations) return

      let movedImage: CatalogImage | undefined
      let movedSubImages: CatalogImage[] = []
      let movedProducts: Product[] = []

      for (const loc of s.currentEvent.locations) {
        const fromBooth = loc.booths?.find(b => b.id === fromBoothId)
        if (fromBooth) {
          movedImage = fromBooth.images?.find(i => i.id === id)
          movedSubImages = (fromBooth.images ?? []).filter(i => i.parentId === id)
          movedProducts = (fromBooth.products ?? []).filter(p => p.catalogImageId === id)
          fromBooth.images = (fromBooth.images ?? []).filter(i => i.id !== id && i.parentId !== id)
          fromBooth.products = (fromBooth.products ?? []).filter(p => p.catalogImageId !== id)
          break
        }
      }
      if (!movedImage) return

      for (const loc of s.currentEvent.locations) {
        const toBooth = loc.booths?.find(b => b.id === toBoothId)
        if (toBooth) {
          toBooth.images = [
            ...(toBooth.images ?? []),
            { ...movedImage, boothId: toBoothId },
            ...movedSubImages.map(x => ({ ...x, boothId: toBoothId })),
          ]
          toBooth.products = [
            ...(toBooth.products ?? []),
            ...movedProducts.map(p => ({ ...p, boothId: toBoothId })),
          ]
          break
        }
      }
    })
  },

  // ── Event participants ────────────────────────────────────────────────
  addEventParticipant: async (eventId, personId) => {
    await api(`/api/events/${eventId}/persons`, { method: 'POST', body: { personId } })
    const ev = get().currentEvent
    if (ev && (ev.id === eventId || ev.slug === eventId)) {
      // Re-fetch is simpler than reconciling the local participants array —
      // managing participants is rare enough that one extra GET is fine.
      await get().fetchEvent(ev.slug ?? ev.id)
    }
  },
  removeEventParticipant: async (eventId, personId) => {
    await api(`/api/events/${eventId}/persons/${personId}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent && (s.currentEvent.id === eventId || s.currentEvent.slug === eventId)) {
        s.currentEvent.participants = (s.currentEvent.participants ?? []).filter(p => p.id !== personId)
      }
    })
  },

  // ── Location-wide receipts (travel cities) ────────────────────────────
  uploadLocationReceipt: async (data) => {
    const fd = new FormData()
    fd.append('locationId', data.locationId)
    fd.append('image', data.file)
    if (data.customName) fd.append('customName', data.customName)
    if (data.displayMode) fd.append('displayMode', data.displayMode)
    if (typeof data.splitCount === 'number') fd.append('splitCount', String(data.splitCount))
    if (data.latitude != null) fd.append('latitude', String(data.latitude))
    if (data.longitude != null) fd.append('longitude', String(data.longitude))
    const created = await api<LocationReceipt>('/api/upload/location-receipt', { method: 'POST', body: fd })
    set(s => {
      if (s.currentEvent?.locations) {
        const loc = s.currentEvent.locations.find(l => l.id === data.locationId)
        if (loc) loc.receipts = [...(loc.receipts ?? []), created]
      }
    })
    return created
  },

  updateLocationReceipt: async (id, data) => {
    const updated = await api<LocationReceipt>(`/api/location-receipts/${id}`, { method: 'PUT', body: data })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const idx = loc.receipts?.findIndex(r => r.id === id) ?? -1
          if (idx !== -1 && loc.receipts) loc.receipts[idx] = { ...loc.receipts[idx]!, ...updated }
        }
      }
    })
    return updated
  },

  deleteLocationReceipt: async (id, locationId) => {
    await api(`/api/location-receipts/${id}`, { method: 'DELETE' })
    set(s => {
      if (s.currentEvent?.locations) {
        const loc = s.currentEvent.locations.find(l => l.id === locationId)
        if (loc) loc.receipts = loc.receipts?.filter(r => r.id !== id)
      }
    })
  },

  // ── Receipt-scoped items (ad-hoc additions like a tip / side purchase) ──
  addReceiptItem: async (receiptId, data) => {
    const created = await api<Omit<LocationReceiptItem, 'marks'>>(
      `/api/location-receipts/${receiptId}/items`,
      { method: 'POST', body: data },
    )
    set(s => {
      const r = findReceipt(s.currentEvent, receiptId)
      if (r) r.items = [...(r.items ?? []), { ...created, marks: [] }]
    })
    return created
  },

  // NOTE: like the original, resolves to `undefined` when the item was found
  // in the local tree (early return) and to the server row otherwise.
  updateReceiptItem: async (itemId, data) => {
    const updated = await api<Omit<LocationReceiptItem, 'marks'>>(
      `/api/location-receipt-items/${itemId}`,
      { method: 'PUT', body: data },
    )
    let found = false
    set(s => {
      if (!s.currentEvent?.locations) return
      for (const loc of s.currentEvent.locations) {
        for (const r of loc.receipts ?? []) {
          const idx = r.items?.findIndex(i => i.id === itemId) ?? -1
          if (idx !== -1 && r.items) {
            r.items[idx] = { ...r.items[idx]!, ...updated }
            found = true
            return
          }
        }
      }
    })
    if (found) return undefined
    return updated
  },

  deleteReceiptItem: async (itemId) => {
    await api(`/api/location-receipt-items/${itemId}`, { method: 'DELETE' })
    set(s => {
      if (!s.currentEvent?.locations) return
      for (const loc of s.currentEvent.locations) {
        for (const r of loc.receipts ?? []) {
          if (r.items?.some(i => i.id === itemId)) {
            r.items = r.items.filter(i => i.id !== itemId)
            return
          }
        }
      }
    })
  },

  perReceiptDebts,

  // Event-wide rollup. Each receipt's debts are FIRST converted to the
  // configured display currency using the FX rate as of that receipt's
  // payment date (`receipt.createdAt`), THEN netted across all receipts
  // per (debtor, creditor) pair. Reverse flows (A→B vs B→A) cancel — see
  // the direction sign below.
  //
  // Cross-currency netting (e.g. an A→B in EUR vs a B→A in JPY) now works
  // because everything is reduced to a single display-currency total before
  // accumulation. The trade-off: each per-receipt conversion is locked to
  // its own historical date, so changing the display currency or refreshing
  // rates won't retroactively change a past receipt's contribution.
  //
  // While rates are still loading the converted total is `null`; the byCurrency
  // breakdown remains useful as a fallback display in that window. Once
  // rates arrive, the currency store's `rates` map updates; components that
  // subscribe to it (see `useEvents()` below) re-render and call this again.
  eventSettlements: () => {
    const currencyStore = useCurrencyStore.getState()
    const target = currencyStore.displayCurrency.toUpperCase()
    const ev = get().currentEvent
    if (!ev?.locations) return []

    // Key: `${A}|${B}` with A < B by personId. We accumulate a signed
    // converted total per pair (positive = low→high, negative = high→low),
    // plus an UNSIGNED per-currency breakdown for transparency (these
    // intentionally don't net across reverse flows — they're just "what
    // currencies showed up on this pair, in both directions").
    type Pair = { converted: number; partial: boolean; byCurrency: Record<string, number> }
    const pairs = new Map<string, Pair>()
    const pairKey = (a: string, b: string) => a < b ? `${a}|${b}` : `${b}|${a}`
    const pairLow = (a: string, b: string) => a < b ? a : b

    const addDebt = (d: string, c: string, byCurrency: Record<string, number>, date: string) => {
      const key = pairKey(d, c)
      const pair = pairs.get(key) ?? { converted: 0, partial: false, byCurrency: {} }
      const dir = d === pairLow(d, c) ? 1 : -1

      // Convert this contribution to displayCurrency at its historical
      // rate. Sum into the directed pair total.
      let receiptConverted = 0
      for (const [cur, amt] of Object.entries(byCurrency)) {
        if (cur.toUpperCase() === target) {
          receiptConverted += amt
        } else {
          const conv = currencyStore.convert(amt, cur, date)
          if (conv) {
            receiptConverted += conv.value
          } else {
            pair.partial = true
          }
        }
        // For the transparency breakdown we add unsigned amounts —
        // direction stays implicit in the per-receipt grouping rather
        // than being baked into per-currency netting (which would lose
        // detail if a pair had multi-currency reverse flows).
        pair.byCurrency[cur] = (pair.byCurrency[cur] ?? 0) + amt
      }
      pair.converted += dir * receiptConverted
      pairs.set(key, pair)
    }

    for (const loc of ev.locations) {
      for (const r of loc.receipts ?? []) {
        for (const entry of perReceiptDebts(r, loc)) {
          addDebt(entry.debtorPersonId, entry.creditorPersonId, entry.byCurrency, r.createdAt)
        }
      }
    }
    // "Bought for you" marks (conventions + travel), netted with receipts.
    for (const m of markDebts(ev)) {
      addDebt(m.debtorPersonId, m.creditorPersonId, { [m.currency]: m.amount }, m.date)
    }

    const out: EventSettlement[] = []
    for (const [key, pair] of pairs) {
      // Anything below half a cent net = treat as settled.
      if (Math.abs(pair.converted) < 0.005 && !pair.partial) continue
      const [low, high] = key.split('|') as [string, string]
      const debtor = pair.converted >= 0 ? low : high
      const creditor = pair.converted >= 0 ? high : low
      out.push({
        debtorPersonId: debtor,
        creditorPersonId: creditor,
        converted: pair.partial && Math.abs(pair.converted) < 0.005 ? null : Math.abs(pair.converted),
        target,
        partial: pair.partial,
        byCurrency: pair.byCurrency,
      })
    }
    return out
  },

  // NOTE: like the original, resolves to `undefined` when the item was found
  // in the local tree (early return) and to the server response otherwise.
  setReceiptItemMark: async (itemId, personId, quantity) => {
    const res = await api<{ itemId: string; marks: ReceiptItemMark[] }>(
      `/api/location-receipt-items/${itemId}/marks`,
      { method: 'POST', body: { personId, quantity } },
    )
    let found = false
    set(s => {
      if (!s.currentEvent?.locations) return
      for (const loc of s.currentEvent.locations) {
        for (const r of loc.receipts ?? []) {
          const item = r.items?.find(i => i.id === itemId)
          if (item) {
            item.marks = res.marks.map(m => ({ personId: m.personId, quantity: m.quantity }))
            found = true
            return
          }
        }
      }
    })
    if (found) return undefined
    return res
  },

  replaceImage: async (id, boothId, file) => {
    const fd = new FormData()
    fd.append('image', file)
    const updated = await api<CatalogImage>(`/api/images/${id}/replace`, { method: 'POST', body: fd })
    set(s => {
      if (s.currentEvent?.locations) {
        for (const loc of s.currentEvent.locations) {
          const booth = loc.booths?.find(b => b.id === boothId)
          if (booth) {
            const idx = booth.images?.findIndex(i => i.id === id) ?? -1
            if (idx !== -1 && booth.images) booth.images[idx] = { ...booth.images[idx]!, ...updated }
          }
        }
      }
    })
    return updated
  },

  // Article-aware cost helpers (per-person):
  // - root article image (no parentId) = 1 item; planned/paid source drives budget
  // - catalog products / unlinked products = each counts individually
  // - filtering is by MARK now, not by p.personId (creator). So "Person X's
  //   totals" reflects what X has marked, regardless of who drew the item.
  getItemStats: (personId) => {
    const ev = get().currentEvent
    if (!ev?.locations) return { total: 0, purchased: 0 }
    let total = 0, purchased = 0
    for (const loc of ev.locations) {
      for (const booth of loc.booths ?? []) {
        const images = booth.images ?? []
        // Articles: count via WINNING source per person (mirrors unitsForBooth's
        // rule — "only one source per article counts, planned > paid"). Naive
        // summing across sources double-counts when a person has marks on
        // multiple sources of the same article.
        for (const img of images) {
          if (img.imageType !== 'article' || img.parentId) continue
          const articleProducts = (booth.products ?? []).filter(p => p.catalogImageId === img.id)
          const personIds = personId
            ? [personId]
            : Array.from(new Set(articleProducts.flatMap(p => (p.marks ?? []).map(m => m.personId))))
          if (personIds.length === 0) {
            if (!personId) total++ // unmarked articles still count in the global total
            continue
          }
          for (const pid of personIds) {
            const plannedWinner = articleProducts.find(p => (p.marks ?? []).some(m => m.personId === pid && m.isPlanned))
              ?? articleProducts.find(p => (p.marks ?? []).some(m => m.personId === pid && m.isPurchased))
            if (!plannedWinner) continue
            total += Math.max(1, (plannedWinner.marks ?? []).find(m => m.personId === pid)?.quantity ?? 1)
            const paidWinner = articleProducts.find(p => (p.marks ?? []).some(m => m.personId === pid && m.isPurchased))
            if (paidWinner) {
              purchased += Math.max(1, (paidWinner.marks ?? []).find(m => m.personId === pid)?.quantity ?? 1)
            }
          }
        }
        // Non-article products: each line contributes its per-person qty.
        for (const p of (booth.products ?? [])) {
          const img = images.find(i => i.id === p.catalogImageId)
          if (img?.imageType === 'article') continue
          const pq = matchingQty(p, personId, 'planned')
          if (pq === 0 && personId) continue
          if (pq === 0 && !personId) { total++; continue }
          total += pq
          purchased += matchingQty(p, personId, 'purchased')
        }
      }
    }
    return { total, purchased }
  },

  // Planned budget — GROSS (no discount applied). The UI shows the gross
  // figure as "Planned Budget" plus a separate "− X saved" caption fed by
  // `getDiscountSavingsByCurrency`, so the user can see both the worst-case
  // cost and the savings the discount engine will realise. To get the
  // net (effective) planned cost, subtract `getDiscountSavingsByCurrency`.
  getPlannedCostByCurrency: (personId) => {
    const ev = get().currentEvent
    if (!ev?.locations) return {}
    const total: Record<string, number> = {}
    for (const loc of ev.locations) {
      for (const booth of loc.booths ?? []) {
        const units = unitsForBooth(booth, personId, 'planned')
        for (const u of units) total[u.currency] = (total[u.currency] ?? 0) + u.price
      }
    }
    return total
  },

  // Paid budget — GROSS. Net paid (what the user actually handed over) =
  // this − `getDiscountSavingsByCurrency(personId)`. We keep this gross and
  // do the subtraction in the consumer (event header / booth card) so the
  // math is colocated with the display (originally to survive Pinia HMR
  // quirks; kept so consumer ports stay 1:1).
  getPaidCostByCurrency: (personId) => {
    const ev = get().currentEvent
    if (!ev?.locations) return {}
    const total: Record<string, number> = {}
    for (const loc of ev.locations) {
      for (const booth of loc.booths ?? []) {
        const units = unitsForBooth(booth, personId, 'purchased')
        for (const u of units) total[u.currency] = (total[u.currency] ?? 0) + u.price
      }
    }
    return total
  },

  // Per-booth planned/paid GROSS — used by `BoothCard` on the dashboard to
  // show two values per card (planned + spent) filtered to the viewing person.
  getBoothPlannedByCurrency: (boothId, personId) => {
    const booth = findBooth(get().currentEvent, boothId)
    if (!booth) return {}
    const total: Record<string, number> = {}
    const units = unitsForBooth(booth, personId, 'planned')
    for (const u of units) total[u.currency] = (total[u.currency] ?? 0) + u.price
    return total
  },
  // GROSS — subtract `getBoothSavingsByCurrency` in the consumer.
  getBoothPaidByCurrency: (boothId, personId) => {
    const booth = findBooth(get().currentEvent, boothId)
    if (!booth) return {}
    const total: Record<string, number> = {}
    const units = unitsForBooth(booth, personId, 'purchased')
    for (const u of units) total[u.currency] = (total[u.currency] ?? 0) + u.price
    return total
  },

  // Hypothetical "buy one of everything at this booth" total — independent of
  // any person's marks. For articles (multiple sources for one item) we use
  // the CHEAPEST source's price since you'd realistically buy from one
  // vendor. Catalogue / standalone products each contribute their price once
  // (qty=1, not multiplied by `product.quantity`). Products without a price
  // are skipped.
  getBoothBuyEverythingByCurrency: (boothId) => {
    const booth = findBooth(get().currentEvent, boothId)
    if (!booth) return {}
    const total: Record<string, number> = {}
    const images = booth.images ?? []
    const claimedArticleSourceIds = new Set<string>()
    for (const img of images) {
      if (img.imageType !== 'article') continue
      const sources = (booth.products ?? []).filter(p => p.catalogImageId === img.id && p.price != null && p.price > 0)
      if (sources.length === 0) continue
      let cheapest = sources[0]!
      for (const s of sources) if ((s.price ?? Infinity) < (cheapest.price ?? Infinity)) cheapest = s
      const cur = cheapest.currency || 'EUR'
      total[cur] = (total[cur] ?? 0) + (cheapest.price ?? 0)
      // Claim every source on this article so the non-article loop below
      // doesn't double-count any of them.
      for (const s of sources) claimedArticleSourceIds.add(s.id)
    }
    for (const p of (booth.products ?? [])) {
      if (!p.price) continue
      if (claimedArticleSourceIds.has(p.id)) continue
      const img = images.find(i => i.id === p.catalogImageId)
      if (img?.imageType === 'article') continue
      const cur = p.currency || 'EUR'
      total[cur] = (total[cur] ?? 0) + p.price
    }
    return total
  },

  // REALISED savings — discounts that have actually kicked in because the
  // matching items are marked PURCHASED. Forecast savings (on merely-planned
  // items) aren't shown anywhere right now since the user reads "savings"
  // as "money I've already kept in my pocket", not "money I might save
  // later". If we ever want a forecast view, pass `'planned'` to
  // `unitsForBooth` in a parallel helper.
  getDiscountSavingsByCurrency: (personId) => {
    const ev = get().currentEvent
    if (!ev?.locations) return {}
    const total: Record<string, number> = {}
    for (const loc of ev.locations) {
      for (const booth of loc.booths ?? []) {
        const units = unitsForBooth(booth, personId, 'purchased')
        addInto(total, applyBoothDiscounts(units, booth.discounts ?? []))
      }
    }
    return total
  },

  getBoothSavingsByCurrency: (boothId, personId) => {
    const booth = findBooth(get().currentEvent, boothId)
    if (!booth) return {}
    const units = unitsForBooth(booth, personId, 'purchased')
    return applyBoothDiscounts(units, booth.discounts ?? [])
  },

  // ── Sharing / groups / admin users ─────────────────────────────────────
  fetchUsers: () => api<BasicUser[]>('/api/users'),

  fetchEventShares: (eventIdOrSlug) => api<EventShares>(`/api/events/${eventIdOrSlug}/shares`),

  shareEventWithUser: (eventIdOrSlug, userId, level) =>
    api(`/api/events/${eventIdOrSlug}/shares`, { method: 'POST', body: { userId, level } }),

  shareEventWithGroup: (eventIdOrSlug, groupId, level) =>
    api(`/api/events/${eventIdOrSlug}/shares`, { method: 'POST', body: { groupId, level } }),

  removeShare: (eventIdOrSlug, shareId) =>
    api(`/api/events/${eventIdOrSlug}/shares/${shareId}`, { method: 'DELETE' }),

  // ── Booth shares (per-booth edit grants, layered on top of event shares) ──
  fetchBoothShares: (boothId) => api<BoothShares>(`/api/booths/${boothId}/shares`),
  shareBoothWithUser: (boothId, userId, level = 'edit') =>
    api(`/api/booths/${boothId}/shares`, { method: 'POST', body: { userId, level } }),
  shareBoothWithGroup: (boothId, groupId, level = 'edit') =>
    api(`/api/booths/${boothId}/shares`, { method: 'POST', body: { groupId, level } }),
  removeBoothShare: (boothId, shareId) =>
    api(`/api/booths/${boothId}/shares/${shareId}`, { method: 'DELETE' }),

  // ── Booth invites (magic-link tokens, mirror of event invites) ──────────
  fetchBoothInvites: (boothId) => api<BoothInvite[]>(`/api/booths/${boothId}/invites`),
  createBoothInvite: (boothId, level, expiresInHours) =>
    api<BoothInvite>(`/api/booths/${boothId}/invites`, { method: 'POST', body: { level, expiresInHours } }),
  revokeBoothInvite: (boothId, inviteId) =>
    api(`/api/booths/${boothId}/invites/${inviteId}`, { method: 'DELETE' }),
  introspectBoothInvite: (token) => api<BoothInviteIntrospection>(`/api/booth-invites/${token}`),
  acceptBoothInvite: (token, body) =>
    api<{ boothId: string; boothSlug: string | null; eventId: string | null; level: 'view' | 'edit' }>(
      `/api/booth-invites/${token}/accept`,
      { method: 'POST', body: body ?? {} },
    ),

  fetchEventInvites: (eventIdOrSlug) => api<EventInvite[]>(`/api/events/${eventIdOrSlug}/invites`),

  createInvite: (eventIdOrSlug, level, expiresInHours) =>
    api<EventInvite>(`/api/events/${eventIdOrSlug}/invites`, { method: 'POST', body: { level, expiresInHours } }),

  revokeInvite: (eventIdOrSlug, inviteId) =>
    api(`/api/events/${eventIdOrSlug}/invites/${inviteId}`, { method: 'DELETE' }),

  introspectInvite: (token) => api<InviteIntrospection>(`/api/invites/${token}`),

  acceptInvite: (token, body) =>
    api<{ eventId: string; level: 'view' | 'edit'; user: BasicUser }>(`/api/invites/${token}/accept`, {
      method: 'POST',
      body: body ?? {},
    }),

  fetchGroups: () => api<Group[]>('/api/groups'),
  createGroup: (name) => api<Group>('/api/groups', { method: 'POST', body: { name } }),
  updateGroup: (id, name) => api<Group>(`/api/groups/${id}`, { method: 'PUT', body: { name } }),
  deleteGroup: (id) => api(`/api/groups/${id}`, { method: 'DELETE' }),
  fetchGroupMembers: (groupId) => api<GroupMember[]>(`/api/groups/${groupId}/members`),
  addGroupMember: (groupId, userId) => api(`/api/groups/${groupId}/members`, { method: 'POST', body: { userId } }),
  removeGroupMember: (groupId, memberId) => api(`/api/groups/${groupId}/members/${memberId}`, { method: 'DELETE' }),

  fetchAdminUsers: () => api<AdminUser[]>('/api/admin/users'),
  createAdminUser: (data) => api<AdminUser>('/api/admin/users', { method: 'POST', body: data }),
  updateAdminUser: (id, data) => api(`/api/admin/users/${id}`, { method: 'PUT', body: data }),
  deleteAdminUser: (id) => api(`/api/admin/users/${id}`, { method: 'DELETE' }),
})))

/**
 * Hook form: subscribes to the event tree, the event list, the loading flag
 * and FX rates/display currency, then returns the store's methods. Getter
 * methods (`getBoothPlannedByCurrency`, `eventSettlements`, …) read the
 * latest state via `get()`, so calling them during render after this hook
 * yields fresh values and re-renders whenever any of those inputs change.
 */
export function useEvents() {
  useEventsStore(s => s.currentEvent)
  useEventsStore(s => s.events)
  useEventsStore(s => s.loading)
  useCurrencyStore(s => s.rates)
  useCurrencyStore(s => s.displayCurrency)
  return useEventsStore.getState()
}
