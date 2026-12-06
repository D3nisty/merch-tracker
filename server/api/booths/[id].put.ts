import { defineEventHandler, createError, getRouterParam, readBody } from '../../h3'
import { useDb } from '../../db'
import { booths } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { requireBoothEdit } from '../../utils/permissions'
import { deleteUploadedFile } from '../../utils/uploads'

const MAX_TAGS = 12

// Fandom tags: trimmed, de-duplicated case-insensitively (first spelling wins),
// capped at MAX_TAGS. Stored as a JSON string array; empty → NULL.
function serializeTags(input: unknown): string | null {
  if (input === null) return null
  if (!Array.isArray(input)) throw createError({ statusCode: 400, message: 'tags must be an array of strings' })
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const tag = raw.trim().replace(/\s+/g, ' ').slice(0, 40)
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    out.push(tag)
    if (out.length >= MAX_TAGS) break
  }
  return out.length ? JSON.stringify(out) : null
}

// Planned visit day: ISO date (YYYY-MM-DD) or null/'' to clear.
function normalizeDay(input: unknown): string | null {
  if (input === null || input === '') return null
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    throw createError({ statusCode: 400, message: 'visitDay must be YYYY-MM-DD' })
  }
  return input
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const db = useDb()

  const existing = db.select().from(booths).where(eq(booths.id, id)).get()
  if (!existing) throw createError({ statusCode: 404, message: 'Booth not found' })

  // Editing a booth (renaming, repositioning on the map, etc.) is allowed by
  // booth-share users. Deleting the booth still requires event-edit — that
  // gate stays on the DELETE endpoint.
  await requireBoothEdit(event, existing.id)
  const body = await readBody(event)

  const updated = {
    name: body.name ?? existing.name,
    boothNr: body.boothNr !== undefined ? body.boothNr : existing.boothNr,
    hallNr: body.hallNr !== undefined ? body.hallNr : existing.hallNr,
    mapX: body.mapX !== undefined ? body.mapX : existing.mapX,
    mapY: body.mapY !== undefined ? body.mapY : existing.mapY,
    mapW: body.mapW !== undefined ? body.mapW : existing.mapW,
    mapH: body.mapH !== undefined ? body.mapH : existing.mapH,
    website: body.website !== undefined ? body.website : existing.website,
    notes: body.notes !== undefined ? body.notes : existing.notes,
    shopCategory: body.shopCategory !== undefined ? body.shopCategory : existing.shopCategory,
    personId: body.personId !== undefined ? body.personId : existing.personId,
    // iconPath accepts either an external URL or a `/uploads/…` path returned
    // by the booth-icon upload endpoint. Pass `null` to clear.
    iconPath: body.iconPath !== undefined ? body.iconPath : existing.iconPath,
    tags: body.tags !== undefined ? serializeTags(body.tags) : existing.tags,
    visitDay: body.visitDay !== undefined ? normalizeDay(body.visitDay) : existing.visitDay,
  }

  db.update(booths).set(updated).where(eq(booths.id, id)).run()

  // If the iconPath actually changed (cleared OR swapped for an external
  // URL OR replaced by a new local path), the previous local file is no
  // longer referenced — free it from disk.
  if (existing.iconPath && existing.iconPath !== updated.iconPath) {
    await deleteUploadedFile(existing.iconPath)
  }

  // Tags go over the wire as a parsed array (same shape as GET /api/events/[id]).
  return { ...existing, ...updated, tags: updated.tags ? JSON.parse(updated.tags) as string[] : [] }
})
