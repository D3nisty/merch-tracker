'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, ChevronDown, Plus, ShoppingBag, X, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import type { Product } from '@/stores/events'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ProductRow } from './product-row'
import { formatCostMap } from './shared'

type Filter = 'all' | 'planned' | 'bought' | 'must'
type Sort = 'priority' | 'name' | 'price'

interface Props {
  /** Standalone products (not tied to a catalog image). */
  products: Product[]
  canEdit: boolean
  canMark: boolean
  conv: boolean
  hasImages: boolean
  onAdd: () => void
  onEdit: (p: Product) => void
  onDelete: (p: Product) => void
}

/**
 * The "scroll-hunt fix" product list: sticky toolbar (search + state chips +
 * sort), category sticky sub-headers with per-group totals, footer bar.
 * Local UI state only.
 */
export function ItemsList({ products, canEdit, canMark, conv, hasImages, onAdd, onEdit, onDelete }: Props) {
  const { t, locale } = useT()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('priority')
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [toolbarH, setToolbarH] = useState(0)

  // Category headers stick just below the (wrapping) toolbar.
  useEffect(() => {
    const el = toolbarRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setToolbarH(el.offsetHeight))
    ro.observe(el)
    setToolbarH(el.offsetHeight)
    return () => ro.disconnect()
  }, [products.length > 0])

  const counts = useMemo(() => ({
    all: products.length,
    planned: products.filter((p) => p.isPlanned).length,
    bought: products.filter((p) => p.isPurchased).length,
    must: products.filter((p) => p.priority === 2).length,
  }), [products])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = products.filter((p) => {
      if (filter === 'planned' && !p.isPlanned) return false
      if (filter === 'bought' && !p.isPurchased) return false
      if (filter === 'must' && p.priority !== 2) return false
      if (q && !`${p.name} ${p.category ?? ''} ${p.size ?? ''} ${p.description ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
    return [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'price') return (b.price ?? 0) - (a.price ?? 0) || a.name.localeCompare(b.name)
      return (b.priority ?? 0) - (a.priority ?? 0) || a.name.localeCompare(b.name)
    })
  }, [products, search, filter, sort])

  const groups = useMemo(() => {
    const map = new Map<string, Product[]>()
    for (const p of filtered) {
      const key = p.category?.trim() || t('plist.uncategorized')
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(p)
    }
    return [...map.entries()].map(([label, items]) => {
      const byCur: Record<string, number> = {}
      for (const p of items) {
        if (!p.price) continue
        const cur = p.currency || 'EUR'
        byCur[cur] = (byCur[cur] ?? 0) + p.price * (p.quantity || 1)
      }
      return { label, items, total: formatCostMap(byCur, locale, 0) }
    })
  }, [filtered, t, locale])

  if (!products.length) {
    return (
      <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center">
        <ShoppingBag className="mx-auto mb-3 size-10 text-faint" />
        <p className="text-sm text-muted-foreground">{hasImages ? t('booth.noTextProducts') : t('booth.noContent')}</p>
        {canEdit && (
          <>
            <p className="mt-1 text-xs text-faint">{t('booth.uploadHint')}</p>
            <button type="button" onClick={onAdd} className={cn('mt-5 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-bold', conv ? 'grad-conv' : 'grad-primary')}>
              <Plus className="size-4" />{t('booth.addProduct')}
            </button>
          </>
        )}
      </div>
    )
  }

  const chips: { key: Filter; label: string; active: string; idle: string }[] = [
    { key: 'all', label: t('plist.all'), active: 'bg-sky text-on-accent font-bold', idle: 'text-muted-foreground hover:text-foreground' },
    { key: 'planned', label: t('plist.planned'), active: 'bg-planned/15 text-planned', idle: 'text-planned/80 hover:text-planned' },
    { key: 'bought', label: t('plist.bought'), active: 'bg-bought/15 text-bought', idle: 'text-bought/80 hover:text-bought' },
    { key: 'must', label: t('plist.must'), active: 'bg-must/15 text-must', idle: 'text-must/80 hover:text-must' },
  ]
  const sortLabel = { priority: t('plist.priority'), name: t('plist.name'), price: t('plist.price') }[sort]

  return (
    // overflow-clip (not hidden) keeps the rounded corners without breaking `position: sticky`.
    <div className="overflow-clip rounded-2xl border border-border bg-card [--shell-h:3.5rem] lg:[--shell-h:4rem]">
      <div
        ref={toolbarRef}
        className="sticky top-[var(--shell-h)] z-20 flex flex-wrap items-center gap-2 border-b border-border-soft bg-sidebar/95 px-3 py-2.5 backdrop-blur sm:px-4"
      >
        <label className="flex h-10 min-w-0 flex-1 basis-48 items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 focus-within:border-sky/60 sm:h-9">
          <Search className="size-4 shrink-0 text-faint" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('plist.search')}
            className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-faint"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} aria-label={t('common.close')} className="text-faint hover:text-foreground"><X className="size-3.5" /></button>
          )}
        </label>
        <div className="flex min-w-0 items-center gap-2 max-sm:w-full">
          <div className="scrollbar-none flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2 p-1">
            {chips.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={filter === c.key}
                onClick={() => setFilter(c.key)}
                className={cn('flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors', filter === c.key ? c.active : c.idle)}
              >
                {c.label}<span className="mono opacity-70">{counts[c.key]}</span>
              </button>
            ))}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-border px-3 text-xs text-muted-foreground hover:text-foreground sm:h-9">
                <span className="max-sm:hidden">{t('plist.sort')}:</span> {sortLabel}<ChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(['priority', 'name', 'price'] as const).map((o) => (
                <DropdownMenuItem key={o} onSelect={() => setSort(o)} className={cn(sort === o && 'text-sky')}>
                  <Check className={cn(sort === o ? 'opacity-100' : 'opacity-0')} />{t(`plist.${o}`)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {groups.map((g) => (
        <section key={g.label}>
          <div
            className="sticky z-10 flex items-center justify-between gap-2 border-b border-border-soft bg-surface-2 px-4 py-2"
            style={{ top: `calc(var(--shell-h) + ${toolbarH}px)` }}
          >
            <span className={cn('truncate font-display text-[11px] font-bold uppercase tracking-[0.08em]', conv ? 'text-conv' : 'text-sky')}>{g.label}</span>
            <span className="mono shrink-0 text-[11px] text-faint">{g.items.length}{g.total && ` · ${g.total}`}</span>
          </div>
          {g.items.map((p) => (
            <ProductRow key={p.id} product={p} canEdit={canEdit} canMark={canMark} onEdit={onEdit} onDelete={onDelete} />
          ))}
        </section>
      ))}
      {!groups.length && <div className="px-4 py-10 text-center text-sm text-faint">{t('booth.noMatches')}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-sidebar px-4 py-3">
        <div className="text-xs text-muted-foreground">
          {t('plist.showing')} <b className="text-foreground">{filtered.length}</b> ·{' '}
          <b className="text-bought">{counts.bought}</b> {t('plist.bought').toLowerCase()} ·{' '}
          <b className="text-planned">{counts.planned}</b> {t('plist.planned').toLowerCase()}
        </div>
        {canEdit && (
          <button type="button" onClick={onAdd} className={cn('hidden min-h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold lg:inline-flex', conv ? 'grad-conv' : 'grad-primary')}>
            <Plus className="size-3.5" />{t('booth.addProduct')}
          </button>
        )}
      </div>
    </div>
  )
}
