'use client'

import { useMemo, useRef, useState } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, MeasuringStrategy, PointerSensor, closestCenter, pointerWithin,
  useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent, type Modifier, type UniqueIdentifier,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { getEventCoordinates } from '@dnd-kit/utilities'
import { GripVertical, Hash, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { useEventsStore, type Booth, type Event } from '@/stores/events'
import { BoothTile } from './booth-tile'
import { LocationSection } from './location-section'
import { matchesTags, tagCounts } from '@/components/intel/intel'

type Order = Record<string, string[]>

const typeOf = (d: { data: { current?: Record<string, unknown> | null } } | null | undefined) =>
  (d?.data.current?.type as 'location' | 'booth' | undefined)

/**
 * Halls only collide with halls; booths prefer the booth under the pointer,
 * then fall back to the hall under the pointer (drops into empty/collapsed halls).
 */
const collision: CollisionDetection = (args) => {
  const kind = args.active.data.current?.type
  const halls = args.droppableContainers.filter((c) => c.data.current?.type === 'location')
  if (kind === 'location') {
    // Halls collapse while dragging, so target by the pointer rather than the (stale) dragged rect.
    const p = args.pointerCoordinates
    const collisionRect = p ? { top: p.y, left: p.x, bottom: p.y + 1, right: p.x + 1, width: 1, height: 1 } : args.collisionRect
    return closestCenter({ ...args, collisionRect, droppableContainers: halls })
  }
  const booths = args.droppableContainers.filter((c) => c.data.current?.type === 'booth' && c.id !== args.active.id)
  const overBooth = pointerWithin({ ...args, droppableContainers: booths })
  if (overBooth.length) return overBooth
  const overHall = pointerWithin({ ...args, droppableContainers: halls })
  if (overHall.length) return overHall
  // Keyboard drags have no pointer — use geometry.
  return args.pointerCoordinates ? [] : closestCenter({ ...args, droppableContainers: booths })
}

/** Pin the hall overlay's top-left just under the cursor (sections collapse mid-drag, so the original offset is meaningless). */
const stickToCursor: Modifier = ({ transform, activatorEvent, draggingNodeRect }) => {
  if (!activatorEvent || !draggingNodeRect) return transform
  const c = getEventCoordinates(activatorEvent)
  if (!c) return transform
  return { ...transform, x: transform.x + c.x - draggingNodeRect.left - 20, y: transform.y + c.y - draggingNodeRect.top - 24 }
}

function findContainer(order: Order, id: UniqueIdentifier): string | undefined {
  if (id in order) return String(id)
  return Object.keys(order).find((k) => order[k]!.includes(String(id)))
}

interface Props {
  event: Event
  canEdit: boolean
  personId: string | null
  showMoney: boolean
  onAddBooth: (locationId: string) => void
  onDeleteLocation: (locationId: string) => void
}

/** Halls/locations list with drag-and-drop: reorder halls, reorder booths, move booths across halls. */
export function LocationsBoard({ event, canEdit, personId, showMoney, onAddBooth, onDeleteLocation }: Props) {
  const { t } = useT()
  const conv = event.type === 'convention'
  const eventSlug = event.slug ?? event.id
  const locations = event.locations ?? []

  // Fandom tag filter (any-of). Drag & drop is off while filtering so a reorder never acts on hidden booths.
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const allTags = useMemo(() => tagCounts(locations.flatMap((l) => l.booths ?? [])), [locations])
  const activeTags = selectedTags.filter((s) => allTags.some((x) => x.tag.toLowerCase() === s.toLowerCase()))
  const filtering = activeTags.length > 0
  const toggleTag = (tag: string) => setSelectedTags((cur) => (cur.some((c) => c.toLowerCase() === tag.toLowerCase()) ? cur.filter((c) => c.toLowerCase() !== tag.toLowerCase()) : [...cur, tag]))

  const [active, setActive] = useState<{ id: string; type: 'location' | 'booth' } | null>(null)
  // Booth arrangement while a booth drag is in flight (cross-hall moves happen in onDragOver).
  const [dragOrder, setDragOrder] = useState<Order | null>(null)
  const orderRef = useRef<Order | null>(null)
  const setOrder = (o: Order | null) => { orderRef.current = o; setDragOrder(o) }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const boothById = useMemo(() => {
    const m = new Map<string, Booth>()
    for (const l of locations) for (const b of l.booths ?? []) m.set(b.id, b)
    return m
  }, [locations])

  const storeOrder = (): Order => Object.fromEntries(locations.map((l) => [l.id, (l.booths ?? []).map((b) => b.id)]))

  function onDragStart(e: DragStartEvent) {
    const type = typeOf(e.active)
    if (!type) return
    setActive({ id: String(e.active.id), type })
    if (type === 'booth') setOrder(storeOrder())
  }

  function onDragOver(e: DragOverEvent) {
    const { active: a, over } = e
    const prev = orderRef.current
    if (!over || !prev || typeOf(a) !== 'booth') return
    const from = findContainer(prev, a.id)
    const overIsHall = typeOf(over) === 'location'
    const to = overIsHall ? String(over.id) : findContainer(prev, over.id)
    if (!from || !to || from === to) return
    const toList = prev[to]!.filter((id) => id !== a.id)
    let idx = overIsHall ? toList.length : toList.indexOf(String(over.id))
    if (idx < 0) idx = toList.length
    // Dropping onto the lower half of a booth → insert after it.
    if (!overIsHall && a.rect.current.translated && a.rect.current.translated.top > over.rect.top + over.rect.height / 2) idx += 1
    toList.splice(idx, 0, String(a.id))
    setOrder({ ...prev, [from]: prev[from]!.filter((id) => id !== a.id), [to]: toList })
  }

  function reset() {
    setActive(null)
    setOrder(null)
  }

  function onDragEnd(e: DragEndEvent) {
    const { active: a, over } = e
    const type = typeOf(a)
    const ev = useEventsStore.getState().currentEvent
    if (!ev) return reset()

    if (type === 'location') {
      reset()
      if (!over || a.id === over.id) return
      const ids = (ev.locations ?? []).map((l) => l.id)
      const oldIndex = ids.indexOf(String(a.id))
      const newIndex = ids.indexOf(String(over.id))
      if (oldIndex < 0 || newIndex < 0) return
      const next = arrayMove(ids, oldIndex, newIndex)
      // Per PORTING.md: apply locally first, then persist (action refetches on failure).
      useEventsStore.setState((d) => {
        if (!d.currentEvent?.locations) return
        d.currentEvent.locations = arrayMove(d.currentEvent.locations, oldIndex, newIndex)
      })
      void useEventsStore.getState().reorderLocations(ev.id, next)
      return
    }

    let order = orderRef.current
    reset()
    if (type !== 'booth' || !order || !over) return
    // Same-hall reorder.
    const container = findContainer(order, a.id)
    if (container && typeOf(over) === 'booth' && findContainer(order, over.id) === container && a.id !== over.id) {
      const list = order[container]!
      order = { ...order, [container]: arrayMove(list, list.indexOf(String(a.id)), list.indexOf(String(over.id))) }
    }
    const before = Object.fromEntries((ev.locations ?? []).map((l) => [l.id, (l.booths ?? []).map((b) => b.id)]))
    const changed = Object.keys(order).some((k) => (order![k] ?? []).join() !== (before[k] ?? []).join())
    if (!changed) return
    const finalOrder = order
    useEventsStore.setState((d) => {
      const locs = d.currentEvent?.locations
      if (!locs) return
      const byId = new Map<string, Booth>()
      for (const l of locs) for (const b of l.booths ?? []) byId.set(b.id, b)
      for (const l of locs) {
        l.booths = (finalOrder[l.id] ?? []).map((id) => byId.get(id)).filter((b): b is Booth => !!b)
        for (const b of l.booths) b.locationId = l.id
      }
    })
    void useEventsStore.getState().reorderBooths(ev.id, locations.map((l) => ({ locationId: l.id, boothIds: finalOrder[l.id] ?? [] })))
  }

  const activeBooth = active?.type === 'booth' ? boothById.get(active.id) : undefined
  const activeHall = active?.type === 'location' ? locations.find((l) => l.id === active.id) : undefined

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
    >
      {allTags.length > 0 && (
        <div className="mb-4 flex items-center gap-2">
          <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground" title={t('intel.filterTags')}>
            <Hash className="size-3.5" /><span className="max-sm:sr-only">{t('intel.filterTags')}</span>
          </span>
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto scrollbar-none" role="group" aria-label={t('intel.filterTags')}>
            {allTags.map(({ tag, count }) => {
              const on = activeTags.some((s) => s.toLowerCase() === tag.toLowerCase())
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTag(tag)}
                  className={cn(
                    'flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                    on ? (conv ? 'border-conv bg-conv/15 text-conv' : 'border-sky bg-sky/15 text-sky') : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
                  )}
                >
                  {tag}<span className="mono text-[10px] opacity-70">{count}</span>
                </button>
              )
            })}
          </div>
          {filtering && (
            <button type="button" onClick={() => setSelectedTags([])} className="flex min-h-9 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
              <X className="size-3.5" /><span className="max-sm:sr-only">{t('intel.clearFilter')}</span>
            </button>
          )}
        </div>
      )}

      <SortableContext items={locations.map((l) => l.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-4">
          {filtering && !locations.some((l) => (l.booths ?? []).some((b) => matchesTags(b, activeTags))) && (
            <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{t('intel.noTagMatches')}</p>
          )}
          {locations.map((loc) => {
            const ids = dragOrder?.[loc.id]
            let booths = ids ? ids.map((id) => boothById.get(id)).filter((b): b is Booth => !!b) : (loc.booths ?? [])
            if (filtering) {
              booths = booths.filter((b) => matchesTags(b, activeTags))
              if (!booths.length) return null
            }
            return (
              <LocationSection
                key={loc.id}
                event={event}
                location={loc}
                booths={booths}
                eventSlug={eventSlug}
                conv={conv}
                canEdit={canEdit}
                personId={personId}
                showMoney={showMoney}
                compact={active?.type === 'location'}
                dragDisabled={filtering}
                onAddBooth={onAddBooth}
                onDelete={onDeleteLocation}
              />
            )
          })}
        </div>
      </SortableContext>

      <DragOverlay dropAnimation={null} modifiers={activeHall ? [stickToCursor] : undefined}>
        {activeBooth ? (
          <div className="rotate-1 cursor-grabbing rounded-2xl shadow-pop">
            <BoothTile booth={activeBooth} eventSlug={eventSlug} conv={conv} personId={personId} showMoney={showMoney} />
          </div>
        ) : activeHall ? (
          <div className={cn(
            'flex cursor-grabbing items-center gap-3 rounded-2xl border bg-card px-4 py-3 shadow-pop',
            conv ? 'border-conv/50' : 'border-sky/50',
          )}>
            <GripVertical className="size-4 text-muted-foreground" />
            <span className="truncate font-display text-base font-bold">{activeHall.name}</span>
            <span className="ml-auto text-xs text-muted-foreground">
              {activeHall.booths?.length ?? 0} {conv ? t('events.booths') : t('events.shops')}
            </span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}
