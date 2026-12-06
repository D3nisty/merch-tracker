import { defineEventHandler, createError, getRouterParam, readBody } from '../../../h3'
import { useDb } from '../../../db'
import { booths, boothStatus, persons } from '../../../db/schema'
import { eq } from 'drizzle-orm'
import { now } from '../../../utils/id'
import { requireUser } from '../../../utils/auth'
import { canViewBooth } from '../../../utils/permissions'

const STATUSES = ['open', 'closed', 'sold_out', 'restock'] as const
type Status = typeof STATUSES[number]

// Live booth status ("sold out", "restock at 14:00") — group coordination,
// so like marks it only needs a session + view access on the booth, not edit.
export default defineEventHandler(async (event) => {
  const boothId = getRouterParam(event, 'id')!
  const db = useDb()

  const booth = db.select({ id: booths.id }).from(booths).where(eq(booths.id, boothId)).get()
  if (!booth) throw createError({ statusCode: 404, message: 'Booth not found' })

  const user = await requireUser(event)
  if (!(await canViewBooth(user, boothId))) throw createError({ statusCode: 403, message: 'Forbidden' })

  const body = (await readBody(event)) as { status?: string; note?: string | null; restockAt?: string | null } | null
  const status = body?.status as Status
  if (!STATUSES.includes(status)) throw createError({ statusCode: 400, message: 'Invalid status' })

  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 200) || null : null
  let restockAt: string | null = null
  if (status === 'restock' && typeof body?.restockAt === 'string' && body.restockAt.trim()) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(body.restockAt.trim())
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw createError({ statusCode: 400, message: 'restockAt must be HH:MM' })
    restockAt = `${m[1].padStart(2, '0')}:${m[2]}`
  }

  const row = {
    boothId,
    status,
    note,
    restockAt,
    updatedByPersonId: user.personId ?? null,
    updatedAt: now(),
  }
  db.insert(boothStatus).values(row)
    .onConflictDoUpdate({ target: boothStatus.boothId, set: { status, note, restockAt, updatedByPersonId: row.updatedByPersonId, updatedAt: row.updatedAt } })
    .run()

  const person = row.updatedByPersonId
    ? db.select({ name: persons.name, color: persons.color }).from(persons).where(eq(persons.id, row.updatedByPersonId)).get()
    : undefined

  return { ...row, updatedByName: person?.name ?? null, updatedByColor: person?.color ?? null }
})
