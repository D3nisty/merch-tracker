'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ListChecks, Search, X } from 'lucide-react'
import { PriceConverted } from '@/components/common/price-converted'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type Booth, type CatalogImage, type Product } from '@/stores/events'
import { BundleHints } from '@/components/money/bundle-hints'
import { MarkControls, RegionThumb, priceRange } from './item-list'
import { RegionLightbox } from './region-lightbox'
import { groupProducts, groupState, imageTitle, STATE_STYLES, type ItemGroup } from './shared'

type Filter = 'marked' | 'planned' | 'bought' | 'all'

/** Where a shopping-list row lives: a catalog page region, or an article. */
export interface CatalogFocus { imageId: string; key?: string }

// Natural aspect ratio per image URL — the crops need it before the page is opened.
const aspectCache = new Map<string, number>()
function useAspects(srcs: string[]) {
  const [, bump] = useState(0)
  useEffect(() => {
    let alive = true
    for (const src of srcs) {
      if (aspectCache.has(src)) continue
      const img = new Image()
      img.onload = () => {
        if (img.naturalWidth) aspectCache.set(src, img.naturalWidth / img.naturalHeight)
        if (alive) bump(n => n + 1)
      }
      img.src = src
    }
    return () => { alive = false }
  }, [srcs.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  return (src: string) => aspectCache.get(src) ?? null
}

interface Row { key: string; group: ItemGroup; image: CatalogImage; page: number | null }

/**
 * "My list" for one booth: every item drawn on a catalog page (and every article
 * price source) in one scrollable list with the region cropped out as its picture.
 * At a convention this is what you walk up to the booth with.
 */
export function ShoppingList({ booth, canMark, onOpen }: { booth: Booth; canMark: boolean; onOpen: (f: CatalogFocus) => void }) {
  const { t, locale } = useT()
  const [q, setQ] = useState('')

  const rows = useMemo<Row[]>(() => {
    const images = (booth.images ?? []).filter(i => !i.parentId)
    const pages = images.filter(i => i.imageType === 'catalog').sort((a, b) => a.sortOrder - b.sortOrder)
    const articles = images.filter(i => i.imageType === 'article').sort((a, b) => a.sortOrder - b.sortOrder)
    const products = booth.products ?? []
    const out: Row[] = []
    pages.forEach((img, i) => {
      for (const g of groupProducts(products.filter(p => p.catalogImageId === img.id))) out.push({ key: `${img.id}:${g.key}`, group: g, image: img, page: i + 1 })
    })
    for (const img of articles) {
      // One row per article; its price sources become the variants.
      const sources = products.filter(p => p.catalogImageId === img.id)
      if (!sources.length) continue
      out.push({ key: `${img.id}:article`, group: { key: 'article', name: imageTitle(img), rect: null, variants: sources }, image: img, page: null })
    }
    return out
  }, [booth.images, booth.products])

  // "My list" also holds items the viewer bought for someone else.
  const me = useEventsStore(s => s.currentEvent?.viewerPersonId ?? null)
  const isMine = (r: Row) => groupState(r.group) !== 'open'
    || (!!me && r.group.variants.some(v => (v.marks ?? []).some(m => m.personId !== me && m.isPurchased && m.paidByPersonId === me)))

  const counts = useMemo(() => {
    const st = rows.map(r => groupState(r.group))
    return { all: rows.length, planned: st.filter(s => s === 'planned').length, bought: st.filter(s => s === 'bought').length, marked: rows.filter(isMine).length }
  }, [rows, me]) // eslint-disable-line react-hooks/exhaustive-deps

  // Start on "My list" when something is marked, otherwise show everything.
  const [filter, setFilter] = useState<Filter>(() => (counts.marked > 0 ? 'marked' : 'all'))

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter(r => {
      const st = groupState(r.group)
      if (filter === 'marked' && !isMine(r)) return false
      if (filter === 'planned' && st !== 'planned') return false
      if (filter === 'bought' && st !== 'bought') return false
      if (needle && !`${r.group.name} ${r.group.variants.map(v => `${v.name} ${v.size ?? ''} ${v.category ?? ''}`).join(' ')}`.toLowerCase().includes(needle)) return false
      return true
    })
  }, [rows, filter, q, me]) // eslint-disable-line react-hooks/exhaustive-deps

  const aspectOf = useAspects(useMemo(() => [...new Set(rows.filter(r => r.group.rect).map(r => r.image.path))], [rows]))

  if (rows.length === 0) return null

  const chips: Array<{ key: Filter; label: string; on: string }> = [
    { key: 'marked', label: t('shop.mine'), on: 'bg-sky text-on-accent' },
    { key: 'planned', label: t('plist.planned'), on: 'bg-planned/15 text-planned' },
    { key: 'bought', label: t('plist.bought'), on: 'bg-bought/15 text-bought' },
    { key: 'all', label: t('plist.all'), on: 'bg-surface-2 text-foreground ring-1 ring-border' },
  ]

  return (
    <section className="overflow-clip rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center gap-2 border-b border-border-soft px-3 py-2.5 sm:px-4">
        <ListChecks className="size-4 text-sky" />
        <h2 className="font-display text-[15px] font-bold">{t('shop.title')}</h2>
        <span className="text-xs text-muted-foreground">{t('shop.summary', { planned: counts.planned, bought: counts.bought, total: counts.all })}</span>
        <div className="scrollbar-none ml-auto flex max-w-full gap-1 overflow-x-auto">
          {chips.map(c => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              aria-pressed={filter === c.key}
              className={cn('flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors', filter === c.key ? c.on : 'text-muted-foreground hover:text-foreground')}
            >
              {c.label}<span className="mono opacity-70">{counts[c.key]}</span>
            </button>
          ))}
        </div>
        {rows.length > 8 && (
          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-surface-2 px-2.5 focus-within:border-sky">
            <Search className="size-3.5 text-faint" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('picker.search')} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
            {q && <button type="button" aria-label={t('common.close')} onClick={() => setQ('')} className="text-faint hover:text-foreground"><X className="size-3.5" /></button>}
          </label>
        )}
      </header>

      {canMark && <BundleHints booth={booth} className="border-b border-border-soft px-3 py-2.5 sm:px-4" />}

      {shown.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">{filter === 'marked' ? t('shop.empty') : t('picker.noneInFilter')}</p>
          {filter === 'marked' && <p className="mt-1 text-xs text-faint">{t('shop.emptyHint')}</p>}
        </div>
      ) : (
        <ul className="divide-y divide-border-soft">
          {shown.map(r => (
            <ShopRow key={r.key} row={r} aspect={aspectOf(r.image.path)} canMark={canMark} locale={locale} onOpen={() => onOpen({ imageId: r.image.id, key: r.group.rect ? r.group.key : undefined })} />
          ))}
        </ul>
      )}
    </section>
  )
}

