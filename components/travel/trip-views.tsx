'use client'

// Travel schedule views on the event page: the day-by-day timetable (also
// the "Today" view via `focusToday`) and the day-column calendar grid.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, ChevronDown, Flag, MapPin, Plus, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT, type Locale } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useEventsStore, type Event, type ItineraryItem, type Location } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { ItineraryItemDialog } from './itinerary-item-dialog'
import {
  AssigneeChips, AttachmentStrip, DoneCheck, allItineraryItems, effectiveRange, fmtDate, isoOf, kindMeta,
  minutesToTime, parseISODate, toMinutes, travelCities, useTodayISO,
} from './itinerary-shared'

// ── shared dialog state ─────────────────────────────────────────────────
interface DialogState { open: boolean; item: ItineraryItem | null; date: string | null; time: string | null }
const CLOSED: DialogState = { open: false, item: null, date: null, time: null }

function useItemDialog() {
  const [state, setState] = useState<DialogState>(CLOSED)
  return {
    state,
    openAdd: (date?: string | null, time?: string | null) => setState({ open: true, item: null, date: date ?? null, time: time ?? null }),
    openEdit: (item: ItineraryItem) => setState({ open: true, item, date: null, time: null }),
    onOpenChange: (o: boolean) => setState((s) => ({ ...s, open: o })),
  }
}

function AddButton({ onClick, label, className }: { onClick: () => void; label: string; className?: string }) {
  return (
    <Button onClick={onClick} className={cn('h-10 font-bold grad-primary', className)}>
      <Plus />{label}
    </Button>
  )
}

// ════════════════════════════════════════════════════════════════════════
// Timetable
// ════════════════════════════════════════════════════════════════════════

type Entry =
  | { type: 'stay'; key: string; city: Location; date: string }
  | { type: 'item'; key: string; city: Location; item: ItineraryItem }

interface DayGroup { date: string; entries: Entry[]; isNext?: boolean; emptyToday?: boolean }

