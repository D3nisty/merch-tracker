'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { CalendarDays, ChevronLeft, Compass, LayoutGrid, ListTree, Plus, QrCode, RotateCw, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useUiStore } from '@/stores/ui'
import { useEvents, useEventsStore } from '@/stores/events'
import { personColorClass } from '@/lib/person-color'
import { useLoadEvent } from '@/hooks/use-load-event'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EventHeader, EventStats } from '@/components/events/event-header'
import { LocationsBoard } from '@/components/events/locations-board'
import { netOf, nonZero } from '@/components/events/booth-tile'
import { AddLocationDialog } from '@/components/events/add-location-dialog'
import { AddBoothDialog } from '@/components/events/add-booth-dialog'
import { EditEventDialog } from '@/components/events/edit-event-dialog'
import { ShareEventDialog } from '@/components/events/share-event-dialog'
import { QrScannerDialog } from '@/components/events/qr-scanner-dialog'
import { TripCalendar, TripTimetable } from '@/components/travel/trip-views'
import { SettlementsCard } from '@/components/travel/settlements-card'
import { BudgetTile } from '@/components/money/budget-tile'
import { ParticipantsDialog } from '@/components/travel/participants-dialog'
import { TripMapDialog } from '@/components/travel/trip-map-dialog'
import { ImportTravelDialog } from '@/components/travel/import-travel-dialog'
import { ItineraryItemDialog } from '@/components/travel/itinerary-item-dialog'
import { isoOf } from '@/components/travel/itinerary-shared'

type TravelView = 'today' | 'plan' | 'timetable' | 'calendar'
const VIEWS: { key: TravelView; icon: React.ElementType; label: string }[] = [
  { key: 'today', icon: Sun, label: 'timetable.viewToday' },
  { key: 'plan', icon: LayoutGrid, label: 'timetable.viewPlan' },
  { key: 'timetable', icon: ListTree, label: 'timetable.viewTimetable' },
  { key: 'calendar', icon: CalendarDays, label: 'timetable.viewCalendar' },
]
const isView = (v: string | null): v is TravelView => !!v && VIEWS.some((x) => x.key === v)

/** Travel view toggle: Today ↔ Overview ↔ Timetable ↔ Calendar. */
function ViewToggle({ value, onChange }: { value: TravelView; onChange: (v: TravelView) => void }) {
  const { t } = useT()
  return (
    <div role="tablist" aria-label={t('timetable.viewPlan')} className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-card p-1 sm:inline-grid sm:w-auto">
      {VIEWS.map(({ key, icon: Icon, label }) => {
        const active = value === key
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(key)}
            className={cn(
              'flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] transition-colors sm:flex-row sm:gap-1.5 sm:px-4 sm:text-[13px] max-sm:min-h-12',
              active ? 'bg-sky font-bold text-on-accent shadow-sm' : 'font-medium text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="size-4 sm:size-3.5" />
            {t(label)}
          </button>
        )
      })}
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
      <Skeleton className="mb-4 h-4 w-24" />
      <Skeleton className="h-44 rounded-2xl" />
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>
      <div className="mt-8 space-y-4">
        {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}
      </div>
    </div>
  )
}

function Missing({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  const { t } = useT()
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent"><Compass className="size-7 text-sky" /></div>
      <h1 className="text-xl font-bold">{error ? t('event.loadFailed') : t('event.notFound')}</h1>
      {!error && <p className="mt-1 text-sm text-muted-foreground">{t('event.notFoundDesc')}</p>}
      <div className="mt-6 flex gap-2">
        {error && <Button variant="outline" onClick={onRetry}><RotateCw />{t('event.retry')}</Button>}
        <Button asChild className="grad-primary font-semibold"><Link href="/">{t('event.allEvents')}</Link></Button>
      </div>
    </div>
  )
}

export function EventDetail({ slug }: { slug: string }) {
  const { event, status } = useLoadEvent(slug)

  useEffect(() => {
    if (event?.name) document.title = `${event.name} — Kaimono`
  }, [event?.name])

  if (status === 'loading' && !event) return <DetailSkeleton />
  if (!event) {
    return (
      <Missing
        error={status === 'error'}
        onRetry={() => { useEventsStore.getState().fetchEvent(slug).catch((e) => toast.error(errorMessage(e))) }}
      />
    )
  }
  return <EventDetailLoaded />
}

