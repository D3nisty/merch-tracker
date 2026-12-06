import { defineEventHandler, getRouterParam, readBody, createError } from '../../../h3'
import { and, eq } from 'drizzle-orm'
import { useDb } from '../../../db'
import { eventBudgets } from '../../../db/schema'
import { generateId, now } from '../../../utils/id'
import { resolveBudgetContext, readBudget } from '../../../utils/budget'

const CURRENCY = /^[A-Z]{3}$/

function amount(v: unknown, field: string): number | null {
  if (v === null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n < 0 || n > 1e9) throw createError({ statusCode: 400, message: `Invalid ${field}` })
  return n
}
function currency(v: unknown, field: string): string {
  const c = String(v ?? '').trim().toUpperCase()
  if (!CURRENCY.test(c)) throw createError({ statusCode: 400, message: `Invalid ${field}` })
  return c
}

/**
 * Upsert the requester's own budget row. Body fields are all optional; omitted
 * fields keep their current value. `budget` / `cashStart` accept null to clear.
 */
export default defineEventHandler(async (event) => {
  const { eventId, personId } = await resolveBudgetContext(event, getRouterParam(event, 'id')!)
  const body = (await readBody(event) ?? {}) as Record<string, unknown>
  const cur = readBudget(eventId, personId)

  const next = {
    budget: 'budget' in body ? amount(body.budget, 'budget') : cur.budget,
    currency: 'currency' in body ? currency(body.currency, 'currency') : cur.currency,
    cashStart: 'cashStart' in body ? amount(body.cashStart, 'cashStart') : cur.cashStart,
    cashCurrency: 'cashCurrency' in body ? currency(body.cashCurrency, 'cashCurrency') : cur.cashCurrency,
    updatedAt: now(),
  }

  const db = useDb()
  const existing = db.select({ id: eventBudgets.id }).from(eventBudgets)
    .where(and(eq(eventBudgets.eventId, eventId), eq(eventBudgets.personId, personId)))
    .get()
  if (existing) {
    db.update(eventBudgets).set(next).where(eq(eventBudgets.id, existing.id)).run()
  } else {
    db.insert(eventBudgets).values({ id: generateId(), eventId, personId, ...next }).run()
  }
  return readBudget(eventId, personId)
})
