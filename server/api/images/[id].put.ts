import { defineEventHandler, createError, getRouterParam, readBody } from '../../h3'
import { useDb } from '../../db'
import { catalogImages } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { requireBoothEdit } from '../../utils/permissions'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const db = useDb()

  const existing = db.select().from(catalogImages).where(eq(catalogImages.id, id)).get()
  if (!existing) throw createError({ statusCode: 404, message: 'Image not found' })

  // The image carries its booth directly; gate at booth level.
  await requireBoothEdit(event, existing.boothId)
  const body = await readBody(event)

  const updated: Record<string, unknown> = {}
  if (body.displayMode !== undefined) updated.displayMode = body.displayMode
  if (body.splitCount !== undefined) updated.splitCount = body.splitCount
  if (body.sortOrder !== undefined) updated.sortOrder = body.sortOrder
  if (body.customName !== undefined) updated.customName = body.customName
  if (body.imageType !== undefined) updated.imageType = body.imageType
  if (body.personId !== undefined) updated.personId = body.personId || null
  if (body.parentId !== undefined) updated.parentId = body.parentId || null
  if (body.priceList !== undefined) updated.priceList = normalizePriceList(body.priceList)

  if (Object.keys(updated).length) db.update(catalogImages).set(updated).where(eq(catalogImages.id, id)).run()

  // priceList is stored as JSON text; the client accepts either form, but answer with the array.
  const priceList = 'priceList' in updated ? updated.priceList as string | null : existing.priceList
  return { ...existing, ...updated, priceList: parsePriceList(priceList) }
})

interface PagePrice { size: string; price: number; currency: string }

/** Validate `[{ size, price, currency }]` → JSON text; null or [] clears. Duplicate sizes keep the first row. */
function normalizePriceList(raw: unknown): string | null {
  if (raw == null || raw === '') return null
  // Tolerate the stored JSON text coming back verbatim (the event GET sends it that way).
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { throw createError({ statusCode: 400, message: 'priceList must be an array or null' }) }
  }
  if (!Array.isArray(raw)) throw createError({ statusCode: 400, message: 'priceList must be an array or null' })
  if (raw.length > 50) throw createError({ statusCode: 400, message: 'priceList has too many rows' })
  const out: PagePrice[] = []
  const seen = new Set<string>()
  for (const r of raw as Array<Record<string, unknown> | null>) {
    const size = typeof r?.size === 'string' ? r.size.trim().slice(0, 40) : ''
    const price = typeof r?.price === 'number' ? r.price : Number(String(r?.price ?? '').replace(',', '.'))
    const currency = typeof r?.currency === 'string' ? r.currency.trim().toUpperCase() : ''
    if (!size || !Number.isFinite(price) || price < 0 || !/^[A-Z]{3}$/.test(currency)) {
      throw createError({ statusCode: 400, message: 'Each page price needs a size, a price ≥ 0 and a 3-letter currency' })
    }
    const k = size.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ size, price: Math.round(price * 100) / 100, currency })
  }
  return out.length ? JSON.stringify(out) : null
}

function parsePriceList(s: string | null): PagePrice[] | null {
  if (!s) return null
  try {
    const v = JSON.parse(s)
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}
