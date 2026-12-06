'use client'

import { useCallback, useMemo, useState } from 'react'
import { Check, Maximize2, Minimize2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { PriceConverted } from '@/components/common/price-converted'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type Booth, type CatalogImage, type Product } from '@/stores/events'
import { ImageStage } from './image-stage'
import { ImageActionsMenu } from './image-actions'
import { EmptyState } from './articles-tab'
import { imageTitle } from './shared'
import { useMedia } from './use-media'
import type { CatalogTabProps } from './index'
import { useUploadedJump } from './use-media'

export function ReceiptsView({ booth, canEdit, canMark, onAdd }: CatalogTabProps & { onAdd?: () => void }) {
  const { t } = useT()
  const receipts = useMemo(
    () => (booth.images ?? []).filter(i => i.imageType === 'receipt').sort((a, b) => a.sortOrder - b.sortOrder),
    [booth.images],
  )
  const [activeId, setActiveId] = useState<string | null>(null)
  useUploadedJump(booth.id, 'receipt', useCallback((ids: string[]) => setActiveId(ids[0]!), []))
  const active = receipts.find(r => r.id === activeId) ?? receipts[0] ?? null

  if (!active) {
    return (
      <EmptyState
        title={t('picker.noReceipts')}
        hint={t('picker.noReceiptsHint')}
        action={canEdit && onAdd ? <Button onClick={onAdd} className="grad-primary text-on-accent"><Plus /> {t('picker.addReceipt')}</Button> : null}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {(receipts.length > 1 || (canEdit && onAdd)) && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {receipts.map(r => (
            <button
              key={r.id}
              type="button"
              onClick={() => setActiveId(r.id)}
              aria-current={r.id === active.id}
              className={cn(
                'flex h-11 shrink-0 items-center gap-2 rounded-xl border p-1 pr-3 text-sm font-semibold',
                r.id === active.id ? 'border-bought/60 bg-bought/10' : 'border-border-soft bg-card hover:border-border',
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.path} alt="" className="size-8 rounded-lg object-cover" />
              <span className="max-w-[10rem] truncate">{imageTitle(r)}</span>
            </button>
          ))}
          {canEdit && onAdd && (
            <button type="button" onClick={onAdd} className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-border px-3 text-sm font-semibold text-muted-foreground hover:border-sky hover:text-foreground">
              <Plus className="size-4" />{t('picker.addReceipt')}
            </button>
          )}
        </div>
      )}
      <ReceiptDetail key={active.id} receipt={active} booth={booth} canEdit={canEdit} canMark={canMark} />
    </div>
  )
}

function ReceiptDetail({ receipt, booth, canEdit, canMark }: { receipt: CatalogImage; booth: Booth; canEdit: boolean; canMark: boolean }) {
  const { t, locale } = useT()
  const isDesktop = useMedia('(min-width: 1024px)')
  const [full, setFull] = useState(false)
  const [q, setQ] = useState('')
  // Article price sources are shop listings elsewhere, not things on a booth receipt.
  const products = useMemo(() => {
    const articleIds = new Set((booth.images ?? []).filter(i => i.imageType === 'article').map(i => i.id))
    return (booth.products ?? []).filter(p => !p.catalogImageId || !articleIds.has(p.catalogImageId))
  }, [booth.products, booth.images])
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const items = needle ? products.filter(p => `${p.name} ${p.size ?? ''} ${p.category ?? ''}`.toLowerCase().includes(needle)) : products
    // Bought first, then planned, then the rest — what you most likely want to tick is on top.
    const rank = (p: Product) => (p.isPurchased ? 0 : p.isPlanned ? 1 : 2)
    return [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  }, [products, q])
  const bought = products.filter(p => p.isPurchased)

  const totals = useMemo(() => {
    const m: Record<string, number> = {}
    for (const p of bought) if (p.price != null) m[p.currency] = (m[p.currency] ?? 0) + p.price
    return m
  }, [bought])

  return (
    <div className={cn('overflow-hidden rounded-2xl border border-border-soft bg-card lg:grid lg:grid-cols-[minmax(0,1fr)_380px]', full && 'fixed inset-0 z-50 flex flex-col rounded-none border-0 bg-background lg:grid')}>
      <div className={cn('flex min-w-0 flex-col', full && 'min-h-0 flex-1')}>
        <header className="flex items-center gap-2 border-b border-border-soft px-3 py-2">
          <div className="min-w-0 flex-1 px-1">
            <div className="truncate text-sm font-bold">{imageTitle(receipt)}</div>
            <div className="text-[11px] text-muted-foreground">{new Date(receipt.createdAt).toLocaleDateString(locale === 'de' ? 'de-DE' : 'en-GB')}</div>
          </div>
          <Button variant="ghost" size="icon" aria-label={full ? t('picker.exitFullscreen') : t('picker.fullscreen')} onClick={() => setFull(f => !f)}>
            {full ? <Minimize2 /> : <Maximize2 />}
          </Button>
          <ImageActionsMenu image={receipt} canEdit={canEdit} />
        </header>
        <div className={cn('bg-[#05080c]', (full || isDesktop) ? 'min-h-0 flex-1 lg:h-[min(72vh,760px)]' : '')}>
          <ImageStage key={receipt.id} src={receipt.path} alt={imageTitle(receipt)} fill={full || isDesktop} wheelZoom={full} className={full || isDesktop ? 'h-full' : ''} />
        </div>
      </div>
      <aside className={cn('flex min-h-0 flex-col border-t border-border-soft lg:border-l lg:border-t-0', full && 'max-h-[45vh] lg:max-h-none')}>
        <div className="border-b border-border-soft px-4 py-3">
          <h3 className="font-display text-[15px] font-bold">{t('picker.whatsOnReceipt')}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{canMark ? t('catalog.receiptChecklist') : t('picker.receiptReadOnly')}</p>
          {products.length > 6 && (
            <label className="mt-2.5 flex h-9 items-center gap-2 rounded-lg border border-border px-2.5 focus-within:border-sky">
              <Search className="size-3.5 text-faint" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('picker.search')} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
            </label>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-2 lg:max-h-none">
          {products.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">{t('catalog.noProductsInBooth')}</li>}
          {list.map(p => <ReceiptRow key={p.id} product={p} canMark={canMark} />)}
        </ul>
        {bought.length > 0 && (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-border-soft px-4 py-3 text-sm">
            <span className="text-muted-foreground">{bought.length} {t('catalog.markedAsPurchased')}</span>
            <span className="ml-auto flex flex-wrap items-baseline gap-x-3">
              {Object.entries(totals).map(([cur, v]) => (
                <span key={cur} className="mono font-semibold text-bought">{formatMoney(v, cur, locale)}<PriceConverted amount={v} currency={cur} date={receipt.createdAt.slice(0, 10)} /></span>
              ))}
            </span>
          </div>
        )}
      </aside>
    </div>
  )
}

function ReceiptRow({ product, canMark }: { product: Product; canMark: boolean }) {
  const { locale } = useT()
  const togglePurchased = useEventsStore(s => s.togglePurchased)
  const [busy, setBusy] = useState(false)
  const on = product.isPurchased
  return (
    <li>
      <button
        type="button"
        disabled={!canMark || busy}
        onClick={async () => {
          setBusy(true)
          try { await togglePurchased(product) } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
        }}
        className={cn('flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors enabled:hover:bg-surface-2 disabled:cursor-default')}
        aria-pressed={on}
      >
        <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border-2', on ? 'border-bought bg-bought text-on-accent' : 'border-border')}>
          {on && <Check className="size-3.5" strokeWidth={3} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-sm font-medium', on && 'text-muted-foreground line-through decoration-bought/60')}>{product.name}</span>
          {(product.size || product.category) && <span className="block truncate text-xs text-faint">{[product.size, product.category].filter(Boolean).join(' · ')}</span>}
        </span>
        {product.isPlanned && !on && <span className="size-1.5 shrink-0 rounded-full bg-planned" />}
        <span className="mono shrink-0 text-sm">{product.price != null ? formatMoney(product.price, product.currency, locale) : '—'}</span>
      </button>
    </li>
  )
}
