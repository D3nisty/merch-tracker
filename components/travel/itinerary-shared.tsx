'use client'

// Shared bits for the travel itinerary surfaces (timetable, calendar, city
// planner, item dialog): kind metadata, date helpers, small presentational
// pieces (assignee chips, attachment strip, done checkbox).
import { useEffect, useState } from 'react'
import {
  Check, ExternalLink, FileText, MapPin, NotebookPen, ShoppingBag, Ticket, TrainFront, UtensilsCrossed, X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { initial, personColorClass } from '@/lib/person-color'
import type { Locale } from '@/lib/i18n'
import type { Event, ItineraryAssignee, ItineraryAttachment, ItineraryItem, ItineraryKind, Location } from '@/stores/events'

export const KINDS: ItineraryKind[] = ['activity', 'ticket', 'food', 'transport', 'shopping', 'note']

export const KIND_META: Record<ItineraryKind, { icon: LucideIcon; text: string; accent: string; chip: string }> = {
  activity: { icon: MapPin, text: 'text-sky', accent: 'bg-sky', chip: 'bg-sky/12' },
  ticket: { icon: Ticket, text: 'text-planned', accent: 'bg-planned', chip: 'bg-planned/12' },
  food: { icon: UtensilsCrossed, text: 'text-orange-400', accent: 'bg-orange-400', chip: 'bg-orange-400/12' },
  transport: { icon: TrainFront, text: 'text-conv', accent: 'bg-conv', chip: 'bg-conv/12' },
  shopping: { icon: ShoppingBag, text: 'text-bought', accent: 'bg-bought', chip: 'bg-bought/12' },
  note: { icon: NotebookPen, text: 'text-muted-foreground', accent: 'bg-slate-500', chip: 'bg-muted' },
}

export function kindMeta(k: ItineraryKind | string) {
  return KIND_META[k as ItineraryKind] ?? KIND_META.activity
}

/** i18n key for a kind label, e.g. `planner.kindTicket`. */
export function kindLabelKey(k: ItineraryKind) {
  return `planner.kind${k.charAt(0).toUpperCase()}${k.slice(1)}`
}

// ── dates ───────────────────────────────────────────────────────────────
export const localeTag = (l: Locale) => (l === 'de' ? 'de-DE' : 'en-GB')

export function isoOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Local-midnight Date for a yyyy-mm-dd string (never UTC — avoids off-by-one days). */
export function parseISODate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
}

export function fmtDate(iso: string, locale: Locale, opts: Intl.DateTimeFormatOptions) {
  return parseISODate(iso).toLocaleDateString(localeTag(locale), opts)
}

export function addDays(iso: string, n: number) {
  const d = parseISODate(iso)
  d.setDate(d.getDate() + n)
  return isoOf(d)
}

/**
 * Today's local date — set after mount so server and first client render
 * agree (avoids a hydration mismatch). Empty string until then.
 */
export function useTodayISO() {
  const [today, setToday] = useState('')
  useEffect(() => { setToday(isoOf(new Date())) }, [])
  return today
}

export function toMinutes(t?: string | null): number | null {
  if (!t) return null
  const [h, m] = t.split(':').map(Number)
  if (!Number.isFinite(h)) return null
  return h! * 60 + (m || 0)
}

export function minutesToTime(min: number) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Effective day range for the schedule views: the trip's own dates, unless
 * no planned day falls inside them (stale dates) — then the span of planned
 * days, so the plan stays visible / jumpable. Null when there's nothing.
 */
export function effectiveRange(event: Event, plannedDates: string[]): [string, string] | null {
  const dates = [...plannedDates].sort()
  if (event.date) {
    const ts = event.date
    const te = event.dateTo && event.dateTo > ts ? event.dateTo : ts
    const anyInside = dates.some((d) => d >= ts && d <= te)
    if (anyInside || !dates.length) return [ts, te]
    return [dates[0]!, dates[dates.length - 1]!]
  }
  if (!dates.length) return null
  return [dates[0]!, dates[dates.length - 1]!]
}

