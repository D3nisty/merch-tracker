'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft, ChevronRight, Loader2, Maximize2, Minimize2, MousePointer2, PenLine, Plus, ScanText, SquarePlus, Tags, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type Booth, type CatalogImage, type Product } from '@/stores/events'
import { ImageStage, RegionBox, type StageHandle } from './image-stage'
import { ImageActionsMenu } from './image-actions'
import { ItemForm } from './item-form'
import { ItemCard } from './item-list'
import { pagePrices } from './page-prices'
import { PagePricesDialog } from './page-prices-dialog'
import { groupProducts, groupState, imageTitle, parseOcrPrices, STATE_STYLES, type ItemGroup, type Rect } from './shared'
import { useMedia } from './use-media'

type Filter = 'all' | 'planned' | 'bought'
type NewInitial = { name?: string; price?: number | null; currency?: string; category?: string | null; sizes?: Array<{ size: string; price: string }> }

/** What the next box drawn on this page starts with: the last item's sizes, prices, category and currency. */
function templateFrom(out: Product[]): NewInitial | null {
  const first = out[0]
  if (!first) return null
  const sized = out.filter(p => p.size)
  return {
    currency: first.currency,
    category: first.category,
    sizes: sized.map(p => ({ size: p.size!, price: p.price != null ? String(p.price) : '' })),
    price: sized.length ? null : first.price,
  }
}
type Panel =
  | { kind: 'list' }
  | { kind: 'new'; rect: Rect | null; initial?: NewInitial; series?: boolean }
  | { kind: 'edit'; key: string }

export interface CatalogViewerProps {
  image: CatalogImage
  booth: Booth
  canEdit: boolean
  canMark: boolean
  page: number
  pageCount: number
  onPage: (delta: number) => void
  fullscreen: boolean
  onFullscreen: (v: boolean) => void
  /** Select (and zoom to) this item once the page has loaded. */
  initialSelect?: string
}

