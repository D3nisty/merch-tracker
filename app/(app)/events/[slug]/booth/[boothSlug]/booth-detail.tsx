'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  ChevronRight, ShoppingBag, Camera, Pencil, Share2, MoreHorizontal, Map, Trash2, ExternalLink,
  ImagePlus, Loader2, ArrowLeft, SearchX, Plus,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { useEvents, useEventsStore, type Booth, type Location, type Product } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { useCurrencyStore } from '@/stores/currency'
import { useUiStore } from '@/stores/ui'
import { useLoadEvent } from '@/hooks/use-load-event'
import { formatMoney } from '@/lib/format'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { CatalogTab, ArticlesTab, ReceiptsTab, ShoppingList, UploadImagesDialog, type CatalogFocus } from '@/components/catalog'
import { ItemsList } from '@/components/booth/items-list'
import { ProductDialog } from '@/components/booth/product-dialog'
import { DiscountsCard } from '@/components/booth/discounts-card'
import { PresetsCard } from '@/components/booth/presets-card'
import { PersonBreakdown } from '@/components/booth/person-breakdown'
import { EditBoothDialog } from '@/components/booth/edit-booth-dialog'
import { ShareBoothDialog } from '@/components/booth/share-booth-dialog'
import { useBoothPresets } from '@/components/booth/use-booth-presets'
import { formatCostMap, subtractMap } from '@/components/booth/shared'
import { BoothStatusControl } from '@/components/intel/booth-status'
import { DayChip, DayPicker } from '@/components/intel/day-picker'
import { boothTags, eventDays } from '@/components/intel/intel'

type Tab = 'items' | 'catalog' | 'articles' | 'receipts'
const TABS: Tab[] = ['items', 'catalog', 'articles', 'receipts']

export function BoothDetail({ slug, boothSlug }: { slug: string; boothSlug: string }) {
  const { t } = useT()
  const { event, status } = useLoadEvent(slug)

  const found = useMemo(() => {
    for (const loc of event?.locations ?? []) {
      const b = loc.booths?.find((x) => x.slug === boothSlug || x.id === boothSlug)
      if (b) return { booth: b, location: loc }
    }
    return null
  }, [event, boothSlug])

  if (status === 'loading' || (status === 'ready' && !event)) return <BoothSkeleton />
  if (status === 'error') {
    return <EmptyState slug={slug} title={t('booth.loadFailed')} />
  }
  if (status === 'missing' || !event || !found) {
    return <EmptyState slug={status === 'missing' ? null : slug} title={t('booth.notFound')} />
  }
  return <BoothView slug={slug} booth={found.booth} location={found.location} />
}

