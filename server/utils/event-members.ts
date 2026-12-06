import { eq, and, inArray } from 'drizzle-orm'
import { useDb } from '../db'
import { events, eventPersons, eventShares, eventGroupShares, groupMembers, users } from '../db/schema'

/**
 * Is this person part of the event's crowd? True when the person is an explicit
 * participant (`event_persons`), or is linked to a user who owns the event or has
 * a direct / group share on it. Used by the marks endpoint to let a view-share
 * user record "I bought this for you" for a friend on the same event.
 */
export function isEventMemberPerson(personId: string, eventId: string): boolean {
  const db = useDb()
  const participant = db.select({ id: eventPersons.id }).from(eventPersons)
    .where(and(eq(eventPersons.eventId, eventId), eq(eventPersons.personId, personId)))
    .get()
  if (participant) return true

  const linked = db.select({ id: users.id }).from(users).where(eq(users.personId, personId)).all()
  if (!linked.length) return false
  const userIds = linked.map(u => u.id)

  const ev = db.select({ ownerId: events.ownerId }).from(events).where(eq(events.id, eventId)).get()
  if (ev?.ownerId && userIds.includes(ev.ownerId)) return true

  const direct = db.select({ id: eventShares.id }).from(eventShares)
    .where(and(eq(eventShares.eventId, eventId), inArray(eventShares.userId, userIds)))
    .get()
  if (direct) return true

  const groupIds = db.select({ groupId: groupMembers.groupId }).from(groupMembers)
    .where(inArray(groupMembers.userId, userIds)).all().map(r => r.groupId)
  if (!groupIds.length) return false
  const viaGroup = db.select({ id: eventGroupShares.id }).from(eventGroupShares)
    .where(and(eq(eventGroupShares.eventId, eventId), inArray(eventGroupShares.groupId, groupIds)))
    .get()
  return !!viaGroup
}
