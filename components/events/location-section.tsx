'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSortable, SortableContext, rectSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { BedDouble, CalendarDays, CalendarRange, ChevronDown, GripVertical, Map as MapIcon, MoreHorizontal, Pencil, Plus, TrainFront, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatDateRange } from '@/lib/format'
import { useEventsStore, type Booth, type Event, type Location } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { LocationReceipts } from '@/components/travel/location-receipts'
import { CityPlannerDialog } from '@/components/travel/city-planner-dialog'
import { BoothTile, boothProgress } from './booth-tile'

export function DragHandle({ label, className, ...props }: React.ComponentProps<'button'> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'flex size-8 cursor-grab touch-none items-center justify-center rounded-lg text-faint transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing',
        className,
      )}
      onClick={(e) => { e.preventDefault(); e.stopPropagation() }}
      {...props}
    >
      <GripVertical className="size-4" />
    </button>
  )
}

function SortableBooth({ booth, ...rest }: { booth: Booth; eventSlug: string; conv: boolean; personId: string | null; showMoney: boolean; canDrag: boolean }) {
  const { t } = useT()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: booth.id,
    data: { type: 'booth' },
    disabled: !rest.canDrag,
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && 'opacity-30')}
    >
      <BoothTile
        booth={booth}
        eventSlug={rest.eventSlug}
        conv={rest.conv}
        personId={rest.personId}
        showMoney={rest.showMoney}
        handle={rest.canDrag ? (
          <DragHandle ref={setActivatorNodeRef} label={t('common.drag')} className="bg-card/80 backdrop-blur" {...attributes} {...listeners} />
        ) : undefined}
      />
    </div>
  )
}

interface Props {
  /** Parent event — travel cities use it for receipts and the city planner. */
  event?: Event
  location: Location
  /** Booths in display order (may differ from the store mid-drag). */
  booths: Booth[]
  eventSlug: string
  conv: boolean
  canEdit: boolean
  personId: string | null
  showMoney: boolean
  /** Forced-collapsed while a hall is being dragged. */
  compact: boolean
  /** Turns off hall + booth drag handles (e.g. while the board is filtered). */
  dragDisabled?: boolean
  onAddBooth: (locationId: string) => void
  onDelete: (locationId: string) => void
}