function BoothView({ slug, booth, location }: { slug: string; booth: Booth; location: Location }) {
  const { t, locale } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const pathname = usePathname()
  const store = useEvents()
  const event = store.currentEvent!
  const { user, isLoggedIn, isAdmin } = useAuth()
  const currentPersonId = usePersonsStore((s) => s.currentPersonId)
  const setFab = useUiStore((s) => s.setFab)
  const deleteBooth = useEventsStore((s) => s.deleteBooth)
  const uploadBoothIcon = useEventsStore((s) => s.uploadBoothIcon)
  const deleteProduct = useEventsStore((s) => s.deleteProduct)
  const updateBooth = useEventsStore((s) => s.updateBooth)
  const presets = useBoothPresets(booth.id)

  const conv = event.type === 'convention'
  // Per-booth edit right; event.canEdit as fallback (fixes the legacy self-reference bug).
  const canEdit = booth.canEdit ?? event.canEdit ?? false
  const canMark = isLoggedIn && !!event.viewerPersonId
  const canEditEvent = event.canEdit ?? false
  const canManageShares = isAdmin || (!!user && event.ownerId === user.id)
  const eventHref = `/events/${event.slug ?? slug}`

  const tabParam = params.get('tab') as Tab | null
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'items'
  // Page/article (+ region) to open when jumping from the shopping list.
  const [focus, setFocus] = useState<CatalogFocus | null>(null)
  const setTab = (next: Tab, f: CatalogFocus | null = null) => {
    setFocus(f)
    const sp = new URLSearchParams(params.toString())
    if (next === 'items') sp.delete('tab'); else sp.set('tab', next)
    const qs = sp.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  const [productDialog, setProductDialog] = useState<{ open: boolean; product: Product | null }>({ open: false, product: null })
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [deleteBoothOpen, setDeleteBoothOpen] = useState(false)
  const [iconBusy, setIconBusy] = useState(false)
  const iconRef = useRef<HTMLInputElement>(null)

  useEffect(() => { document.title = `${booth.name} · ${event.name}` }, [booth.name, event.name])

  // ── Partition products / images ──────────────────────────────────────
  const products = booth.products ?? []
  const parents = (booth.images ?? []).filter((i) => !i.parentId)
  const standalone = useMemo(() => products.filter((p) => !p.catalogImageId), [products])
  const counts: Record<Tab, number> = {
    items: standalone.length,
    catalog: parents.filter((i) => i.imageType !== 'article' && i.imageType !== 'receipt').length,
    articles: parents.filter((i) => i.imageType === 'article').length,
    receipts: parents.filter((i) => i.imageType === 'receipt').length,
  }

  // ── Totals (planned GROSS, spent NET = gross − realised savings) ─────
  const effectivePersonId = currentPersonId ?? event.viewerPersonId ?? user?.personId ?? null
  const planned = store.getBoothPlannedByCurrency(booth.id, effectivePersonId)
  const savings = store.getBoothSavingsByCurrency(booth.id, effectivePersonId)
  const spent = subtractMap(store.getBoothPaidByCurrency(booth.id, effectivePersonId), savings)
  const everything = store.getBoothBuyEverythingByCurrency(booth.id)
  const convert = useCurrencyStore.getState().convertTotals
  const multi = (m: Record<string, number>) => Object.values(m).filter((v) => Math.abs(v) > 0.005).length > 1
  const approx = (m: Record<string, number>) => {
    if (!multi(m)) return null
    const c = convert(m)
    return c && !c.partial ? `≈ ${formatMoney(c.value, c.target, locale, 0)}` : null
  }

  // ── Mobile FAB: Items → add product; other tabs → upload images ──────
  useEffect(() => {
    if (!canEdit) { setFab(null); return }
    setFab(tab === 'items'
      ? { label: t('booth.addProduct'), run: () => setProductDialog({ open: true, product: null }) }
      : { label: t('booth.addImages'), run: () => setUploadOpen(true) })
  }, [canEdit, tab, t, setFab])
  useEffect(() => () => setFab(null), [setFab])

  async function onIconFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setIconBusy(true)
    try { await uploadBoothIcon(booth.id, file) } catch (err) { toast.error(errorMessage(err)) } finally { setIconBusy(false) }
  }

  const shopCats = (booth.shopCategory ?? '').split(',').map((c) => c.trim()).filter(Boolean)
  const tags = boothTags(booth)
  const days = eventDays(event)
  async function setVisitDay(day: string | null) {
    try { await updateBooth(booth.id, { visitDay: day }) } catch (err) { toast.error(errorMessage(err)) }
  }
  const tabLabels: Record<Tab, string> = {
    items: t('booth.tabItems'),
    catalog: t('booth.tabCatalog'),
    articles: t('booth.tabArticlesShort'),
    receipts: t('booth.tabReceipts'),
  }
  const accentText = conv ? 'text-conv' : 'text-sky'
  const gradient = conv ? 'grad-conv' : 'grad-primary'
  const uploadType = tab === 'articles' ? 'article' : tab === 'receipts' ? 'receipt' : 'catalog'

  const plannedLabel = formatCostMap(planned, locale)
  const spentLabel = formatCostMap(spent, locale)
  const everythingLabel = formatCostMap(everything, locale)
  const savingsLabel = formatCostMap(savings, locale)

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 lg:px-8 lg:py-8">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        <Link href={eventHref} className={cn('flex min-w-0 items-center gap-1 truncate font-medium hover:underline', accentText)}>
          <ArrowLeft className="size-3.5 shrink-0 sm:hidden" />
          <span className="truncate">{event.name}</span>
        </Link>
        <ChevronRight className="size-3 shrink-0 text-faint" />
        <span className="truncate">{location.name}</span>
        {booth.boothNr && (
          <>
            <ChevronRight className="size-3 shrink-0 text-faint" />
            <span className="mono shrink-0 text-foreground">{booth.boothNr}</span>
          </>
        )}
      </nav>

      <header className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <button
            type="button"
            disabled={!canEdit || iconBusy}
            onClick={() => iconRef.current?.click()}
            title={canEdit ? t('booth.uploadIcon') : undefined}
            aria-label={canEdit ? t('booth.uploadIcon') : undefined}
            className={cn(
              'group/icon relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl shadow-elevated sm:size-16',
              conv ? 'cover-conv' : 'cover-travel',
              canEdit ? 'cursor-pointer' : 'cursor-default',
            )}
          >
            {booth.iconPath
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={booth.iconPath} alt="" className="size-full object-cover" />
              : <ShoppingBag className={cn('size-6', accentText)} />}
            {canEdit && (
              <span className={cn('absolute inset-0 flex items-center justify-center bg-black/50 transition-opacity', iconBusy ? 'opacity-100' : 'opacity-0 group-hover/icon:opacity-100')}>
                {iconBusy ? <Loader2 className="size-5 animate-spin text-white" /> : <Camera className="size-5 text-white" />}
              </span>
            )}
          </button>
          <input ref={iconRef} type="file" accept="image/*" className="hidden" onChange={onIconFile} />

          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold break-words lg:text-3xl">{booth.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {booth.hallNr && <span>{t('booth.hallLabel')} <b className="mono font-medium text-foreground">{booth.hallNr}</b></span>}
              {booth.boothNr && <span>{t('booth.boothOf')} <b className="mono font-medium text-foreground">{booth.boothNr}</b></span>}
              {booth.website && (
                <a href={booth.website} target="_blank" rel="noreferrer" className={cn('inline-flex items-center gap-1 hover:underline', accentText)}>
                  {t('common.website')}<ExternalLink className="size-3" />
                </a>
              )}
            </div>
            {shopCats.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {shopCats.map((c) => <span key={c} className={cn('rounded-md px-2 py-0.5 text-[11px]', conv ? 'bg-conv/15 text-conv' : 'bg-sky/10 text-sky')}>{c}</span>)}
              </div>
            )}
            {tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tags.map((tag) => <span key={tag} className="rounded-full border border-conv/30 px-2 py-0.5 text-[11px] font-medium text-conv">#{tag}</span>)}
              </div>
            )}
            {booth.notes && <p className="mt-2 whitespace-pre-line text-xs text-faint">{booth.notes}</p>}
            {days.length > 1 && canEdit ? (
              <div className="mt-2.5 flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">{t('intel.visitDay')}</span>
                <DayPicker days={days} value={booth.visitDay ?? null} onChange={setVisitDay} anyLabel={t('intel.anyDay')} tone={conv ? 'conv' : 'sky'} size="sm" className="min-w-0" />
              </div>
            ) : booth.visitDay ? (
              <div className="mt-2"><DayChip day={booth.visitDay} /></div>
            ) : null}
            <BoothStatusControl booth={booth} canSet={isLoggedIn} conv={conv} />
          </div>
        </div>

        {(canEdit || canManageShares || conv || canEditEvent) && (
          <div className="flex shrink-0 items-center gap-1.5 self-start max-sm:-mt-1 max-sm:ml-[4.375rem]">
            {canEdit && (
              <button type="button" onClick={() => setEditOpen(true)} className="flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:min-h-9">
                <Pencil className="size-3.5" />{t('common.edit')}
              </button>
            )}
            {canManageShares && (
              <button type="button" onClick={() => setShareOpen(true)} className={cn('flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold sm:min-h-9', conv ? 'border-conv/40 text-conv hover:bg-conv/10' : 'border-sky/40 text-sky hover:bg-sky/10')}>
                <Share2 className="size-3.5" />{t('sharing.share')}
              </button>
            )}
            {(conv || canEditEvent) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={t('booth.moreActions')} className="flex size-10 items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:size-9">
                    <MoreHorizontal className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {conv && <DropdownMenuItem asChild><Link href={`${eventHref}/hallplan`}><Map />{t('booth.viewHallPlan')}</Link></DropdownMenuItem>}
                  {canEditEvent && (
                    <>
                      {conv && <DropdownMenuSeparator />}
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeleteBoothOpen(true)}><Trash2 />{t('booth.deleteBooth')}</DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </header>

      {/* ── Stat chips ─────────────────────────────────────────────── */}
      {(isLoggedIn || everythingLabel) && (
        <div className="mt-5 flex flex-wrap items-stretch gap-2">
          {isLoggedIn && (
            <>
              <StatChip label={t('booth.planned')} value={plannedLabel ?? '—'} sub={approx(planned)} tone="planned" />
              <StatChip label={t('booth.spent')} value={spentLabel ?? formatMoney(0, Object.keys(planned)[0] ?? 'EUR', locale)} sub={approx(spent)} tone="bought" />
            </>
          )}
          {everythingLabel && (
            <div className="flex flex-col justify-center px-2 py-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">{t('booth.buyEverything')}</span>
              <span className="mono text-sm text-muted-foreground">{everythingLabel}</span>
            </div>
          )}
        </div>
      )}

      {/* ── Tabs ───────────────────────────────────────────────────── */}
      <div className="mt-6 flex items-end gap-3 border-b border-border-soft">
        <div role="tablist" className="scrollbar-none -mb-px flex min-w-0 flex-1 gap-5 overflow-x-auto sm:gap-6">
          {TABS.map((k) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                'relative flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 text-sm font-semibold transition-colors',
                tab === k ? cn('text-foreground', conv ? 'border-conv' : 'border-sky') : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {tabLabels[k]}
              {counts[k] > 0 && <span className="mono text-xs font-medium text-faint">{counts[k]}</span>}
            </button>
          ))}
        </div>
        {canEdit && (
          <button type="button" onClick={() => setUploadOpen(true)} className={cn('mb-1.5 flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold shadow-elevated', gradient)}>
            <ImagePlus className="size-4" /><span className="max-sm:hidden">{t('booth.addImages')}</span>
          </button>
        )}
      </div>

      {/* ── Tab panels ─────────────────────────────────────────────── */}
      <div className="mt-5">
        {tab === 'items' && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
            <aside className="order-2 space-y-3 lg:sticky lg:top-20">
              <DiscountsCard booth={booth} canEdit={canEdit} savingsLabel={savingsLabel} />
              {canEdit && (
                <PresetsCard
                  presets={presets.presets}
                  onAdd={presets.add}
                  onRemove={presets.remove}
                  defaultCurrency={standalone[standalone.length - 1]?.currency || 'EUR'}
                />
              )}
              {isAdmin && <PersonBreakdown booth={booth} />}
            </aside>
            <div className="order-1 flex min-w-0 flex-col gap-4">
              <ShoppingList
                booth={booth}
                canMark={canMark}
                onOpen={(f) => setTab((booth.images ?? []).find(i => i.id === f.imageId)?.imageType === 'article' ? 'articles' : 'catalog', f)}
              />
              {standalone.length === 0 && products.some(p => p.catalogImageId) ? (
                // Everything lives on catalog pages: just a compact way to add a plain product.
                canEdit && (
                  <button type="button" onClick={() => setProductDialog({ open: true, product: null })} className="flex min-h-11 items-center gap-2 self-start rounded-xl border border-dashed border-border px-4 text-sm font-semibold text-muted-foreground hover:border-sky hover:text-foreground">
                    <Plus className="size-4" />{t('booth.addProduct')}
                  </button>
                )
              ) : <ItemsList
                products={standalone}
                canEdit={canEdit}
                canMark={canMark}
                conv={conv}
                hasImages={parents.length > 0}
                onAdd={() => setProductDialog({ open: true, product: null })}
                onEdit={(p) => setProductDialog({ open: true, product: p })}
                onDelete={setDeleteTarget}
              />}
            </div>
          </div>
        )}
        {tab === 'catalog' && <CatalogTab booth={booth} canEdit={canEdit} canMark={canMark} focus={focus} />}
        {tab === 'articles' && <ArticlesTab booth={booth} canEdit={canEdit} canMark={canMark} focus={focus} />}
        {tab === 'receipts' && <ReceiptsTab booth={booth} canEdit={canEdit} canMark={canMark} />}
      </div>

      {/* ── Dialogs ────────────────────────────────────────────────── */}
      {canEdit && (
        <>
          <ProductDialog
            open={productDialog.open}
            onOpenChange={(o) => setProductDialog((d) => ({ ...d, open: o }))}
            boothId={booth.id}
            product={productDialog.product}
            boothProducts={products}
            presets={presets.presets}
          />
          <UploadImagesDialog open={uploadOpen} onOpenChange={setUploadOpen} boothId={booth.id} defaultType={uploadType} />
          <EditBoothDialog open={editOpen} onOpenChange={setEditOpen} booth={booth} conv={conv} />
        </>
      )}
      {canManageShares && <ShareBoothDialog open={shareOpen} onOpenChange={setShareOpen} booth={booth} event={event} canManage={canManageShares} />}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null) }}
        title={t('booth.deleteProduct')}
        description={deleteTarget ? `${deleteTarget.name} — ${t('booth.deleteProductDesc')}` : undefined}
        onConfirm={async () => {
          try { if (deleteTarget) await deleteProduct(deleteTarget.id) } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
      <ConfirmDialog
        open={deleteBoothOpen}
        onOpenChange={setDeleteBoothOpen}
        title={t('booth.deleteBoothConfirm', { name: booth.name })}
        description={t('booth.deleteBoothDesc')}
        onConfirm={async () => {
          try {
            await deleteBooth(booth.id, booth.locationId)
            router.push(eventHref)
          } catch (e) {
            toast.error(errorMessage(e))
          }
        }}
      />
    </div>
  )
}