function ShopRow({ row, aspect, canMark, locale, onOpen }: { row: Row; aspect: number | null; canMark: boolean; locale: 'en' | 'de'; onOpen: () => void }) {
  const { t } = useT()
  const { group, image, page } = row
  const st = groupState(group)
  const isArticle = page === null
  const first = group.variants[0]!
  // Mark controls only where they matter: the variants you marked, or all when nothing is marked yet.
  const me = useEventsStore(s => s.currentEvent?.viewerPersonId ?? null)
  const boughtForOthers = (v: Product) => !!me && (v.marks ?? []).some(m => m.personId !== me && m.isPurchased && m.paidByPersonId === me)
  const marked = group.variants.filter(v => v.isPlanned || v.isPurchased || boughtForOthers(v))
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState(false)
  const controls = expanded || marked.length === 0 ? group.variants : marked
  const meta = isArticle ? t('shop.article') : [first.category, t('shop.page', { n: page })].filter(Boolean).join(' · ')

  return (
    <li className="flex gap-3 px-3 py-3 sm:px-4">
      <button type="button" onClick={() => setZoom(true)} className="relative shrink-0 cursor-zoom-in self-start" aria-label={t('shop.enlarge')} title={t('shop.enlarge')}>
        {group.rect && aspect ? (
          <RegionThumb src={image.path} rect={group.rect} aspect={aspect} className="h-16" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image.path} alt="" loading="lazy" className="size-16 rounded-md border border-border-soft object-cover" />
        )}
        <span className={cn('absolute -left-1 -top-1 size-3 rounded-[4px] ring-2 ring-card', STATE_STYLES[st].dot)} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{group.name}</div>
            <div className="truncate text-xs text-muted-foreground">{meta}</div>
          </div>
          <span className="mono shrink-0 text-sm">{priceRange(group, locale)}</span>
          <button type="button" onClick={onOpen} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-faint hover:bg-surface-2 hover:text-foreground" aria-label={t('shop.showInCatalog')} title={t('shop.showInCatalog')}>
            <ArrowUpRight className="size-4" />
          </button>
        </div>
        {canMark && (
          <div className="flex flex-col gap-1.5">
            {controls.map(v => <VariantLine key={v.id} product={v} label={isArticle ? v.name : v.size ?? t('picker.oneSize')} canMark={canMark} locale={locale} />)}
            {!expanded && marked.length > 0 && marked.length < group.variants.length && (
              <button type="button" onClick={() => setExpanded(true)} className="self-start text-xs font-semibold text-muted-foreground hover:text-foreground">
                {t('shop.moreOptions', { n: group.variants.length - marked.length })}
              </button>
            )}
          </div>
        )}
      </div>
      <RegionLightbox open={zoom} onOpenChange={setZoom} src={image.path} rect={group.rect} aspect={aspect} title={group.name} subtitle={meta} onShowInCatalog={onOpen} />
    </li>
  )
}

function VariantLine({ product, label, canMark, locale }: { product: Product; label: string; canMark: boolean; locale: 'en' | 'de' }) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
      <span className="flex min-w-[7rem] items-baseline gap-2 text-xs">
        <span className="font-semibold">{label}</span>
        <span className="mono text-muted-foreground">{product.price != null ? formatMoney(product.price, product.currency, locale) : '—'}</span>
        <PriceConverted amount={product.price} currency={product.currency} />
      </span>
      <div className="w-full min-w-0 sm:flex-1"><MarkControls product={product} canMark={canMark} /></div>
    </div>
  )
}