/** Day-by-day schedule. `focusToday` = the "Today" view (today + next planned day). */
export function TripTimetable({ event, focusToday }: { event: Event; focusToday?: boolean }) {
  const { t, locale } = useT()
  const canEdit = !!event.canEdit
  const hasCity = travelCities(event).length > 0
  const canAdd = canEdit && hasCity
  const todayISO = useTodayISO()
  const dlg = useItemDialog()
  const [showCal, setShowCal] = useState(true)
  const [flash, setFlash] = useState('')
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(flashTimer.current), [])

  // One flat list across every city + a "stay begins" marker on each city's start date.
  const dayGroups = useMemo<DayGroup[]>(() => {
    const map = new Map<string, Entry[]>()
    const push = (k: string, e: Entry) => { if (!map.has(k)) map.set(k, []); map.get(k)!.push(e) }
    for (const city of travelCities(event)) {
      if (city.dateFrom) push(city.dateFrom, { type: 'stay', key: `stay-${city.id}`, city, date: city.dateFrom })
      for (const item of city.itinerary ?? []) push(item.date || '', { type: 'item', key: item.id, city, item })
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0] < b[0] ? -1 : 1))
      .map(([date, list]) => ({
        date,
        entries: list.sort((x, y) => {
          if (x.type === 'stay' && y.type !== 'stay') return -1
          if (y.type === 'stay' && x.type !== 'stay') return 1
          if (x.type === 'item' && y.type === 'item') {
            return (x.item.time || '').localeCompare(y.item.time || '') || x.item.sortOrder - y.item.sortOrder
          }
          return 0
        }),
      }))
  }, [event])

  const hasAny = dayGroups.some((g) => g.entries.some((e) => e.type === 'item'))
  const entryDates = useMemo(() => new Set(dayGroups.filter((g) => g.date && g.entries.some((e) => e.type === 'item')).map((g) => g.date)), [dayGroups])

  // "Today" focus: today's group (or a placeholder) + the next planned day.
  const todayCities = travelCities(event).filter((l) => l.dateFrom && todayISO >= l.dateFrom && todayISO <= (l.dateTo || l.dateFrom))
  const groups: DayGroup[] = useMemo(() => {
    if (!focusToday) return dayGroups
    if (!todayISO) return []
    const today = dayGroups.find((g) => g.date === todayISO)
    const next = dayGroups.find((g) => g.date && g.date > todayISO && g.entries.some((e) => e.type === 'item'))
    const out: DayGroup[] = [today ?? { date: todayISO, entries: [], emptyToday: true }]
    if (next) out.push({ ...next, isNext: true })
    return out
  }, [focusToday, dayGroups, todayISO])

  function scrollToDay(iso: string) {
    const el = document.getElementById(`ttday-${iso}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setFlash(iso)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash((f) => (f === iso ? '' : f)), 1600)
  }

  async function toggleDone(item: ItineraryItem) {
    try { await useEventsStore.getState().updateItineraryItem(item.id, { done: !item.done }) } catch (e) { toast.error(errorMessage(e)) }
  }

  const range = effectiveRange(event, [...entryDates])

  return (
    <div>
      {focusToday ? (
        <div className="relative mb-5 overflow-hidden rounded-2xl border border-sky/20 p-4 cover-travel sm:p-5">
          <Sun aria-hidden className="pointer-events-none absolute -right-4 -top-6 size-28 text-sky/10" />
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-sky">{t('today.today')}</div>
              <div className="mt-0.5 font-display text-xl font-bold text-white">
                {todayISO ? fmtDate(todayISO, locale, { weekday: 'long', day: 'numeric', month: 'long' }) : '—'}
              </div>
              {todayCities.length > 0 && (
                <div className="mt-1 flex items-center gap-1.5 text-sm text-white/70">
                  <MapPin className="size-3.5 text-sky" />
                  <span>{t('today.inCity')} <b className="text-white">{todayCities.map((c) => c.name).join(', ')}</b></span>
                </div>
              )}
            </div>
            {canAdd && <AddButton onClick={() => dlg.openAdd(todayISO || null)} label={t('timetable.add')} />}
          </div>
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between gap-2">
            {range ? (
              <Button variant="outline" className="h-10 text-muted-foreground" onClick={() => setShowCal((v) => !v)} aria-expanded={showCal}>
                <CalendarDays className="text-sky" />{t('timetable.jumpToDay')}
                <ChevronDown className={cn('transition-transform', showCal && 'rotate-180')} />
              </Button>
            ) : <span />}
            {canAdd && <AddButton onClick={() => dlg.openAdd(null)} label={t('timetable.add')} />}
          </div>
          {showCal && range && (
            <JumpCalendar range={range} event={event} entryDates={entryDates} todayISO={todayISO} locale={locale} onPick={scrollToDay} />
          )}
        </>
      )}

      {!focusToday && !hasAny ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-border px-4 py-14 text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-accent"><CalendarDays className="size-6 text-sky" /></div>
          <p className="font-semibold">{t('timetable.empty')}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t('timetable.emptyHint')}</p>
          {canAdd && <AddButton onClick={() => dlg.openAdd(null)} label={t('timetable.add')} className="mt-5" />}
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section
              key={g.date || 'anytime'}
              id={`ttday-${g.date || 'anytime'}`}
              className={cn('scroll-mt-24 rounded-2xl transition-shadow duration-500', g.date && flash === g.date && 'ring-2 ring-sky ring-offset-4 ring-offset-background')}
            >
              <DayHeader group={g} locale={locale} t={t} onAdd={canAdd && g.date ? () => dlg.openAdd(g.date) : undefined} />
              {g.emptyToday ? (
                <div className="rounded-2xl border border-dashed border-border bg-card px-4 py-8 text-center">
                  <p className="text-sm text-muted-foreground">{t('today.nothing')}</p>
                  {canAdd && (
                    <Button variant="outline" className="mt-4 h-10 border-sky/40 text-sky hover:bg-sky/10 hover:text-sky" onClick={() => dlg.openAdd(todayISO || null)}>
                      <Plus />{t('timetable.add')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {g.entries.map((e) => e.type === 'stay' ? (
                    <div key={e.key} className="flex items-center gap-2 px-1 py-1">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-sky/12"><Flag className="size-3.5 text-sky" /></span>
                      <span className="text-sm font-semibold text-sky">{e.city.name}</span>
                      <span className="text-xs text-faint">{t('timetable.inCity')}</span>
                    </div>
                  ) : (
                    <EntryRow
                      key={e.key}
                      item={e.item}
                      cityName={e.city.name}
                      canEdit={canEdit}
                      locale={locale}
                      t={t}
                      onOpen={() => dlg.openEdit(e.item)}
                      onToggle={() => toggleDone(e.item)}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      <ItineraryItemDialog
        open={dlg.state.open}
        onOpenChange={dlg.onOpenChange}
        event={event}
        item={dlg.state.item}
        defaultDate={dlg.state.date}
        defaultTime={dlg.state.time}
      />
    </div>
  )
}

type TFn = (k: string, v?: Record<string, string | number>) => string

function DayHeader({ group, locale, t, onAdd }: { group: DayGroup; locale: Locale; t: TFn; onAdd?: () => void }) {
  const count = group.entries.filter((e) => e.type === 'item').length
  return (
    <div className="mb-2.5 flex items-center gap-3">
      {group.date ? (
        <div className="flex items-center gap-2.5">
          <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-xl border border-border bg-card leading-none">
            <span className="text-[9px] font-semibold uppercase text-faint">{fmtDate(group.date, locale, { month: 'short' })}</span>
            <span className="font-display text-[15px] font-bold">{parseISODate(group.date).getDate()}</span>
          </span>
          <div className="min-w-0">
            {group.isNext && <div className="text-[10px] font-bold uppercase tracking-wider text-planned">{t('today.nextUp')}</div>}
            <h3 className="text-sm font-bold">{fmtDate(group.date, locale, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          </div>
        </div>
      ) : (
        <h3 className="text-sm font-bold">{t('planner.anytime')}</h3>
      )}
      {count > 0 && <span className="mono rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{count}</span>}
      <div className="h-px flex-1 bg-border-soft" />
      {onAdd && (
        <button type="button" onClick={onAdd} title={t('timetable.addOnDay')} aria-label={t('timetable.addOnDay')} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-faint transition-colors hover:bg-sky/10 hover:text-sky max-sm:size-11">
          <Plus className="size-4" />
        </button>
      )}
    </div>
  )
}

function EntryRow({ item, cityName, canEdit, locale, t, onOpen, onToggle }: {
  item: ItineraryItem
  cityName: string
  canEdit: boolean
  locale: Locale
  t: TFn
  onOpen: () => void
  onToggle: () => void
}) {
  const m = kindMeta(item.kind)
  const Icon = m.icon
  const transport = item.kind === 'transport'
  return (
    <div
      role={canEdit ? 'button' : undefined}
      tabIndex={canEdit ? 0 : undefined}
      onClick={canEdit ? onOpen : undefined}
      onKeyDown={canEdit ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() } : undefined}
      className={cn(
        'relative flex gap-3 overflow-hidden rounded-xl border border-border bg-card py-3 pl-4 pr-3 transition-colors',
        canEdit && 'cursor-pointer hover:border-sky/50 focus-visible:border-sky focus-visible:outline-none',
      )}
    >
      <span className={cn('absolute inset-y-0 left-0 w-1', m.accent)} />
      <div className="mono w-11 shrink-0 pt-0.5 text-right text-[11px] leading-tight text-muted-foreground">
        {item.time ? (
          <>
            <div className="font-semibold text-foreground">{item.time}</div>
            {transport && item.endTime && <div className="text-faint">{item.endTime}</div>}
          </>
        ) : <span className="text-faint">—</span>}
      </div>
      <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', m.chip)}><Icon className={cn('size-3.5', m.text)} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn('text-sm font-medium', item.done && 'text-muted-foreground line-through')}>{item.title}</span>
          <span className="rounded-md bg-sky/12 px-1.5 py-0.5 text-[10px] font-medium text-sky">{cityName}</span>
          {item.price != null && <span className="mono text-[11px] text-planned">{formatMoney(item.price, item.currency || 'EUR', locale)}</span>}
        </div>
        {transport && (item.fromLoc || item.toLoc) && (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-conv">
            <span>{item.fromLoc || '?'}</span><ArrowRight className="size-3" /><span>{item.toLoc || '?'}</span>
          </div>
        )}
        {item.notes && <p className="mt-0.5 whitespace-pre-line text-xs text-muted-foreground">{item.notes}</p>}
        <AssigneeChips assignees={item.assignees} className="mt-1.5" />
        <AttachmentStrip item={item} openTicketLabel={t('planner.openTicket')} openLinkLabel={t('planner.openLink')} className="mt-1.5" />
      </div>
      <DoneCheck done={item.done} disabled={!canEdit} onToggle={onToggle} label={item.title} />
    </div>
  )
}

/** Month grid(s) over the trip range; days with entries glow and jump on click. */
function JumpCalendar({ range, event, entryDates, todayISO, locale, onPick }: {
  range: [string, string]
  event: Event
  entryDates: Set<string>
  todayISO: string
  locale: Locale
  onPick: (iso: string) => void
}) {
  const tag = locale === 'de' ? 'de-DE' : 'en-GB'
  // 2024-01-01 is a Monday → Monday-first localized short names.
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(tag, { weekday: 'narrow' }))
  const tripStart = event.date
  const tripEnd = event.dateTo && event.date && event.dateTo > event.date ? event.dateTo : event.date
  const inTrip = (iso: string) => !!tripStart && iso >= tripStart && iso <= (tripEnd ?? tripStart)

  const months: { label: string; cells: (string | null)[] }[] = []
  const [sy, sm] = range[0].split('-').map(Number)
  const [ey, em] = range[1].split('-').map(Number)
  let y = sy!, m = sm! - 1
  while ((y < ey! || (y === ey && m <= em! - 1)) && months.length < 24) {
    const first = new Date(y, m, 1)
    const days = new Date(y, m + 1, 0).getDate()
    const cells: (string | null)[] = Array.from({ length: (first.getDay() + 6) % 7 }, () => null)
    for (let d = 1; d <= days; d++) cells.push(isoOf(new Date(y, m, d)))
    months.push({ label: first.toLocaleDateString(tag, { month: 'long', year: 'numeric' }), cells })
    m++
    if (m > 11) { m = 0; y++ }
  }

  return (
    <div className="mb-6 flex snap-x gap-6 overflow-x-auto rounded-2xl border border-border bg-card p-4">
      {months.map((mo) => (
        <div key={mo.label} className="shrink-0 snap-start">
          <div className="mb-2 text-xs font-bold">{mo.label}</div>
          <div className="grid grid-cols-7 gap-1">
            {weekdays.map((w, i) => <div key={i} className="w-9 text-center text-[10px] uppercase text-faint">{w}</div>)}
            {mo.cells.map((iso, i) => {
              if (!iso) return <div key={i} className="size-9" />
              const has = entryDates.has(iso)
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={!has}
                  onClick={() => onPick(iso)}
                  aria-label={iso}
                  className={cn(
                    'flex size-9 items-center justify-center rounded-lg text-xs transition-all',
                    has
                      ? 'bg-sky/25 font-bold text-sky shadow-[0_0_10px_-1px_rgba(56,189,248,0.75)] hover:bg-sky hover:text-on-accent hover:shadow-[0_0_16px_0_rgba(56,189,248,0.95)]'
                      : inTrip(iso) ? 'cursor-default text-muted-foreground' : 'cursor-default text-faint/60',
                    iso === todayISO && 'ring-1 ring-sky',
                  )}
                >
                  {parseISODate(iso).getDate()}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════
// Calendar
// ════════════════════════════════════════════════════════════════════════

const HOUR_H = 48       // px per hour
const DEFAULT_DUR = 60  // minutes for entries without an end time
const COL_W = 164       // px per day column
const AXIS_W = 48

/** Start/end minutes of a timed entry (transport uses its arrival; overnight legs run to midnight). */
function span(item: ItineraryItem) {
  const s = toMinutes(item.time)!
  const e = item.kind === 'transport' && item.endTime ? (toMinutes(item.endTime) ?? s + DEFAULT_DUR) : s + DEFAULT_DUR
  return { s, e: e <= s ? 24 * 60 : e }
}

/** Day-column time grid with positioned blocks. */
export function TripCalendar({ event }: { event: Event }) {
  const { t, locale } = useT()
  const canEdit = !!event.canEdit
  const canAdd = canEdit && travelCities(event).length > 0
  const todayISO = useTodayISO()
  const dlg = useItemDialog()
  const scroller = useRef<HTMLDivElement>(null)
  const [nowMin, setNowMin] = useState<number | null>(null)

  const all = useMemo(() => allItineraryItems(event), [event])
  const hasAny = all.length > 0

  const dayList = useMemo(() => {
    const range = effectiveRange(event, [...new Set(all.filter((x) => x.item.date).map((x) => x.item.date!))])
    if (!range) return []
    const out: string[] = []
    const d = parseISODate(range[0])
    const end = parseISODate(range[1])
    for (let guard = 0; d <= end && guard < 400; guard++) { out.push(isoOf(d)); d.setDate(d.getDate() + 1) }
    return out
  }, [event, all])

  const bounds = useMemo(() => {
    let mn = Infinity, mx = -Infinity
    for (const { item } of all) {
      if (!item.time || toMinutes(item.time) == null) continue
      const { s, e } = span(item)
      mn = Math.min(mn, s); mx = Math.max(mx, e)
    }
    if (!Number.isFinite(mn)) return { start: 8, end: 20 }
    return { start: Math.max(0, Math.min(8, Math.floor(mn / 60))), end: Math.min(24, Math.max(20, Math.ceil(mx / 60))) }
  }, [all])
  const hours = Array.from({ length: bounds.end - bounds.start + 1 }, (_, i) => bounds.start + i)
  const gridH = (bounds.end - bounds.start) * HOUR_H

  // Timed blocks per day with greedy lane layout for overlaps.
  const timedByDay = useMemo(() => {
    const out = new Map<string, { item: ItineraryItem; city: string; top: number; height: number; left: number; width: number }[]>()
    for (const iso of dayList) {
      const blocks = all
        .filter((x) => x.item.date === iso && x.item.time && toMinutes(x.item.time) != null)
        .map((x) => { const { s, e } = span(x.item); return { ...x, s, e: Math.max(e, s + 20) } })
        .sort((a, b) => a.s - b.s || a.e - b.e)
      const laneEnds: number[] = []
      const placed = blocks.map((b) => {
        let lane = laneEnds.findIndex((end) => end <= b.s)
        if (lane === -1) { lane = laneEnds.length; laneEnds.push(b.e) } else laneEnds[lane] = b.e
        return { ...b, lane }
      })
      const lanes = Math.max(1, laneEnds.length)
      out.set(iso, placed.map((b) => ({
        item: b.item,
        city: b.city.name,
        top: ((b.s - bounds.start * 60) / 60) * HOUR_H,
        height: Math.max(24, ((b.e - b.s) / 60) * HOUR_H - 2),
        left: (b.lane / lanes) * 100,
        width: 100 / lanes,
      })))
    }
    return out
  }, [all, dayList, bounds.start])

  const untimed = (iso: string) => all.filter((x) => x.item.date === iso && !x.item.time)
  const hasUntimed = all.some((x) => x.item.date && !x.item.time && dayList.includes(x.item.date))
  const dayHas = (iso: string) => all.some((x) => x.item.date === iso)

  function jumpTo(iso: string, smooth = true) {
    const col = document.getElementById(`calcol-${iso}`)
    const sc = scroller.current
    if (!col || !sc) return
    sc.scrollTo({ left: col.offsetLeft - AXIS_W, behavior: smooth ? 'smooth' : 'auto' })
  }

  // Land on today (if in range) or the first planned day — once.
  const landed = useRef(false)
  useEffect(() => {
    if (landed.current || !todayISO || !dayList.length) return
    landed.current = true
    const d = new Date()
    setNowMin(d.getHours() * 60 + d.getMinutes())
    const target = dayList.includes(todayISO) ? todayISO : all.map((x) => x.item.date).filter(Boolean).sort()[0]
    if (target) requestAnimationFrame(() => jumpTo(target, false))
  }, [todayISO, dayList, all])

  function slotClick(e: React.MouseEvent<HTMLDivElement>, iso: string) {
    if (!canAdd) return
    const rect = e.currentTarget.getBoundingClientRect()
    const min = bounds.start * 60 + Math.floor(((e.clientY - rect.top) / HOUR_H) * 2) * 30
    dlg.openAdd(iso, minutesToTime(Math.max(0, Math.min(23 * 60 + 30, min))))
  }

  const dialog = (
    <ItineraryItemDialog
      open={dlg.state.open}
      onOpenChange={dlg.onOpenChange}
      event={event}
      item={dlg.state.item}
      defaultDate={dlg.state.date}
      defaultTime={dlg.state.time}
    />
  )

  if (!hasAny || !dayList.length) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-border px-4 py-14 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-accent"><CalendarDays className="size-6 text-sky" /></div>
        <p className="font-semibold">{t('calendar.empty')}</p>
        {canAdd && <AddButton onClick={() => dlg.openAdd(null)} label={t('timetable.add')} className="mt-5" />}
        {dialog}
      </div>
    )
  }

  return (
    <div>
      {/* quick nav */}
      <div className="mb-3 flex items-center gap-2">
        <div className="-mx-1 flex flex-1 items-center gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none">
          {dayList.map((iso) => (
            <button
              key={iso}
              type="button"
              onClick={() => jumpTo(iso)}
              className={cn(
                'flex min-h-11 w-12 shrink-0 flex-col items-center justify-center rounded-xl border py-1 transition-colors',
                iso === todayISO ? 'border-sky bg-sky/12 text-sky' : 'border-border text-muted-foreground hover:border-sky/50 hover:text-foreground',
              )}
            >
              <span className="text-[9px] uppercase tracking-wide">{fmtDate(iso, locale, { weekday: 'short' })}</span>
              <span className="text-sm font-bold leading-none">{parseISODate(iso).getDate()}</span>
              <span className={cn('mt-0.5 size-1 rounded-full', dayHas(iso) ? 'bg-sky shadow-[0_0_5px_rgba(56,189,248,0.9)]' : 'bg-transparent')} />
            </button>
          ))}
        </div>
        {canAdd && (
          <Button onClick={() => dlg.openAdd(null)} className="h-11 shrink-0 font-bold grad-primary" aria-label={t('timetable.add')}>
            <Plus /><span className="hidden sm:inline">{t('timetable.add')}</span>
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div ref={scroller} className="relative overflow-x-auto">
          <div className="min-w-max">
            {/* day headers */}
            <div className="flex border-b border-border-soft">
              <div className="sticky left-0 z-20 shrink-0 border-r border-border-soft bg-card" style={{ width: AXIS_W }} />
              {dayList.map((iso) => (
                <div key={iso} className={cn('shrink-0 border-r border-border-soft px-2 py-2 text-center', iso === todayISO && 'bg-sky/10')} style={{ width: COL_W }}>
                  <div className="text-[10px] uppercase tracking-wide text-faint">{fmtDate(iso, locale, { weekday: 'short' })}</div>
                  <div className={cn('text-sm font-bold', iso === todayISO && 'text-sky')}>{fmtDate(iso, locale, { day: 'numeric', month: 'short' })}</div>
                </div>
              ))}
            </div>

            {/* all-day band */}
            {hasUntimed && (
              <div className="flex border-b border-border-soft">
                <div className="sticky left-0 z-20 flex shrink-0 items-center justify-end border-r border-border-soft bg-card pr-1.5 text-[9px] uppercase text-faint" style={{ width: AXIS_W }}>
                  {t('calendar.allDay')}
                </div>
                {dayList.map((iso) => (
                  <div key={iso} className="min-h-8 shrink-0 space-y-1 border-r border-border-soft p-1" style={{ width: COL_W }}>
                    {untimed(iso).map(({ item }) => {
                      const m = kindMeta(item.kind)
                      const Icon = m.icon
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => dlg.openEdit(item)}
                          className="relative flex min-h-7 w-full items-center gap-1 overflow-hidden rounded-md border border-border bg-surface-2 py-0.5 pl-2 pr-1.5 text-left enabled:hover:border-sky/50 disabled:cursor-default"
                        >
                          <span className={cn('absolute inset-y-0 left-0 w-1', m.accent)} />
                          <Icon className={cn('size-3 shrink-0', m.text)} />
                          <span className={cn('truncate text-[11px]', item.done && 'text-muted-foreground line-through')}>{item.title}</span>
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            )}

            {/* time grid */}
            <div className="flex">
              <div className="sticky left-0 z-20 shrink-0 border-r border-border-soft bg-card" style={{ width: AXIS_W, height: gridH }}>
                {hours.map((h) => (
                  <div key={h} className="mono absolute right-1.5 -translate-y-1/2 text-[10px] text-faint" style={{ top: (h - bounds.start) * HOUR_H }}>
                    {h > bounds.start && `${String(h).padStart(2, '0')}:00`}
                  </div>
                ))}
              </div>
              {dayList.map((iso) => (
                <div
                  key={iso}
                  id={`calcol-${iso}`}
                  className={cn('relative shrink-0 border-r border-border-soft', iso === todayISO && 'bg-sky/5', canAdd && 'cursor-copy')}
                  style={{ width: COL_W, height: gridH }}
                  onClick={(e) => slotClick(e, iso)}
                  title={canAdd ? t('timetable.addOnDay') : undefined}
                >
                  {hours.map((h) => (
                    <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border-soft" style={{ top: (h - bounds.start) * HOUR_H }} />
                  ))}
                  {iso === todayISO && nowMin != null && nowMin >= bounds.start * 60 && nowMin <= bounds.end * 60 && (
                    <div className="pointer-events-none absolute inset-x-0 z-[15] h-0.5 bg-must" style={{ top: ((nowMin - bounds.start * 60) / 60) * HOUR_H }}>
                      <span className="absolute -left-1 -top-1 size-2.5 rounded-full bg-must" />
                    </div>
                  )}
                  {(timedByDay.get(iso) ?? []).map((b) => {
                    const m = kindMeta(b.item.kind)
                    const Icon = m.icon
                    return (
                      <button
                        key={b.item.id}
                        type="button"
                        onClick={(e) => { e.stopPropagation(); if (canEdit) dlg.openEdit(b.item) }}
                        className={cn(
                          'absolute z-10 overflow-hidden rounded-md border border-border bg-surface-2 py-0.5 pl-2 pr-1.5 text-left shadow-sm transition',
                          canEdit ? 'cursor-pointer hover:z-20 hover:border-sky/60' : 'cursor-default',
                          b.item.done && 'opacity-60',
                        )}
                        style={{ top: b.top, height: b.height, left: `calc(${b.left}% + 1px)`, width: `calc(${b.width}% - 3px)` }}
                      >
                        <span className={cn('absolute inset-y-0 left-0 w-1', m.accent)} />
                        <div className="flex items-center gap-1">
                          <Icon className={cn('size-3 shrink-0', m.text)} />
                          <span className="mono truncate text-[9.5px] text-faint">
                            {b.item.time}{b.item.kind === 'transport' && b.item.endTime && `–${b.item.endTime}`}
                          </span>
                        </div>
                        <div className={cn('text-[11px] font-medium leading-tight', b.height > 34 ? 'line-clamp-2' : 'truncate', b.item.done && 'line-through')}>{b.item.title}</div>
                        {b.item.kind === 'transport' && (b.item.fromLoc || b.item.toLoc)
                          ? <div className="truncate text-[9.5px] text-conv">{b.item.fromLoc || '?'} → {b.item.toLoc || '?'}</div>
                          : b.height > 48 && <div className="truncate text-[9px] text-faint">{b.city}</div>}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {dialog}
    </div>
  )
}
