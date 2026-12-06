'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Check, ChevronLeft, Compass, Crosshair, Flag, ImageUp, PartyPopper, Plus, Route as RouteIcon, RotateCw, ScanText, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useAuth } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { useEvents, useEventsStore, type Booth } from '@/stores/events'
import { useLiveEvent, useLoadEvent } from '@/hooks/use-load-event'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { HallPlan } from '@/components/hallplan/hall-plan'
import { BoothPanel } from '@/components/hallplan/booth-panel'
import { BoothDialog } from '@/components/hallplan/booth-dialog'
import { FloorPlanDialog } from '@/components/hallplan/floor-plan-dialog'
import { OcrSetupDialog } from '@/components/hallplan/ocr-setup-dialog'
import { hallFromBoothNr, planPages, type Rect } from '@/components/hallplan/layout'
import { buildRoute, stopStates, useRouteProgress, type RouteMapState, type RouteStop } from '@/components/hallplan/route'
import { RoutePanel, RouteProgress, RouteSheet } from '@/components/hallplan/route-panel'
import { PriceConverted } from '@/components/common/price-converted'
import { DayPicker } from '@/components/intel/day-picker'
import { eventDays, isUnavailable, todayIso } from '@/components/intel/intel'

export function HallPlanPage({ slug }: { slug: string }) {
  const { t } = useT()
  // Live refresh runs inside HallPlanLoaded so it can pause while layout dialogs are open.
  const { event, status } = useLoadEvent(slug, { live: false })

  useEffect(() => {
    if (event?.name) document.title = `${t('hallplan.title')} — ${event.name}`
  }, [event?.name, t])

  if (status === 'loading' && !event) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
        <Skeleton className="mb-4 h-4 w-32" />
        <Skeleton className="mb-4 h-10 w-64" />
        <Skeleton className="h-[62vh] rounded-2xl" />
      </div>
    )
  }
  if (!event) {
    const error = status === 'error'
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
        <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent"><Compass className="size-7 text-conv" /></div>
        <h1 className="text-xl font-bold">{error ? t('event.loadFailed') : t('event.notFound')}</h1>
        {!error && <p className="mt-1 text-sm text-muted-foreground">{t('event.notFoundDesc')}</p>}
        <div className="mt-6 flex gap-2">
          {error && (
            <Button variant="outline" onClick={() => useEventsStore.getState().fetchEvent(slug).catch(e => toast.error(errorMessage(e)))}>
              <RotateCw />{t('event.retry')}
            </Button>
          )}
          <Button asChild className="grad-primary font-semibold"><Link href="/">{t('event.allEvents')}</Link></Button>
        </div>
      </div>
    )
  }
  return <HallPlanLoaded />
}

