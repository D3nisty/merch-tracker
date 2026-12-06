'use client'
// PUBLIC CONTRACT for the booth page: CatalogTab, ArticlesTab, ReceiptsTab, UploadImagesDialog.
import { useMemo, useState } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type Booth, type CatalogImage } from '@/stores/events'
import { ArticlesView, EmptyState } from './articles-tab'
import { CatalogViewer } from './catalog-viewer'
import { ReceiptsView } from './receipts-tab'
import { UploadImagesDialog } from './upload-dialog'
import { groupProducts, groupState, imageTitle } from './shared'
import { useUploadedJump } from './use-media'
import type { CatalogFocus } from './shopping-list'

export { UploadImagesDialog }
export { ShoppingList, type CatalogFocus } from './shopping-list'

export interface CatalogTabProps {
  booth: Booth
  /** booth.canEdit ?? event.canEdit — per-booth edit right (NOT the role flag). */
  canEdit: boolean
  /** Logged in and event.viewerPersonId set — may mark for own person. */
  canMark: boolean
  /** Open on this page / article (and select this region) — from the booth's shopping list. */
  focus?: CatalogFocus | null
}

/** Catalog pages of a booth (imageType 'catalog'): page strip + viewer + item panel. */
export function CatalogTab({ booth, canEdit, canMark, focus }: CatalogTabProps) {
  const { t } = useT()
  const reorderImages = useEventsStore(s => s.reorderImages)
  const eventSlug = useEventsStore(s => s.currentEvent?.slug ?? s.currentEvent?.id)
  const pages = useMemo(
    () => (booth.images ?? []).filter(i => i.imageType === 'catalog' && !i.parentId).sort((a, b) => a.sortOrder - b.sortOrder),
    [booth.images],
  )
  const [activeId, setActiveId] = useState<string | null>(focus?.imageId ?? null)
  const [fullscreen, setFullscreen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const idx = Math.max(0, pages.findIndex(p => p.id === activeId))
  const active = pages[idx]
  useUploadedJump(booth.id, 'catalog', useMemo(() => (ids: string[]) => setActiveId(ids[0]!), []))

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const from = pages.findIndex(p => p.id === e.active.id)
    const to = pages.findIndex(p => p.id === e.over!.id)
    const moved = arrayMove(pages, from, to)
    // The endpoint needs EVERY top-level image of the booth: keep articles and
    // receipts in their slots, permute only the catalog slots.
    const all = (booth.images ?? []).filter(i => !i.parentId).sort((a, b) => a.sortOrder - b.sortOrder)
    let k = 0
    const ordered = all.map(i => (i.imageType === 'catalog' ? moved[k++]!.id : i.id))
    try {
      await reorderImages(booth.id, ordered, eventSlug ?? undefined)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  if (!active) {
    return (
      <>
        <EmptyState
          title={t('picker.noCatalog')}
          hint={t('picker.noCatalogHint')}
          action={canEdit ? <Button onClick={() => setUploadOpen(true)} className="grad-primary text-on-accent"><Plus /> {t('picker.addCatalogPages')}</Button> : null}
        />
        <UploadImagesDialog open={uploadOpen} onOpenChange={setUploadOpen} boothId={booth.id} defaultType="catalog" />
      </>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {(pages.length > 1 || canEdit) && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={pages.map(p => p.id)} strategy={horizontalListSortingStrategy}>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label={t('picker.pages')}>
              {pages.map((p, i) => (
                <PageThumb key={p.id} image={p} booth={booth} index={i} active={p.id === active.id} sortable={canEdit && pages.length > 1} onClick={() => setActiveId(p.id)} />
              ))}
              {canEdit && (
                <button type="button" onClick={() => setUploadOpen(true)} className="flex h-16 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground hover:border-sky hover:text-foreground" aria-label={t('picker.addCatalogPages')}>
                  <Plus className="size-5" />
                </button>
              )}
            </div>
          </SortableContext>
        </DndContext>
      )}
      <CatalogViewer
        key={active.id}
        image={active}
        booth={booth}
        canEdit={canEdit}
        canMark={canMark}
        page={idx}
        pageCount={pages.length}
        onPage={(d) => setActiveId(pages[(idx + d + pages.length) % pages.length]!.id)}
        fullscreen={fullscreen}
        onFullscreen={setFullscreen}
        initialSelect={focus?.imageId === active.id ? focus.key : undefined}
      />
      <UploadImagesDialog open={uploadOpen} onOpenChange={setUploadOpen} boothId={booth.id} defaultType="catalog" />
    </div>
  )
}

function PageThumb({ image, booth, index, active, sortable, onClick }: { image: CatalogImage; booth: Booth; index: number; active: boolean; sortable: boolean; onClick: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: image.id, disabled: !sortable })
  const groups = groupProducts((booth.products ?? []).filter(p => p.catalogImageId === image.id))
  const planned = groups.filter(g => groupState(g) !== 'open').length
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      title={imageTitle(image)}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      role="tab"
      aria-selected={active}
      className={cn(
        'relative h-16 w-14 shrink-0 overflow-hidden rounded-xl border-2 bg-surface-2 transition-[border-color,opacity]',
        active ? 'border-sky' : 'border-transparent opacity-75 hover:opacity-100',
        isDragging && 'z-10 opacity-90 shadow-pop',
        sortable && 'touch-manipulation',
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.path} alt="" draggable={false} className="size-full object-cover" />
      <span className="mono absolute bottom-0.5 left-0.5 rounded bg-black/65 px-1 text-[10px] text-white">{index + 1}</span>
      {groups.length > 0 && (
        <span className={cn('mono absolute right-0.5 top-0.5 rounded px-1 text-[10px] font-bold', planned ? 'bg-planned text-on-accent' : 'bg-black/65 text-white')}>
          {groups.length}
        </span>
      )}
    </button>
  )
}

/** Article gallery (imageType 'article' + sub-images, price sources). */
export function ArticlesTab(props: CatalogTabProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ArticlesView {...props} onAdd={() => setOpen(true)} />
      <UploadImagesDialog open={open} onOpenChange={setOpen} boothId={props.booth.id} defaultType="article" />
    </>
  )
}

/** Receipts (imageType 'receipt'): image + purchase checklist. */
export function ReceiptsTab(props: CatalogTabProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ReceiptsView {...props} onAdd={() => setOpen(true)} />
      <UploadImagesDialog open={open} onOpenChange={setOpen} boothId={props.booth.id} defaultType="receipt" />
    </>
  )
}
