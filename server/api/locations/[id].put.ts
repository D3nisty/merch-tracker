import { defineEventHandler, createError, getRouterParam, readBody } from '../../h3'
import { useDb } from '../../db'
import { locations } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { requireEventEdit } from '../../utils/permissions'
import { deleteUploadedFiles, layoutImagePaths } from '../../utils/uploads'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const db = useDb()

  const existing = db.select().from(locations).where(eq(locations.id, id)).get()
  if (!existing) throw createError({ statusCode: 404, message: 'Location not found' })

  await requireEventEdit(event, existing.eventId)
  const body = await readBody(event)

  const updated = {
    name: body.name ?? existing.name,
    type: body.type ?? existing.type,
    floorPlanImage: body.floorPlanImage !== undefined ? body.floorPlanImage : existing.floorPlanImage,
    layoutData: body.layoutData !== undefined ? body.layoutData : existing.layoutData,
    notes: body.notes !== undefined ? body.notes : existing.notes,
    dateFrom: body.dateFrom !== undefined ? body.dateFrom : existing.dateFrom,
    dateTo: body.dateTo !== undefined ? body.dateTo : existing.dateTo,
    transport: body.transport !== undefined ? body.transport : existing.transport,
    accommodation: body.accommodation !== undefined ? body.accommodation : existing.accommodation,
  }

  db.update(locations).set(updated).where(eq(locations.id, id)).run()

  // Files the location referenced before (floor plan + hall-plan pages in
  // layout_data) that it no longer references after this update are freed.
  const before = new Set([existing.floorPlanImage, ...layoutImagePaths(existing.layoutData)].filter(Boolean) as string[])
  const after = new Set([updated.floorPlanImage, ...layoutImagePaths(updated.layoutData)].filter(Boolean) as string[])
  await deleteUploadedFiles([...before].filter(p => !after.has(p)))

  return { ...existing, ...updated }
})