function StatChip({ label, value, sub, tone }: { label: string; value: string; sub: string | null; tone: 'planned' | 'bought' }) {
  return (
    <div className={cn(
      'flex min-w-[7.5rem] flex-col rounded-xl border px-3 py-2',
      tone === 'planned' ? 'border-planned/25 bg-planned/10' : 'border-bought/25 bg-bought/10',
    )}>
      <span className={cn('text-[10px] font-semibold uppercase tracking-wider', tone === 'planned' ? 'text-planned/80' : 'text-bought/80')}>{label}</span>
      <span className={cn('mono text-base font-semibold leading-tight', tone === 'planned' ? 'text-planned' : 'text-bought')}>{value}</span>
      {sub && <span className="mono text-[10px] text-faint">{sub}</span>}
    </div>
  )
}

function BoothSkeleton() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-5 lg:px-8 lg:py-8">
      <Skeleton className="mb-4 h-3 w-48" />
      <div className="flex items-start gap-3.5">
        <Skeleton className="size-14 rounded-2xl sm:size-16" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-7 w-2/3 max-w-sm" />
          <Skeleton className="h-3 w-40" />
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <Skeleton className="h-14 w-32 rounded-xl" />
        <Skeleton className="h-14 w-32 rounded-xl" />
      </div>
      <Skeleton className="mt-6 h-10 w-full max-w-md" />
      <div className="mt-5 space-y-2">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
      </div>
    </div>
  )
}

function EmptyState({ slug, title }: { slug: string | null; title: string }) {
  const { t } = useT()
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
      <SearchX className="mb-4 size-12 text-faint" />
      <h1 className="text-xl font-bold">{title}</h1>
      <Link href={slug ? `/events/${slug}` : '/'} className="mt-6 inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-surface-2">
        <ArrowLeft className="size-4" />{slug ? t('booth.backToEvent') : t('nav.allTrips')}
      </Link>
    </div>
  )
}