export function LocationSection({ event, location, booths, eventSlug, conv, canEdit, personId, showMoney, compact, dragDisabled = false, onAddBooth, onDelete }: Props) {
  const canDrag = canEdit && !dragDisabled
  const { t, locale } = useT()
  const updateLocation = useEventsStore((s) => s.updateLocation)
  const [expanded, setExpanded] = useState(true)
  const [plannerOpen, setPlannerOpen] = useState(false)
  const travel = !conv && !!event
  const itineraryCount = location.itinerary?.length ?? 0
  const [editingDates, setEditingDates] = useState(false)
  const [dateFrom, setDateFrom] = useState(location.dateFrom ?? '')
  const [dateTo, setDateTo] = useState(location.dateTo ?? '')

  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: location.id,
    data: { type: 'location' },
    disabled: !canDrag,
  })

  const open = expanded && !compact
  const stats = booths.reduce((acc, b) => {
    const p = boothProgress(b, personId)
    return { total: acc.total + p.total, purchased: acc.purchased + p.purchased }
  }, { total: 0, purchased: 0 })
  const pct = stats.total ? Math.round((stats.purchased / stats.total) * 100) : 0

  const typeLabel: Record<string, string> = {
    hall: t('event.hallType'), city: t('event.cityType'), country: t('event.countryType'),
    area: t('event.areaType'), district: t('event.districtType'),
  }
  const dateLabel = location.dateFrom || location.dateTo
    ? location.dateFrom && location.dateTo
      ? formatDateRange(location.dateFrom, location.dateTo, locale)
      : location.dateFrom
        ? `${t('common.from')} ${formatDateRange(location.dateFrom, null, locale)}`
        : `${t('common.to')} ${formatDateRange(location.dateTo, null, locale)}`
    : null

  async function saveDates() {
    try {
      await updateLocation(location.id, { dateFrom: dateFrom || null, dateTo: dateTo || null })
      setEditingDates(false)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <section
      ref={setNodeRef}
      id={`loc-${location.id}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'scroll-mt-24 overflow-hidden rounded-2xl border bg-card/60 transition-shadow',
        isDragging && 'z-10 opacity-40',
      )}
    >
      <header className={cn('flex items-center gap-1.5 px-2 py-2 sm:gap-2 sm:px-3', open && 'border-b border-border-soft')}>
        {canDrag && (
          <DragHandle ref={setActivatorNodeRef} label={t('common.drag')} className="size-10 sm:size-8" {...attributes} {...listeners} />
        )}
        <button
          type="button"
          onClick={() => setExpanded((x) => !x)}
          aria-expanded={open}
          aria-label={open ? t('event.collapse') : t('event.expand')}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 text-left"
        >
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span className={cn(
                'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                conv ? 'bg-conv/12 text-conv' : 'bg-sky/12 text-sky',
              )}>
                {typeLabel[location.type] ?? location.type}
              </span>
              <h3 className="truncate text-base font-bold">{location.name}</h3>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
              <span>{booths.length} {conv ? t('events.booths') : t('events.shops')}</span>
              {stats.total > 0 && (
                <span className="mono"><b className="text-bought">{stats.purchased}</b>/{stats.total} · {pct}%</span>
              )}
              {!conv && dateLabel && (
                <span className="flex items-center gap-1 text-sky"><CalendarDays className="size-3" />{dateLabel}</span>
              )}
            </div>
          </div>
          {stats.total > 0 && (
            <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-muted md:block">
              <div className={cn('h-full rounded-full', conv ? 'bg-gradient-to-r from-conv to-bought' : 'grad-progress')} style={{ width: `${pct}%` }} />
            </div>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          {travel && (
            <Button
              variant="ghost" size="icon"
              className="relative size-10 text-sky hover:text-sky sm:size-9"
              title={t('planner.title')}
              aria-label={t('planner.title')}
              onClick={() => setPlannerOpen(true)}
            >
              <CalendarRange />
              {itineraryCount > 0 && (
                <span className="mono absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sky px-1 text-[9px] font-bold text-on-accent">{itineraryCount}</span>
              )}
            </Button>
          )}
          {conv && (
            <Button asChild variant="ghost" size="icon" className="hidden size-9 text-muted-foreground sm:inline-flex" title={t('booth.viewHallPlan')}>
              <Link href={`/events/${eventSlug}/hallplan`} aria-label={t('booth.viewHallPlan')}><MapIcon /></Link>
            </Button>
          )}
          {canEdit && (
            <>
              <Button
                variant="ghost" size="icon"
                className={cn('size-10 sm:size-9', conv ? 'text-conv hover:text-conv' : 'text-sky hover:text-sky')}
                title={conv ? t('addBooth.title') : t('addBooth.titleShop')}
                aria-label={conv ? t('addBooth.title') : t('addBooth.titleShop')}
                onClick={() => onAddBooth(location.id)}
              >
                <Plus />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-10 text-muted-foreground sm:size-9" aria-label="More"><MoreHorizontal /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!conv && (
                    <DropdownMenuItem onSelect={() => { setDateFrom(location.dateFrom ?? ''); setDateTo(location.dateTo ?? ''); setEditingDates(true) }}>
                      <Pencil />{t('event.addDates')}
                    </DropdownMenuItem>
                  )}
                  {!conv && <DropdownMenuSeparator />}
                  <DropdownMenuItem variant="destructive" onSelect={() => onDelete(location.id)}>
                    <Trash2 />{t('common.delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </header>

      {editingDates && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-soft bg-surface-2 px-4 py-3">
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-40" aria-label={t('common.from')} />
          <span className="text-faint">–</span>
          <Input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-40" aria-label={t('common.to')} />
          <Button size="sm" className="grad-primary font-semibold" onClick={saveDates}>{t('common.save')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setEditingDates(false)}>{t('common.cancel')}</Button>
        </div>
      )}

      {open && (
        <div className="p-3 sm:p-4">
          {travel && (location.transport || location.accommodation) && (
            <div className="mb-3 flex flex-col gap-1 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-5">
              {location.transport && (
                <span className="flex min-w-0 items-center gap-1.5"><TrainFront className="size-3.5 shrink-0 text-sky" aria-label={t('planner.transport')} /><span className="truncate">{location.transport}</span></span>
              )}
              {location.accommodation && (
                <span className="flex min-w-0 items-center gap-1.5"><BedDouble className="size-3.5 shrink-0 text-sky" aria-label={t('planner.accommodation')} /><span className="truncate">{location.accommodation}</span></span>
              )}
            </div>
          )}
          {travel && (
            <div className="mb-4 empty:hidden">
              <LocationReceipts event={event!} location={location} canEdit={canEdit} />
            </div>
          )}
          <SortableContext items={booths.map((b) => b.id)} strategy={rectSortingStrategy}>
            {booths.length === 0 ? (
              canEdit ? (
                <button
                  type="button"
                  onClick={() => onAddBooth(location.id)}
                  className={cn(
                    'flex min-h-24 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border text-sm text-muted-foreground transition-colors',
                    conv ? 'hover:border-conv/50 hover:text-conv' : 'hover:border-sky/50 hover:text-sky',
                  )}
                >
                  <Plus className="size-5" />
                  {conv ? t('addBooth.title') : t('addBooth.titleShop')}
                </button>
              ) : (
                <p className="py-4 text-center text-sm text-faint">{conv ? t('event.noBoothsYet') : t('event.noShopsYet')}</p>
              )
            ) : (
              <div className={cn('grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3', conv && '2xl:grid-cols-4')}>
                {booths.map((b) => (
                  <SortableBooth key={b.id} booth={b} eventSlug={eventSlug} conv={conv} personId={personId} showMoney={showMoney} canDrag={canDrag} />
                ))}
              </div>
            )}
          </SortableContext>
        </div>
      )}

      {travel && plannerOpen && (
        <CityPlannerDialog open={plannerOpen} onOpenChange={setPlannerOpen} event={event!} location={location} />
      )}
    </section>
  )
}
