import 'server-only'
import { cookies } from 'next/headers'
import { getSessionUser } from '@/server/utils/auth'
import { useDb } from '@/server/db'
import { persons } from '@/server/db/schema'
import { eq } from 'drizzle-orm'
import type { AuthUser } from '@/stores/auth'

/** Resolve the logged-in user from the session cookie in a Server Component. */
export async function getServerUser(): Promise<AuthUser | null> {
  const sid = (await cookies()).get('mt_session')?.value
  if (!sid) return null
  const u = await getSessionUser(sid)
  if (!u) return null
  const person = u.personId
    ? useDb().select({ id: persons.id, name: persons.name, color: persons.color }).from(persons).where(eq(persons.id, u.personId)).get() ?? null
    : null
  return { id: u.id, username: u.username, role: u.role, personId: u.personId, person }
}
