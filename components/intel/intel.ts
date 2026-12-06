import { useEffect, useState } from 'react'
import type { Locale } from '@/lib/i18n'
import type { Booth, BoothLiveStatus, BoothStatusKind, Event } from '@/stores/events'

/**
 * Booth intel helpers: live status, fandom tags, visit-day planning.
 * Pure functions (plus a tiny ticking-clock hook) shared by the event board,
 * booth page and hall-plan route.
 */

export const STATUS_KINDS: BoothStatusKind[] = ['open', 'sold_out', 'restock', 'closed']

/** Booths the group reported as not worth walking to right now. */
export function isUnavailable(status: BoothLiveStatus | null | undefined): boolean {
  return status?.status === 'sold_out' || status?.status === 'closed'
}

export function boothTags(b: Pick<Booth, 'tags'>): string[] {
  return Array.isArray(b.tags) ? b.tags : []
}

/** Tags used across booths with counts, most used first (ties alphabetically). Case-insensitive merge, first spelling wins. */
export function tagCounts(booths: Pick<Booth, 'tags'>[]): { tag: string; count: number }[] {
  const m = new Map<string, { tag: string; count: number }>()
  for (const b of booths) {
    for (const tag of boothTags(b)) {
      const k = tag.toLowerCase()
      const e = m.get(k)
      if (e) e.count++
      else m.set(k, { tag, count: 1 })
    }
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** True when the booth carries any of the selected tags (case-insensitive). Empty selection matches everything. */
export function matchesTags(b: Pick<Booth, 'tags'>, selected: string[]): boolean {
  if (!selected.length) return true
  const want = new Set(selected.map((s) => s.toLowerCase()))
  return boothTags(b).some((t) => want.has(t.toLowerCase()))
}

const MAX_DAYS = 14

function parseIso(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Every day of the event (event.date..event.dateTo), capped at 14. Empty when the event has no date. */
export function eventDays(event: Pick<Event, 'date' | 'dateTo'>): string[] {
  if (!event.date) return []
  const start = parseIso(event.date)
  const end = event.dateTo && event.dateTo > event.date ? parseIso(event.dateTo) : start
  const out: string[] = []
  for (const d = new Date(start); d <= end && out.length < MAX_DAYS; d.setDate(d.getDate() + 1)) out.push(toIso(d))
  return out
}

export function todayIso(): string {
  return toIso(new Date())
}

const tag = (l: Locale) => (l === 'de' ? 'de-DE' : 'en-GB')

/** "Sat 14" */
export function formatDayShort(iso: string, locale: Locale): string {
  const d = parseIso(iso)
  const wd = d.toLocaleDateString(tag(locale), { weekday: 'short' }).replace(/\.$/, '')
  return `${wd} ${d.getDate()}`
}

/** "Saturday, 14 Dec" */
export function formatDayLong(iso: string, locale: Locale): string {
  return parseIso(iso).toLocaleDateString(tag(locale), { weekday: 'long', day: 'numeric', month: 'short' })
}

/** "5 min ago" / "vor 5 Min." — null under a minute (caller shows "just now"). */
export function relativeTime(iso: string, now: number, locale: Locale): string | null {
  const diff = Math.round((new Date(iso).getTime() - now) / 1000) // negative = past
  const abs = Math.abs(diff)
  if (abs < 60) return null
  const rtf = new Intl.RelativeTimeFormat(tag(locale), { numeric: 'auto', style: 'short' })
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
  return rtf.format(Math.round(diff / 86400), 'day')
}

/** Re-renders every `ms` so relative times ("5 min ago") stay current. Starts at 0 until mounted (no SSR mismatch). */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(0)
  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}