function HallPlanLoaded() {
  const { t, locale } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const store = useEvents()
  const { isLoggedIn, user } = useAuth()
  const setFab = useUiStore(s => s.setFab)
  const event = store.currentEvent!
  const slug = event.slug ?? event.id
  const locations = useMemo(() => event.locations ?? [], [event.locations])
  const canEdit = !!event.canEdit
  const canMark = isLoggedIn && !!event.viewerPersonId

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [floorOpen, setFloorOpen] = useState(false)
  const [ocrOpen, setOcrOpen] = useState(false)
  const [boothDlg, setBoothDlg] = useState<{ booth?: Booth; prefill?: { boothNr?: string; hallNr?: string; rect?: Rect } } | null>(null)
  const [deleting, setDeleting] = useState<Booth | null>(null)
  // Background refresh (booth status from the group, marks…), paused while editing the layout.
  useLiveEvent(slug, !floorOpen && !ocrOpen && !boothDlg)

  const hallParam = params.get('hall')
  const routeMode = params.get('route') === '1'
  const location = locations.find(l => l.id === hallParam) ?? locations[0]
  const navigate = (hall: string | undefined, route: boolean) => {
    const q = new URLSearchParams()
    if (hall) q.set('hall', hall)
    if (route) q.set('route', '1')
    const qs = q.toString()
    router.replace(`/events/${slug}/hallplan${qs ? `?${qs}` : ''}`, { scroll: false })
  }
  const setHall = (id: string) => {
    setSelectedId(null)
    navigate(id, routeMode)
  }

  // ── My route ───────────────────────────────────────────────────────
  const progress = useRouteProgress(event.id)
  const [picking, setPicking] = useState(false)
  const [focus, setFocus] = useState<{ boothId: string; seq: number } | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  // Day planning: All days, or one event day (booths planned for it + booths without a day).
  const days = useMemo(() => eventDays(event), [event])
  const [day, setDay] = useState<string | null>(null)
  const [today, setToday] = useState<string | undefined>(undefined)
  useEffect(() => {
    // After mount (no SSR mismatch): default to today when the event is on.
    const iso = todayIso()
    setToday(iso)
    if (days.includes(iso)) setDay(iso)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id])
  const routeDay = day && days.includes(day) ? day : null
  const route = useMemo(() => (routeMode ? buildRoute(locations, progress.start, routeDay) : null), [routeMode, locations, progress.start, routeDay])
  const states = useMemo(() => stopStates(route?.stops ?? [], progress.visited), [route, progress.visited])
  const completed = route ? route.stops.filter(s => { const st = states.get(s.booth.id); return st === 'visited' || st === 'done' }).length : 0
  const nextStop = route?.stops.find(s => states.get(s.booth.id) === 'next') ?? null
  const routePersonId = event.viewerPersonId ?? user?.personId ?? null

  const toggleRoute = () => {
    setPicking(false)
    setSelectedId(null)
    navigate(location?.id, !routeMode)
  }

  const focusStop = (s: RouteStop) => {
    setPicking(false)
    if (s.location.id !== location?.id) navigate(s.location.id, true)
    setSelectedId(s.booth.id)
    setFocus(f => ({ boothId: s.booth.id, seq: (f?.seq ?? 0) + 1 }))
    // Phone: collapse the sheet and bring the map back into view.
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSheetOpen(false)
      document.getElementById('route-map')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }
  }

  const markNextVisited = () => {
    if (!route || !nextStop) return
    progress.toggleVisited(nextStop.booth.id, true)
    const after = route.stops.find(s => s.booth.id !== nextStop.booth.id && !s.done && !progress.visited.has(s.booth.id) && !isUnavailable(s.booth.status))
    if (after && after.location.id === location?.id && after.pt) {
      setSelectedId(after.booth.id)
      setFocus(f => ({ boothId: after.booth.id, seq: (f?.seq ?? 0) + 1 }))
    }
  }

  const routeMap: RouteMapState | null = useMemo(() => {
    if (!route || !location) return null
    const byBooth: RouteMapState['byBooth'] = new Map()
    for (const s of route.stops) {
      if (s.location.id === location.id && s.pt) byBooth.set(s.booth.id, { n: s.n, state: states.get(s.booth.id) ?? 'stop' })
    }
    const st = progress.start
    return {
      byBooth,
      start: st && st.locationId === location.id ? { page: st.page, x: st.x, y: st.y } : null,
      picking,
      onPickStart: (page, pt) => {
        progress.setStart({ locationId: location.id, page, x: Math.round(pt.x), y: Math.round(pt.y) })
        setPicking(false)
        toast.success(t('route.startSet'))
      },
    }
  }, [route, location, states, progress.start, progress.setStart, picking, t])

  // Open (planned, not yet bought) total per booth for the viewer, discount-free gross.
  const openTotals = new Map<string, React.ReactNode>()
  if (route) {
    for (const s of route.stops) {
      if (s.done) continue
      const planned = store.getBoothPlannedByCurrency(s.booth.id, routePersonId)
      const paid = store.getBoothPaidByCurrency(s.booth.id, routePersonId)
      const entries = Object.entries(planned).map(([c, v]) => [c, v - (paid[c] ?? 0)] as const).filter(([, v]) => v > 0.0001)
      if (!entries.length) continue
      openTotals.set(s.booth.id, (
        <>
          {entries.map(([c, v]) => formatMoney(v, c, locale)).join(' · ')}
          {entries.length === 1 && <PriceConverted amount={entries[0]![1]} currency={entries[0]![0]} />}
        </>
      ))
    }
  }

  const selected = location?.booths?.find(b => b.id === selectedId) ?? null
  const hasPlan = !!location && planPages(location).length > 0
  const boothHref = (b: Booth) => `/events/${slug}/booth/${b.slug ?? b.id}`

  // Mobile "+" → the hall's natural next step for editors.
  useEffect(() => {
    if (routeMode) {
      setFab({ label: t('route.listTitle'), run: () => setSheetOpen(o => !o) })
      return () => setFab(null)
    }
    if (!canEdit || !location) { setFab(null); return }
    setFab(hasPlan
      ? { label: t('hallplan.addBooth'), run: () => setBoothDlg({}) }
      : { label: t('upload.uploadFloorPlan'), run: () => setFloorOpen(true) })
    return () => setFab(null)
  }, [routeMode, canEdit, hasPlan, location, setFab, t])

  const stats = useMemo(() => {
    const booths = location?.booths ?? []
    const products = booths.flatMap(b => b.products ?? [])
    const budget = new Map<string, number>()
    const spent = new Map<string, number>()
    for (const p of products) {
      if (p.price == null) continue
      const line = p.price * (p.quantity || 1)
      budget.set(p.currency, (budget.get(p.currency) ?? 0) + line)
      if (p.isPurchased) spent.set(p.currency, (spent.get(p.currency) ?? 0) + line)
    }
    const fmt = (m: Map<string, number>) => (m.size ? [...m].map(([c, v]) => formatMoney(v, c, locale, 0)).join(' · ') : '—')
    return {
      booths: booths.length,
      products: products.length,
      purchased: products.filter(p => p.isPurchased).length,
      budget: fmt(budget),
      spent: fmt(spent),
    }
  }, [location, locale])

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
      <Link href={`/events/${slug}`} className="mb-3 inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" />{event.name}
      </Link>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold lg:text-3xl">{routeMode ? t('route.title') : t('hallplan.title')}</h1>
          {location && <p className="mt-1 text-sm text-muted-foreground">{routeMode ? t('route.subtitle') : location.name}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {locations.length > 0 && (
            <Button
              variant="outline"
              className={cn('h-10 font-semibold', !routeMode && 'border-conv/50 text-conv hover:text-conv')}
              aria-pressed={routeMode}
              onClick={toggleRoute}
            >
              {routeMode ? <X /> : <RouteIcon />}{routeMode ? t('route.exit') : t('route.title')}
            </Button>
          )}
          {canEdit && location && !routeMode && (<>
            <Button variant="outline" className="h-10" onClick={() => setFloorOpen(true)}>
              <ImageUp />{location.floorPlanImage ? t('hallplan.replaceFloorPlan') : t('hallplan.floorPlan')}
            </Button>
            <Button variant="outline" className="h-10" onClick={() => setOcrOpen(true)}>
              <ScanText />{t('hallplan.setupHallPlan')}
            </Button>
            <Button className="grad-conv hidden h-10 font-semibold lg:inline-flex" onClick={() => setBoothDlg({})}>
              <Plus />{t('hallplan.addBooth')}
            </Button>
          </>)}
        </div>
      </div>

      {locations.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center text-sm text-muted-foreground">
          {t('hallplan.noHalls')}
        </div>
      ) : (
        <>
          {/* Hall switcher */}
          {locations.length > 1 && (
            <div className="mb-4 flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border-soft bg-card/60 p-1 scrollbar-none sm:w-fit">
              {locations.map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setHall(l.id)}
                  className={cn(
                    'flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors',
                    l.id === location?.id ? 'bg-conv/15 text-conv shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {l.name}
                  <span className="mono text-[11px] opacity-60">
                    {route ? route.stops.filter(s => s.location.id === l.id).length : l.booths?.length ?? 0}
                  </span>
                </button>
              ))}
            </div>
          )}

          {route && days.length > 1 && (
            <div className="mb-3">
              <DayPicker days={days} value={routeDay} onChange={setDay} anyLabel={t('intel.allDays')} tone="conv" today={today} />
              {routeDay && <p className="mt-1.5 text-xs text-muted-foreground">{t('intel.dayFilterHint')}</p>}
            </div>
          )}

          {route && location && (
            <RouteMode
              route={route.stops}
              nextStop={nextStop}
              currentLocationId={location.id}
              completed={completed}
              canMark={canMark}
              picking={picking}
              onCancelPicking={() => setPicking(false)}
              onShowNext={() => nextStop && focusStop(nextStop)}
              onNextVisited={markNextVisited}
              map={
                <HallPlan
                  key={`${location.id}:route`}
                  location={location}
                  canEdit={canEdit}
                  selectedBoothId={selectedId}
                  onSelectBooth={setSelectedId}
                  onOpenBooth={b => router.push(boothHref(b))}
                  onAddDetected={() => {}}
                  onDeleteBooth={() => {}}
                  onOpenFloorPlan={() => {}}
                  onOpenOcr={() => {}}
                  route={routeMap}
                  focus={focus}
                />
              }
              panel={
                <RoutePanel
                  stops={route.stops}
                  mappedCount={route.mappedCount}
                  states={states}
                  openTotals={openTotals}
                  selectedBoothId={selectedId}
                  completed={completed}
                  picking={picking}
                  hasStart={!!progress.start}
                  hrefFor={boothHref}
                  onFocus={focusStop}
                  onToggleVisited={s => progress.toggleVisited(s.booth.id)}
                  onTogglePicking={() => {
                    setPicking(p => !p)
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setSheetOpen(false)
                      document.getElementById('route-map')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                    }
                  }}
                  onClearStart={() => progress.setStart(null)}
                  onReset={() => setResetOpen(true)}
                />
              }
              sheetOpen={sheetOpen}
              onSheetOpenChange={setSheetOpen}
            />
          )}

          {/* Stats */}
          {!routeMode && <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label={t('hallplan.booths')} value={String(stats.booths)} tone="text-conv" />
            <Stat label={t('hallplan.products')} value={String(stats.products)} />
            <Stat label={t('event.purchased')} value={`${stats.purchased}/${stats.products}`} tone="text-bought" />
            <Stat label={t('hallplan.budget')} value={stats.budget} tone="text-planned" />
            <Stat label={t('hallplan.spent')} value={stats.spent} tone="text-bought" className="col-span-2 sm:col-span-1" />
          </div>}

          {location && !routeMode && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-4">
              <div className="min-w-0 xl:col-span-3">
                <HallPlan
                  key={location.id}
                  location={location}
                  canEdit={canEdit}
                  selectedBoothId={selectedId}
                  onSelectBooth={setSelectedId}
                  onOpenBooth={b => router.push(boothHref(b))}
                  onAddDetected={(boothNr, rect) => setBoothDlg({ prefill: { boothNr, hallNr: hallFromBoothNr(boothNr), rect } })}
                  onDeleteBooth={setDeleting}
                  onOpenFloorPlan={() => setFloorOpen(true)}
                  onOpenOcr={() => setOcrOpen(true)}
                />
              </div>
              <div className="xl:col-span-1">
                <div className="xl:sticky xl:top-24">
                  <BoothPanel
                    booth={selected}
                    href={selected ? boothHref(selected) : null}
                    canEditBooth={!!selected && (selected.canEdit ?? canEdit)}
                    canDeleteBooth={canEdit}
                    canMark={canMark}
                    onEdit={() => selected && setBoothDlg({ booth: selected })}
                    onDelete={() => selected && setDeleting(selected)}
                    onClose={() => setSelectedId(null)}
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {location && (
        <>
          <FloorPlanDialog open={floorOpen} onOpenChange={setFloorOpen} location={location} />
          <OcrSetupDialog open={ocrOpen} onOpenChange={setOcrOpen} location={location} />
          <BoothDialog
            open={!!boothDlg}
            onOpenChange={o => { if (!o) setBoothDlg(null) }}
            locationId={location.id}
            booth={boothDlg?.booth}
            prefill={boothDlg?.prefill}
            onSaved={b => setSelectedId(b.id)}
          />
        </>
      )}
      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title={t('route.resetTitle')}
        description={t('route.resetDesc')}
        confirmLabel={t('route.reset')}
        onConfirm={() => { progress.reset(); setPicking(false) }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={o => { if (!o) setDeleting(null) }}
        title={t('hallplan.deleteBoothTitle')}
        description={deleting ? t('hallplan.deleteBooth', { name: deleting.name }) : undefined}
        onConfirm={async () => {
          if (!deleting) return
          try {
            await store.deleteBooth(deleting.id, deleting.locationId)
            if (selectedId === deleting.id) setSelectedId(null)
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}

function Stat({ label, value, tone, className }: { label: string; value: string; tone?: string; className?: string }) {
  return (
    <div className={cn('rounded-2xl border border-border-soft bg-card px-3 py-2.5', className)}>
      <div className={cn('mono truncate text-lg font-bold', tone)} title={value}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

/** Route-mode body: next-stop banner, map + side panel (desktop) / bottom sheet (phone). */
function RouteMode({
  route, nextStop, currentLocationId, completed, canMark, picking,
  onCancelPicking, onShowNext, onNextVisited, map, panel, sheetOpen, onSheetOpenChange,
}: {
  route: RouteStop[]
  nextStop: RouteStop | null
  currentLocationId: string
  completed: number
  canMark: boolean
  picking: boolean
  onCancelPicking: () => void
  onShowNext: () => void
  onNextVisited: () => void
  map: React.ReactNode
  panel: React.ReactNode
  sheetOpen: boolean
  onSheetOpenChange: (o: boolean) => void
}) {
  const { t } = useT()
  const total = route.length
  const otherHall = nextStop && nextStop.location.id !== currentLocationId

  return (
    <>
      <div className="mb-3 space-y-2">
        {!canMark && (
          <div className="rounded-xl border border-border-soft bg-card px-3 py-2.5 text-sm text-muted-foreground">{t('route.needMark')}</div>
        )}
        {picking && (
          <div className="flex items-center gap-2 rounded-xl border border-conv/30 bg-conv/10 px-3 py-2 text-sm text-conv">
            <Flag className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{t('route.pickStartHint')}</span>
            <button type="button" className="min-h-9 shrink-0 px-1 font-semibold hover:underline" onClick={onCancelPicking}>{t('common.cancel')}</button>
          </div>
        )}
        {nextStop ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-sky/40 bg-sky/10 p-3">
            <span className="mono flex size-10 shrink-0 items-center justify-center rounded-full bg-sky text-base font-bold text-on-accent">{nextStop.n}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-sky">{t('route.next')}</p>
              <p className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-semibold">{nextStop.booth.name}</span>
                {nextStop.booth.boothNr && <span className="mono shrink-0 rounded bg-conv/15 px-1 text-xs text-conv">{nextStop.booth.boothNr}</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {otherHall ? t('route.inHall', { hall: nextStop.location.name }) : nextStop.location.name}
                {!nextStop.pt && ` · ${t('route.groupUnmapped')}`}
              </p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button variant="outline" className="h-11 flex-1 sm:flex-none" onClick={onShowNext}>
                <Crosshair />{otherHall ? t('route.goToHall') : t('route.show')}
              </Button>
              <Button className="h-11 flex-1 bg-sky font-semibold text-on-accent hover:bg-sky/90 sm:flex-none" onClick={onNextVisited}>
                <Check />{t('route.visited')}
              </Button>
            </div>
          </div>
        ) : total > 0 ? (
          <div className="flex items-center gap-3 rounded-2xl border border-bought/40 bg-bought/10 p-3 text-sm">
            <PartyPopper className="size-5 shrink-0 text-bought" />
            <span className="font-semibold">{t('route.allDone')}</span>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div id="route-map" className="min-w-0 scroll-mt-20">{map}</div>
        <aside className="hidden lg:block">
          <div className="sticky top-24 flex max-h-[calc(100vh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-border-soft bg-card shadow-elevated">
            <div className="border-b border-border-soft p-4">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><RouteIcon className="size-4 text-conv" />{t('route.listTitle')}</p>
              <RouteProgress total={total} completed={completed} />
            </div>
            <div data-route-scroll className="min-h-0 flex-1 overflow-y-auto p-3">{panel}</div>
          </div>
        </aside>
      </div>

      {/* Phone: room for the pinned sheet, then the sheet itself. */}
      <div className="h-24 lg:hidden" aria-hidden />
      <RouteSheet open={sheetOpen} onOpenChange={onSheetOpenChange} total={total} completed={completed}>
        {panel}
      </RouteSheet>
    </>
  )
}
