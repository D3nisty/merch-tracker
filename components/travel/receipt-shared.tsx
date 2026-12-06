'use client'

import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { formatMoney } from '@/lib/format'
import type { Locale } from '@/lib/i18n'
import { initial, personColorClass } from '@/lib/person-color'
import { usePersonsStore, type Person } from '@/stores/persons'
import type { Event } from '@/stores/events'

/**
 * People shown as chips / payer options: the event's explicit participants,
 * falling back to every Person when none are set (legacy events).
 * `byId` resolves names across BOTH lists so someone removed from the trip
 * after claiming items still renders.
 */
export function useTripPeople(event: Event) {
  const persons = usePersonsStore((s) => s.persons)
  const participants = event.participants
  return useMemo(() => {
    const scoped = participants?.length ? participants : persons
    const map = new Map<string, Person>()
    for (const p of persons) map.set(p.id, p)
    for (const p of participants ?? []) map.set(p.id, p)
    return { people: scoped, byId: (id: string | null | undefined) => (id ? map.get(id) : undefined) }
  }, [participants, persons])
}

export function PersonDot({ person, size = 'sm', className }: { person: Person | undefined; size?: 'xs' | 'sm' | 'md'; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white',
        size === 'xs' ? 'size-4 text-[8px]' : size === 'sm' ? 'size-5 text-[10px]' : 'size-7 text-xs',
        personColorClass(person?.color),
        className,
      )}
    >
      {initial(person?.name)}
    </span>
  )
}

/** "¥3,000 · €12.00" for a per-currency map; skips ~0 entries. */
export function formatCurrencyMap(map: Record<string, number>, locale: Locale): string {
  return Object.entries(map)
    .filter(([, v]) => Math.abs(v) >= 0.005)
    .map(([cur, v]) => formatMoney(v, cur, locale))
    .join(' · ')
}