// ── data ────────────────────────────────────────────────────────────────
/** Travel stops (convention halls never carry an itinerary). */
export function travelCities(event: Event): Location[] {
  return (event.locations ?? []).filter((l) => l.type !== 'hall')
}

export interface CityItem { item: ItineraryItem; city: Location }

export function allItineraryItems(event: Event): CityItem[] {
  const out: CityItem[] = []
  for (const city of travelCities(event)) for (const item of city.itinerary ?? []) out.push({ item, city })
  return out
}

export const isImagePath = (p: string | null | undefined) => !!p && /\.(png|jpe?g|gif|webp|heic|avif)(\?|$)/i.test(p)

/** Attachments incl. the legacy single-file columns when no list rows exist. */
export function itemAttachments(item: ItineraryItem): ItineraryAttachment[] {
  if (item.attachments?.length) return item.attachments
  if (item.attachmentPath) {
    return [{ id: `legacy-${item.id}`, itemId: item.id, path: item.attachmentPath, name: item.attachmentName ?? 'file', sortOrder: 0, createdAt: item.createdAt }]
  }
  return []
}

export function shortName(name: string, max = 18) {
  return name.length > max ? `${name.slice(0, max - 2)}…` : name
}

// ── presentational ──────────────────────────────────────────────────────
export function PersonDot({ name, color, className }: { name: string; color: string | null; className?: string }) {
  return (
    <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white', personColorClass(color), className)}>
      {initial(name)}
    </span>
  )
}

export function AssigneeChips({ assignees, className }: { assignees?: ItineraryAssignee[]; className?: string }) {
  if (!assignees?.length) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {assignees.map((a) => (
        <span key={a.id} className="inline-flex items-center gap-1 rounded-full border border-border-soft bg-surface-2 py-0.5 pl-0.5 pr-2 text-[11px] text-muted-foreground">
          <PersonDot name={a.name} color={a.color} />
          {a.name}
        </span>
      ))}
    </div>
  )
}

/** Ticket / QR thumbnails + document chips + the item's link. Clicks don't bubble (rows are clickable). */
export function AttachmentStrip({ item, openTicketLabel, openLinkLabel, onRemove, className }: {
  item: ItineraryItem
  openTicketLabel: string
  openLinkLabel: string
  onRemove?: (a: ItineraryAttachment) => void
  className?: string
}) {
  const atts = itemAttachments(item)
  if (!atts.length && !item.url) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)} onClick={(e) => e.stopPropagation()}>
      {atts.map((a) => (
        <span key={a.id} className="group/att relative">
          <a href={a.path} target="_blank" rel="noopener noreferrer" title={a.name} className="block">
            {isImagePath(a.path)
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={a.path} alt={a.name} className="size-14 rounded-lg border border-border object-cover transition-transform hover:scale-105" />
              : (
                <span className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[11px] font-medium text-bought hover:border-bought">
                  <FileText className="size-3.5" />{atts.length > 1 ? shortName(a.name) : openTicketLabel}
                </span>
              )}
          </a>
          {onRemove && !a.id.startsWith('legacy-') && (
            <button
              type="button"
              aria-label="Remove"
              onClick={() => onRemove(a)}
              className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-must text-white shadow sm:opacity-0 sm:group-hover/att:opacity-100"
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      {item.url && (
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-[11.5px] font-medium text-sky hover:underline">
          <ExternalLink className="size-3.5" />{openLinkLabel}
        </a>
      )}
    </div>
  )
}

/** Square "done" checkbox with a 44px touch target. */
export function DoneCheck({ done, disabled, onToggle, label }: { done: boolean; disabled?: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onToggle() }}
      className="-m-2.5 flex size-10 shrink-0 items-center justify-center rounded-lg disabled:cursor-default max-sm:-m-3 max-sm:size-11"
    >
      <span className={cn(
        'flex size-[18px] items-center justify-center rounded-[5px] transition-colors',
        done ? 'bg-bought text-on-accent' : 'border-2 border-border',
        !disabled && !done && 'hover:border-bought',
      )}>
        {done && <Check className="size-3" strokeWidth={3} />}
      </span>
    </button>
  )
}