export function CatalogViewer({ image, booth, canEdit, canMark, page, pageCount, onPage, fullscreen, onFullscreen, initialSelect }: CatalogViewerProps) {
  const { t, locale } = useT()
  const updateProduct = useEventsStore(s => s.updateProduct)
  const createProduct = useEventsStore(s => s.createProduct)
  const isDesktop = useMedia('(min-width: 1024px)')
  const stage = useRef<StageHandle>(null)
  const root = useRef<HTMLDivElement>(null)

  const boothProducts = useMemo(() => booth.products ?? [], [booth.products])
  const products = useMemo(() => boothProducts.filter(p => p.catalogImageId === image.id), [boothProducts, image.id])
  const groups = useMemo(() => groupProducts(products), [products])

  const [mode, setMode] = useState<'select' | 'draw'>('select')
  const [selected, setSelected] = useState<string | null>(initialSelect ?? null)
  const [panel, setPanel] = useState<Panel>({ kind: 'list' })
  const [filter, setFilter] = useState<Filter>('all')
  const [scale, setScale] = useState(1)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [ocr, setOcr] = useState<null | { running: boolean; items: ReturnType<typeof parseOcrPrices>; added: Set<number> }>(null)
  const [template, setTemplate] = useState<NewInitial | null>(null)
  const [aspect, setAspect] = useState<number | null>(null)
  const [pricesOpen, setPricesOpen] = useState(false)
  const prices = useMemo(() => pagePrices(image), [image])

  const pending = panel.kind === 'new' ? panel.rect : null
  const editing = panel.kind === 'edit' ? groups.find(g => g.key === panel.key) ?? null : null

  const counts = useMemo(() => ({
    all: groups.length,
    planned: groups.filter(g => groupState(g) === 'planned').length,
    bought: groups.filter(g => groupState(g) === 'bought').length,
  }), [groups])
  const shown = filter === 'all' ? groups : groups.filter(g => groupState(g) === filter)

  const select = useCallback((key: string | null) => {
    setSelected(key)
    if (key) {
      setPanel(p => (p.kind === 'list' ? p : { kind: 'list' }))
      setSheetOpen(true)
      // Scroll the card into view in the side list.
      requestAnimationFrame(() => document.getElementById(`item-${image.id}-${key}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    }
  }, [image.id])

  const commitRect = async (g: ItemGroup, r: Rect) => {
    try {
      await Promise.all(g.variants.map(v => updateProduct(v.id, { regionX: r.x, regionY: r.y, regionW: r.w, regionH: r.h })))
      // The group key changes with the rect — keep it selected.
      setSelected(`r:${[r.x, r.y, r.w, r.h].map(v => Math.round(v * 100)).join(',')}`)
    } catch (e) {
      toast.error(errorMessage(e))
      throw e
    }
  }

  const startNew = (rect: Rect | null, initial?: NewInitial, series?: boolean) => {
    setSelected(null)
    setPanel({ kind: 'new', rect, initial, series })
    setSheetOpen(true)
  }

  // "Print 4": numbered per category on this page, so unnamed prints stay tellable apart.
  const autoName = useCallback((category: string) => {
    const n = groups.filter(g => (g.variants[0]?.category ?? '') === category).length + 1
    return `${category || t('picker.item')} ${n}`
  }, [groups, t])

  // Coming from the shopping list: zoom to the item once the picture has a size.
  const focusedOnce = useRef(false)
  useEffect(() => {
    if (!initialSelect || !aspect || focusedOnce.current) return
    const g = groups.find(x => x.key === initialSelect)
    if (!g?.rect) return
    focusedOnce.current = true
    const r = g.rect
    requestAnimationFrame(() => {
      stage.current?.focus(r)
      document.getElementById(`item-${image.id}-${g.key}`)?.scrollIntoView({ block: 'nearest' })
      root.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    })
  }, [initialSelect, aspect, groups, image.id])

  const addRectAtCenter = () => {
    startNew({ x: 40, y: 40, w: 20, h: 20 })
  }

  // Keyboard: only the visible viewer reacts, and only while it has focus or is fullscreen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = root.current
      if (!el) return
      // After a serial-draw save focus falls back to <body>; keep Draw-mode keys working then.
      const idle = mode === 'draw' && (!document.activeElement || document.activeElement === document.body)
      if (!fullscreen && !idle && !el.contains(document.activeElement)) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'Escape') {
        if (panel.kind !== 'list') setPanel({ kind: 'list' })
        else if (mode === 'draw') setMode('select')
        else if (fullscreen) onFullscreen(false)
        else if (selected) setSelected(null)
      } else if (e.key === 'ArrowRight' && pageCount > 1) onPage(1)
      else if (e.key === 'ArrowLeft' && pageCount > 1) onPage(-1)
      else if ((e.key === 'd' || e.key === 'D') && canEdit) setMode('draw')
      else if (e.key === 'v' || e.key === 'V') setMode('select')
      else if (e.key === '+' || e.key === '=') stage.current?.zoomBy(1.4)
      else if (e.key === '-') stage.current?.zoomBy(1 / 1.4)
      else if (e.key === '0') stage.current?.reset()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen, panel.kind, mode, selected, pageCount, onPage, onFullscreen, canEdit])

  // Lock page scroll behind the fullscreen viewer.
  useEffect(() => {
    if (!fullscreen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [fullscreen])

  const runOcr = async () => {
    setOcr({ running: true, items: [], added: new Set() })
    setSheetOpen(true)
    try {
      const { createWorker } = await import('tesseract.js')
      const worker = await createWorker('eng+deu')
      try {
        const { data } = await worker.recognize(image.path)
        const fallback = boothProducts.find(p => p.currency)?.currency ?? 'EUR'
        setOcr({ running: false, items: parseOcrPrices(data.text, fallback), added: new Set() })
      } finally {
        await worker.terminate()
      }
    } catch (e) {
      toast.error(errorMessage(e, t('picker.ocrFailed')))
      setOcr(null)
    }
  }

  const fill = fullscreen || isDesktop
  const split = image.displayMode === 'split' && image.splitCount > 1 ? image.splitCount : 0

  // ── Toolbar ─────────────────────────────────────────────────────────
  const iconBtn = 'size-9 shrink-0'
  const toolbar = (
    <div className="flex items-center gap-1.5 border-b border-border-soft px-2 py-2 sm:px-3">
      {pageCount > 1 && (
        <Button variant="ghost" size="icon" className={iconBtn} aria-label={t('catalog.prevImage')} onClick={() => onPage(-1)}><ChevronLeft /></Button>
      )}
      <div className="min-w-0 flex-1 px-1">
        <div className="truncate text-sm font-bold">{imageTitle(image)}</div>
        {pageCount > 1 && <div className="text-[11px] text-muted-foreground">{t('picker.pageOf', { n: page + 1, total: pageCount })}</div>}
      </div>
      {pageCount > 1 && (
        <Button variant="ghost" size="icon" className={iconBtn} aria-label={t('catalog.nextImage')} onClick={() => onPage(1)}><ChevronRight /></Button>
      )}

      {canEdit && (
        <div className="hidden items-center rounded-lg border border-border p-0.5 sm:flex" role="radiogroup" aria-label={t('picker.mode')}>
          {(['select', 'draw'] as const).map(m => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition-colors',
                mode === m ? (m === 'draw' ? 'grad-primary text-on-accent' : 'bg-surface-2 text-foreground') : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m === 'select' ? <MousePointer2 className="size-3.5" /> : <PenLine className="size-3.5" />}
              {m === 'select' ? t('picker.select') : t('picker.draw')}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center">
        {canEdit && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className={cn(iconBtn, 'hidden sm:inline-flex')} onClick={runOcr} disabled={ocr?.running} aria-label={t('picker.scanPrices')}>
                {ocr?.running ? <Loader2 className="animate-spin" /> : <ScanText />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('picker.scanPrices')}</TooltipContent>
          </Tooltip>
        )}
        <div className="hidden items-center md:flex">
          <Button variant="ghost" size="icon" className={iconBtn} aria-label={t('picker.zoomOut')} onClick={() => stage.current?.zoomBy(1 / 1.4)}><ZoomOut /></Button>
          <button type="button" onClick={() => stage.current?.reset()} className="mono w-12 text-center text-xs text-muted-foreground hover:text-foreground" title={t('picker.resetZoom')}>
            {Math.round(scale * 100)}%
          </button>
          <Button variant="ghost" size="icon" className={iconBtn} aria-label={t('picker.zoomIn')} onClick={() => stage.current?.zoomBy(1.4)}><ZoomIn /></Button>
        </div>
        <Button variant="ghost" size="icon" className={iconBtn} aria-label={fullscreen ? t('picker.exitFullscreen') : t('picker.fullscreen')} onClick={() => onFullscreen(!fullscreen)}>
          {fullscreen ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <ImageActionsMenu
          image={image}
          canEdit={canEdit}
          allowSplit
          triggerClassName={iconBtn}
          extra={canEdit ? (
            <>
              <MenuButton onClick={runOcr} icon={<ScanText />} label={t('picker.scanPrices')} className="sm:hidden" />
              <MenuButton onClick={addRectAtCenter} icon={<SquarePlus />} label={t('catalog.addRect')} />
              <MenuButton onClick={() => setPricesOpen(true)} icon={<Tags />} label={t('extras.pagePrices')} />
            </>
          ) : undefined}
        />
      </div>
    </div>
  )

  // ── Stage with regions ──────────────────────────────────────────────
  const stageEl = (
    <div className={cn('relative min-h-0 bg-[#05080c]', fill ? 'flex-1' : '')}>
      <ImageStage
        key={image.id}
        ref={stage}
        src={image.path}
        alt={imageTitle(image)}
        mode={mode}
        fill={fill}
        wheelZoom={fullscreen}
        splitCount={split || undefined}
        onScaleChange={setScale}
        onAspect={setAspect}
        onSwipe={pageCount > 1 && mode === 'select' && panel.kind === 'list' ? (d) => onPage(d) : undefined}
        onDrawn={(r) => { startNew(r, template ?? undefined, true); setMode('select') }}
        onBackgroundTap={() => { if (panel.kind === 'list') setSelected(null) }}
        className={fill ? 'h-full' : ''}
      >
        {groups.filter(g => g.rect).map(g => {
          const st = groupState(g)
          const isSel = selected === g.key
          const dim = filter !== 'all' && st !== filter
          return (
            <RegionBox
              key={g.key}
              rect={g.rect!}
              label={g.name}
              selected={isSel}
              editable={canEdit && mode === 'select'}
              className={cn(STATE_STYLES[st].box, dim && 'opacity-30')}
              onSelect={() => select(isSel ? null : g.key)}
              onCommit={(r) => commitRect(g, r)}
            />
          )
        })}
        {pending && (
          <RegionBox
            rect={pending}
            selected
            editable
            label={t('picker.newRegion')}
            className="border-dashed border-sky bg-sky/20"
            onCommit={(r) => { setPanel(p => (p.kind === 'new' ? { ...p, rect: r } : p)) }}
          />
        )}
      </ImageStage>

      {/* Mobile draw FAB */}
      {canEdit && (
        <button
          type="button"
          onClick={() => setMode(m => (m === 'draw' ? 'select' : 'draw'))}
          aria-label={mode === 'draw' ? t('picker.select') : t('picker.draw')}
          aria-pressed={mode === 'draw'}
          className={cn(
            'absolute bottom-3 right-3 z-30 flex size-12 items-center justify-center rounded-2xl shadow-pop sm:hidden',
            mode === 'draw' ? 'bg-card text-foreground ring-2 ring-sky' : 'grad-primary text-on-accent',
          )}
        >
          {mode === 'draw' ? <X className="size-5" /> : <PenLine className="size-5" />}
        </button>
      )}
      {mode === 'draw' && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center">
          <span className="rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">{t('picker.drawHint')}</span>
        </div>
      )}
    </div>
  )

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-soft px-3 py-2 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-sky" />{t('picker.stateOpen')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-planned" />{t('picker.statePlanned')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-bought" />{t('picker.stateBought')}</span>
      {split > 0 && (
        <span className="flex items-center gap-1">
          {Array.from({ length: split }, (_, i) => (
            <button
              key={i}
              type="button"
              className="mono h-6 min-w-6 rounded-md border border-border px-1.5 text-[11px] hover:border-conv hover:text-foreground"
              onClick={() => stage.current?.focus({ x: 0, y: (i * 100) / split, w: 100, h: 100 / split })}
              title={`${t('catalog.section')} ${i + 1}`}
            >
              {i + 1}
            </button>
          ))}
        </span>
      )}
      <span className="ml-auto hidden lg:inline">{mode === 'draw' ? t('picker.drawHint') : canEdit ? t('picker.selectHintEdit') : t('picker.selectHint')}</span>
    </div>
  )

  // ── Side panel / sheet content ──────────────────────────────────────
  const panelBody = (
    <div className="flex min-h-0 flex-1 flex-col">
      {panel.kind !== 'list' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className={cn('size-2.5 rounded-[3px]', panel.kind === 'new' ? 'bg-sky' : 'bg-muted-foreground')} />
            <h3 className="font-display text-base font-bold">
              {panel.kind === 'edit' ? t('picker.editItem') : panel.rect ? t('picker.newRegion') : t('picker.newItemNoRegion')}
            </h3>
          </div>
          {panel.kind === 'new' && panel.rect && <p className="mb-3 text-xs text-muted-foreground">{t('picker.adjustHint')}</p>}
          {panel.kind === 'new' && panel.series && template && (
            <p className="mb-3 flex items-center gap-2 rounded-lg bg-sky/10 px-2.5 py-1.5 text-xs text-sky">
              <span className="min-w-0 flex-1">{t('picker.seriesHint')}</span>
              <button type="button" className="shrink-0 font-semibold underline-offset-2 hover:underline" onClick={() => { setTemplate(null); setPanel(p => (p.kind === 'new' ? { ...p, initial: undefined, series: false } : p)) }}>
                {t('picker.seriesClear')}
              </button>
            </p>
          )}
          <ItemForm
            key={panel.kind === 'edit' ? panel.key : `new-${panel.rect ? 'r' : 'n'}-${panel.initial?.name ?? ''}-${panel.initial ? 't' : ''}`}
            boothId={booth.id}
            catalogImageId={image.id}
            rect={pending}
            group={editing}
            boothProducts={boothProducts}
            autoFocus={isDesktop}
            initial={panel.kind === 'new' ? panel.initial : undefined}
            autoName={panel.kind === 'new' ? autoName : undefined}
            pagePrices={prices}
            onCancel={() => setPanel({ kind: 'list' })}
            onDone={(out?: Product[]) => {
              const wasSeries = panel.kind === 'new' && panel.series
              if (panel.kind === 'new' && panel.rect && out?.length) setTemplate(templateFrom(out))
              setPanel({ kind: 'list' })
              const p = out?.[0]
              if (wasSeries) {
                // Serial drawing: straight back to Draw for the next box.
                setMode('draw')
                if (!isDesktop) setSheetOpen(false)
                toast.success(t('picker.seriesNext'))
              } else if (p && p.regionX != null) setSelected(`r:${[p.regionX, p.regionY!, p.regionW!, p.regionH!].map(v => Math.round(v * 100)).join(',')}`)
            }}
          />
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2.5 border-b border-border-soft px-4 pb-3 pt-3.5">
            <div className="flex items-center gap-2">
              <h3 className="font-display text-[15px] font-bold">{t('picker.itemsOnPage')}</h3>
              <span className="mono text-xs text-muted-foreground">{groups.length}</span>
            </div>
            {prices.length > 0 ? (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setPricesOpen(true)}
                title={canEdit ? t('extras.editPagePrices') : t('extras.pagePrices')}
                className={cn(
                  'flex flex-wrap items-center gap-1.5 rounded-lg border border-border-soft bg-surface-2/60 px-2 py-1.5 text-left',
                  canEdit && 'hover:border-sky/60',
                )}
              >
                <Tags className="size-3.5 shrink-0 text-faint" aria-hidden />
                <span className="sr-only">{t('extras.pagePrices')}</span>
                {prices.map(p => (
                  <span key={p.size} className="mono rounded-md bg-card px-1.5 py-0.5 text-[11px]">
                    <span className="text-muted-foreground">{p.size}</span> {formatMoney(p.price, p.currency, locale)}
                  </span>
                ))}
              </button>
            ) : canEdit && (
              <button
                type="button"
                onClick={() => setPricesOpen(true)}
                className="inline-flex h-7 w-fit items-center gap-1.5 rounded-lg border border-dashed border-border px-2 text-[11px] font-semibold text-muted-foreground hover:border-sky hover:text-foreground"
              >
                <Tags className="size-3.5" /> {t('extras.addPagePrices')}
              </button>
            )}
            <div className="flex gap-1.5">
              {(['all', 'planned', 'bought'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold',
                    filter === f
                      ? f === 'planned' ? 'border-planned/60 bg-planned/15 text-planned' : f === 'bought' ? 'border-bought/60 bg-bought/15 text-bought' : 'border-sky/60 bg-sky/15 text-sky'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t(`picker.filter_${f}`)} <span className="mono">{counts[f]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {ocr && (
              <div className="mb-2 rounded-xl border border-conv/40 bg-conv/5 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <ScanText className="size-4 text-conv" />
                  <span className="text-sm font-semibold">{t('catalog.ocrPrices')}</span>
                  <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label={t('common.close')} onClick={() => setOcr(null)}><X /></Button>
                </div>
                {ocr.running ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t('picker.ocrRunning')}</div>
                ) : ocr.items.length === 0 ? (
                  <p className="py-1 text-xs text-muted-foreground">{t('picker.ocrNone')}</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {ocr.items.map((it, i) => (
                      <li key={i} className="flex items-center gap-2 rounded-lg px-1 py-1 text-xs">
                        <span className="min-w-0 flex-1 truncate">{it.text}</span>
                        <span className="mono shrink-0">{formatMoney(it.price, it.currency, locale)}</span>
                        <Button
                          size="xs"
                          variant={ocr.added.has(i) ? 'ghost' : 'outline'}
                          disabled={ocr.added.has(i)}
                          onClick={async () => {
                            try {
                              await createProduct({ boothId: booth.id, catalogImageId: image.id, name: it.text.slice(0, 100), price: it.price, currency: it.currency })
                              setOcr(o => (o ? { ...o, added: new Set(o.added).add(i) } : o))
                            } catch (e) { toast.error(errorMessage(e)) }
                          }}
                        >
                          {ocr.added.has(i) ? t('picker.added') : <><Plus />{t('picker.add')}</>}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {shown.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm text-muted-foreground">{groups.length === 0 ? t('catalog.noProductsLinked') : t('picker.noneInFilter')}</p>
                {groups.length === 0 && canEdit && <p className="mt-1 text-xs text-faint">{t('picker.emptyHint')}</p>}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {shown.map(g => (
                  <div key={g.key} id={`item-${image.id}-${g.key}`}>
                    <ItemCard
                      group={g}
                      open={selected === g.key}
                      canEdit={canEdit}
                      canMark={canMark}
                      onToggle={() => select(selected === g.key ? null : g.key)}
                      onEdit={() => setPanel({ kind: 'edit', key: g.key })}
                      onFocus={g.rect ? () => stage.current?.focus(g.rect!) : undefined}
                      imageSrc={image.path}
                      imageAspect={aspect}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
          {canEdit && (
            <div className="border-t border-border-soft p-2">
              <Button variant="ghost" className="w-full justify-start text-muted-foreground" onClick={() => startNew(null)}>
                <Plus /> {t('picker.addWithoutRegion')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )

  // ── Layout ──────────────────────────────────────────────────────────
  const mobileSheet = fullscreen && !isDesktop
  const selectedGroup = selected ? groups.find(g => g.key === selected) : null

  return (
    <div
      ref={root}
      tabIndex={-1}
      className={cn(
        'scroll-mt-24 outline-none',
        fullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-background lg:grid lg:grid-cols-[minmax(0,1fr)_380px]'
          : 'overflow-hidden rounded-2xl border border-border-soft bg-card lg:grid lg:h-[min(80vh,860px)] lg:grid-cols-[minmax(0,1fr)_360px]',
      )}
    >
      <div className={cn('flex min-h-0 min-w-0 flex-col', fullscreen && 'flex-1', mobileSheet && (sheetOpen ? 'pb-[58vh]' : 'pb-[88px]'))}>
        {toolbar}
        {stageEl}
        {!mobileSheet && legend}
      </div>

      {mobileSheet ? (
        <div
          className={cn(
            'absolute inset-x-0 bottom-0 z-40 flex flex-col rounded-t-[22px] border-t border-border bg-card shadow-pop transition-[height] duration-200',
            sheetOpen ? 'h-[58vh]' : 'h-[88px]',
          )}
        >
          <button type="button" onClick={() => setSheetOpen(o => !o)} aria-label={t('picker.toggleSheet')} className="flex h-7 w-full shrink-0 items-start justify-center pt-2.5">
            <span className="h-1 w-10 rounded-full bg-border" />
          </button>
          {sheetOpen ? panelBody : (
            <button type="button" onClick={() => setSheetOpen(true)} className="flex items-center gap-2 px-5 text-left">
              <span className="font-display text-[15px] font-bold">
                {selectedGroup ? selectedGroup.name : t('picker.nItemsOnPage', { n: groups.length })}
              </span>
              <span className="ml-auto text-xs text-muted-foreground">{t('picker.tapABox')}</span>
            </button>
          )}
        </div>
      ) : (
        <aside className={cn('flex min-h-0 flex-col border-border-soft', 'border-t lg:border-l lg:border-t-0', !isDesktop && !fullscreen && 'max-h-none')}>
          {panelBody}
        </aside>
      )}
      {pricesOpen && <PagePricesDialog image={image} booth={booth} open={pricesOpen} onOpenChange={setPricesOpen} />}
    </div>
  )
}

function MenuButton({ onClick, icon, label, className }: { onClick: () => void; icon: React.ReactNode; label: string; className?: string }) {
  return <DropdownMenuItem onSelect={onClick} className={className}>{icon} {label}</DropdownMenuItem>
}