function EventDetailLoaded() {
  const { t } = useT()
  const store = useEvents()
  const event = store.currentEvent!
  const { user, isAdmin, isLoggedIn } = useAuth()
  const currentPersonId = usePersonsStore((s) => s.currentPersonId)
  const persons = usePersonsStore((s) => s.persons)
  const setFab = useUiStore((s) => s.setFab)

  const conv = event.type === 'convention'
  const slug = event.slug ?? event.id
  const canEdit = !!event.canEdit
  const canShare = isAdmin || (!!user && event.ownerId === user.id)

  const [showAddLocation, setShowAddLocation] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [showQr, setShowQr] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [showParticipants, setShowParticipants] = useState(false)
  const [showAddEntry, setShowAddEntry] = useState(false)
  const [addEntryDate, setAddEntryDate] = useState<string | null>(null)

  // Travel view lives in ?view= (travel events default to Today).
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const rawView = searchParams.get('view')
  const view: TravelView = conv ? 'plan' : isView(rawView) ? rawView : 'today'
  function setView(v: TravelView) {
    const qs = new URLSearchParams(searchParams.toString())
    qs.set('view', v)
    router.replace(`${pathname}?${qs.toString()}`, { scroll: false })
  }
  const overview = view === 'plan'
  const hasCity = (event.locations ?? []).some((l) => l.type !== 'hall')
  const [addBoothFor, setAddBoothFor] = useState<string | null>(null)
  const [deleteLocId, setDeleteLocId] = useState<string | null>(null)
  // Keep the last location id around while the dialog animates closed.
  const [boothDialogLoc, setBoothDialogLoc] = useState<string | null>(null)
  useEffect(() => { if (addBoothFor) setBoothDialogLoc(addBoothFor) }, [addBoothFor])

  // Mobile "+" → add hall/location on the overview, a schedule entry on the travel views (editors only).
  useEffect(() => {
    if (!canEdit) return
    if (!overview && hasCity) setFab({ label: t('timetable.add'), run: () => {
      // Today view pre-fills today's date.
      setAddEntryDate(view === 'today' ? isoOf(new Date()) : null)
      setShowAddEntry(true)
    } })
    else setFab({ label: conv ? t('event.addHall') : t('event.addLocation'), run: () => setShowAddLocation(true) })
    return () => setFab(null)
  }, [canEdit, conv, overview, view, hasCity, setFab, t])

  // Per-person totals: "view as" override → the viewer's own person.
  const pid = currentPersonId ?? event.viewerPersonId ?? user?.personId ?? null
  const showMoney = isLoggedIn
  const stats = store.getItemStats(pid)
  const planned = nonZero(store.getPlannedCostByCurrency(pid))
  const savingsMap = store.getDiscountSavingsByCurrency(pid)
  const paid = nonZero(netOf(store.getPaidCostByCurrency(pid), savingsMap))
  const savings = nonZero(savingsMap)

  const viewingAs = currentPersonId && currentPersonId !== (user?.personId ?? event.viewerPersonId)
    ? persons.find((p) => p.id === currentPersonId)
    : undefined

  const locations = event.locations ?? []
  const boothCount = locations.reduce((s, l) => s + (l.booths?.length ?? 0), 0)

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 lg:px-8 lg:py-8">
      <Link href="/" className="mb-4 inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" />{t('event.allEvents')}
      </Link>

      <EventHeader
        event={event}
        canEdit={canEdit}
        canShare={canShare}
        onEdit={() => setShowEdit(true)}
        onShare={() => setShowShare(true)}
        onMap={conv ? undefined : () => setShowMap(true)}
        onImport={!conv && canEdit ? () => setShowImport(true) : undefined}
        onParticipants={!conv && (canEdit || canShare) ? () => setShowParticipants(true) : undefined}
      />

      {!conv && (
        <div className="mt-4">
          <ViewToggle value={view} onChange={setView} />
        </div>
      )}

      {!conv && view === 'today' && <div className="mt-5"><TripTimetable event={event} focusToday /></div>}
      {!conv && view === 'timetable' && <div className="mt-5"><TripTimetable event={event} /></div>}
      {!conv && view === 'calendar' && <div className="mt-5"><TripCalendar event={event} /></div>}

      {overview && (<>
      <div className="mt-4">
        <EventStats event={event} stats={stats} planned={planned} paid={paid} savings={savings} showMoney={showMoney} />
      </div>

      {viewingAs && (
        <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <span className={cn('size-2.5 shrink-0 rounded-full', personColorClass(viewingAs.color))} />
          {t('event.showingBudgetFor')} <b className="text-foreground">{viewingAs.name}</b>
        </div>
      )}

      {isLoggedIn && event.viewerPersonId && (
        <div className="mt-4">
          <BudgetTile event={event} />
        </div>
      )}

      {/* Receipt + "bought for you" debts — conventions and travel alike. */}
      <div className="mt-4 empty:hidden">
        <SettlementsCard event={event} />
      </div>

      <div className="mb-3 mt-8 flex items-center justify-between gap-3">
        <h2 className="flex items-baseline gap-2.5 text-lg font-bold">
          {conv ? t('event.halls') : t('event.locations')}
          <span className="mono text-sm font-normal text-muted-foreground">
            {locations.length} · {boothCount} {conv ? t('events.booths') : t('events.shops')}
          </span>
        </h2>
        {canEdit && (
          <Button
            variant="outline"
            className={cn('h-10 font-semibold', conv ? 'border-conv/40 text-conv hover:bg-conv/10 hover:text-conv' : 'border-sky/40 text-sky hover:bg-sky/10 hover:text-sky')}
            onClick={() => setShowAddLocation(true)}
          >
            <Plus />
            <span className="hidden sm:inline">{conv ? t('event.addHall') : t('event.addLocation')}</span>
          </Button>
        )}
      </div>

      {locations.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-border px-4 py-14 text-center">
          <p className="max-w-sm text-sm text-muted-foreground">{conv ? t('event.noHalls') : t('event.noLocations')}</p>
          {canEdit && (
            <Button className={cn('mt-5 font-semibold', conv ? 'grad-conv' : 'grad-primary')} onClick={() => setShowAddLocation(true)}>
              <Plus />{conv ? t('event.addHall') : t('event.addLocation')}
            </Button>
          )}
        </div>
      ) : (
        <LocationsBoard
          event={event}
          canEdit={canEdit}
          personId={pid}
          showMoney={showMoney}
          onAddBooth={setAddBoothFor}
          onDeleteLocation={setDeleteLocId}
        />
      )}
      </>)}

      {conv && (
        <button
          type="button"
          onClick={() => setShowQr(true)}
          title={t('qrscan.title')}
          aria-label={t('qrscan.title')}
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 z-30 flex h-12 items-center gap-2 rounded-full px-4 text-sm font-bold shadow-pop grad-conv transition-transform active:scale-95 lg:bottom-6 lg:left-[256px]"
          style={{ boxShadow: '0 12px 30px -8px rgba(129,140,248,0.55)' }}
        >
          <QrCode className="size-5" />
          <span>{t('qrscan.scan')}</span>
        </button>
      )}

      <AddLocationDialog open={showAddLocation} onOpenChange={setShowAddLocation} eventId={event.id} eventType={event.type} />
      {boothDialogLoc && (
        <AddBoothDialog
          open={addBoothFor !== null}
          onOpenChange={(o) => { if (!o) setAddBoothFor(null) }}
          locationId={boothDialogLoc}
          eventType={event.type}
        />
      )}
      {canEdit && <EditEventDialog open={showEdit} onOpenChange={setShowEdit} event={event} />}
      {canShare && <ShareEventDialog open={showShare} onOpenChange={setShowShare} event={event} />}
      {conv && <QrScannerDialog open={showQr} onOpenChange={setShowQr} eventSlug={slug} locations={locations} />}
      {!conv && (
        <>
          <TripMapDialog open={showMap} onOpenChange={setShowMap} event={event} canEdit={canEdit} />
          {canEdit && <ImportTravelDialog open={showImport} onOpenChange={setShowImport} targetEvent={event} />}
          <ParticipantsDialog open={showParticipants} onOpenChange={setShowParticipants} event={event} />
          {canEdit && <ItineraryItemDialog open={showAddEntry} onOpenChange={setShowAddEntry} event={event} defaultDate={addEntryDate} />}
        </>
      )}

      <ConfirmDialog
        open={deleteLocId !== null}
        onOpenChange={(o) => { if (!o) setDeleteLocId(null) }}
        title={t('event.deleteLocation')}
        description={t('event.deleteLocationDesc')}
        onConfirm={async () => {
          if (!deleteLocId) return
          try { await store.deleteLocation(deleteLocId) } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}
