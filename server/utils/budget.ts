import { eq, or, and } from 'drizzle-orm'
import { createError, type H3Event } from '../h3'
import { useDb } from '../db'
import { events, eventBudgets } from '../db/schema'
import { requireEventMark } from './permissions'
import { getAppSetting } from './currency'

/** Shape returned by GET/PUT /api/events/[id]/budget (the requester's own row). */
export interface BudgetResponse {
  eventId: string
  personId: string
  budget: number | null
  currency: string
  cashStart: number | null
  cashCurrency: string
  updatedAt: string | null
}

/** Resolve the event (id or slug) and the requester's person; any logged-in viewer. */
export async function resolveBudgetContext(event: H3Event, idOrSlug: string) {
  const db = useDb()
  const ev = db.select({ id: events.id }).from(events).where(or(eq(events.id, idOrSlug), eq(events.slug, idOrSlug))).get()
  if (!ev) throw createError({ statusCode: 404, message: 'Event not found' })
  const user = await requireEventMark(event, ev.id)
  if (!user.personId) throw createError({ statusCode: 400, message: 'No person linked to this account — ask an admin to create one.' })
  return { eventId: ev.id, personId: user.personId }
}

export function readBudget(eventId: string, personId: string): BudgetResponse {
  const db = useDb()
  const row = db.select().from(eventBudgets)
    .where(and(eq(eventBudgets.eventId, eventId), eq(eventBudgets.personId, personId)))
    .get()
  const fallback = (getAppSetting('display_currency', 'EUR') || 'EUR').toUpperCase()
  return {
    eventId,
    personId,
    budget: row?.budget ?? null,
    currency: row?.currency ?? fallback,
    cashStart: row?.cashStart ?? null,
    cashCurrency: row?.cashCurrency ?? fallback,
    updatedAt: row?.updatedAt ?? null,
  }
}
