import { defineEventHandler, createError, getRouterParam } from '../../../h3'
import { useDb } from '../../../db'
import { booths, boothStatus } from '../../../db/schema'
import { eq } from 'drizzle-orm'
import { requireUser } from '../../../utils/auth'
import { canViewBooth } from '../../../utils/permissions'

// Clear a booth's live status (same permission as setting it).
export default defineEventHandler(async (event) => {
  const boothId = getRouterParam(event, 'id')!
  const db = useDb()

  const booth = db.select({ id: booths.id }).from(booths).where(eq(booths.id, boothId)).get()
  if (!booth) throw createError({ statusCode: 404, message: 'Booth not found' })

  const user = await requireUser(event)
  if (!(await canViewBooth(user, boothId))) throw createError({ statusCode: 403, message: 'Forbidden' })

  db.delete(boothStatus).where(eq(boothStatus.boothId, boothId)).run()
  return { ok: true }
})
