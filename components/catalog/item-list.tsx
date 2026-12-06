'use client'

import { useState } from 'react'
import { Check, ExternalLink, Focus, Minus, Pencil, Plus, Star, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PriceConverted } from '@/components/common/price-converted'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type Product } from '@/stores/events'
import { BundleHints } from '@/components/money/bundle-hints'
import { BuyForButton, PaidForChips, PayMethodMenu, useMarkRunner } from '@/components/money/mark-extras'
import { groupState, STATE_STYLES, type ItemGroup, type Rect } from './shared'

/** The drawn region cropped out of the page — prints often have no real name, the picture is the name. */
export function RegionThumb({ src, rect, aspect, className }: { src: string; rect: Rect; aspect: number; className?: string }) {
  const w = Math.max(rect.w, 0.5), h = Math.max(rect.h, 0.5)
  const cropAspect = Math.min(1.6, Math.max(0.55, (w * aspect) / h))
  return (
    <span className={cn('relative block h-11 shrink-0 overflow-hidden rounded-md border border-border-soft bg-[#05080c]', className)} style={{ aspectRatio: cropAspect }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        loading="lazy"
        draggable={false}
        className="pointer-events-none absolute select-none"
        style={{ width: `${10000 / w}%`, height: `${10000 / h}%`, left: `${(-rect.x / w) * 100}%`, top: `${(-rect.y / h) * 100}%`, maxWidth: 'none' }}
      />
    </span>
  )
}

export function priceRange(g: ItemGroup, locale: 'en' | 'de'): string {
  const priced = g.variants.filter(v => v.price != null)
  if (!priced.length) return '—'
  const cur = priced[0]!.currency
  const vals = priced.filter(v => v.currency === cur).map(v => v.price!)
  const lo = Math.min(...vals), hi = Math.max(...vals)
  return lo === hi ? formatMoney(lo, cur, locale) : `${formatMoney(lo, cur, locale)}–${formatMoney(hi, cur, locale).replace(/^[^\d]*/, '')}`
}

/**
 * Plan / Bought / quantity for one product row, for the viewer's own person —
 * plus the money extras: payment method of the viewer's purchase, "buy for
 * someone else" and the paid-for chips.
 */
export function MarkControls({ product, canMark, size = 'md' }: { product: Product; canMark: boolean; size?: 'md' | 'lg' }) {
  const { t } = useT()
  const myQty = useEventsStore(s => s.myQty)
  const event = useEventsStore(s => s.currentEvent)
  const { busy, run } = useMarkRunner(product.id)
  if (!canMark) return null
  const me = event?.viewerPersonId ?? null
  const qty = myQty(product)
  const marked = product.isPlanned || product.isPurchased
  const own = me ? (product.marks ?? []).find(m => m.personId === me) : undefined
  // Payment method only for purchases the viewer paid themselves.
  const selfPaid = product.isPurchased && !(own?.paidByPersonId && own.paidByPersonId !== me)
  const h = size === 'lg' ? 'h-11' : 'h-9'
  const pill = (on: boolean, tone: 'planned' | 'bought') => cn(
    'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 text-[13px] font-bold transition-colors disabled:opacity-60',
    h,
    on
      ? tone === 'planned' ? 'border-planned bg-planned/15 text-planned' : 'border-bought bg-bought/15 text-bought'
      : 'border-border text-foreground hover:border-muted-foreground',
  )
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-[12rem] flex-1 gap-2">
          <button type="button" disabled={busy} className={pill(product.isPlanned, 'planned')} onClick={() => run({ isPlanned: !product.isPlanned })} aria-pressed={product.isPlanned}>
            <Star className={cn('size-3.5', product.isPlanned && 'fill-current')} />{product.isPlanned ? t('picker.planned') : t('picker.plan')}
          </button>
          <button type="button" disabled={busy} className={pill(product.isPurchased, 'bought')} onClick={() => run({ isPurchased: !product.isPurchased })} aria-pressed={product.isPurchased}>
            <Check className="size-3.5" />{product.isPurchased ? t('picker.bought') : t('picker.buy')}
          </button>
        </div>
        <div className="flex items-center gap-2">
          {marked && (
            <div className={cn('flex items-center rounded-lg border border-border', h)} aria-label={t('picker.quantity')}>
              <button
                type="button"
                disabled={busy}
                aria-label="−"
                className="flex h-full w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                onClick={() => (qty <= 1 ? run({ isPlanned: false, isPurchased: false }) : run({ quantity: qty - 1 }))}
              >
                <Minus className="size-3.5" />
              </button>
              <span className="mono w-6 text-center text-sm">{qty}</span>
              <button type="button" disabled={busy} aria-label="+" className="flex h-full w-10 items-center justify-center text-muted-foreground hover:text-foreground" onClick={() => run({ quantity: qty + 1 })}>
                <Plus className="size-3.5" />
              </button>
            </div>
          )}
          {selfPaid && <PayMethodMenu value={own?.paymentMethod} onPick={m => run({ paymentMethod: m })} className={h} />}
          {event && me && <BuyForButton product={product} event={event} me={me} busy={busy} run={run} className={h} />}
        </div>
      </div>
      {event && me && <PaidForChips product={product} event={event} me={me} busy={busy} run={run} />}
    </div>
  )
}

/** One item (a region with its size variants) in the side panel / sheet. */
export function ItemCard({
  group, open, canEdit, canMark, onToggle, onEdit, onFocus, imageSrc, imageAspect,
}: {
  group: ItemGroup
  open: boolean
  canEdit: boolean
  canMark: boolean
  onToggle: () => void
  onEdit: () => void
  onFocus?: () => void
  /** Page picture + its aspect ratio, for the region thumbnail. */
  imageSrc?: string
  imageAspect?: number | null
}) {
  const { t, locale } = useT()
  const deleteProduct = useEventsStore(s => s.deleteProduct)
  const [confirm, setConfirm] = useState(false)
  const st = groupState(group)
  const first = group.variants[0]!
  const booth = useEventsStore(s => s.currentEvent?.locations?.flatMap(l => l.booths ?? []).find(b => b.id === first.boothId))
  const sizes = group.variants.filter(v => v.size).length
  const meta = [first.category, sizes > 1 ? t('picker.nSizes', { n: sizes }) : group.variants[0]?.size].filter(Boolean).join(' · ')

  return (
    <div className={cn('rounded-xl border transition-colors', open ? 'border-sky/50 bg-surface-2' : 'border-transparent hover:bg-surface-2/60')}>
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-3 px-3 py-2.5 text-left" aria-expanded={open}>
        {group.rect && imageSrc && imageAspect ? (
          <span className="relative shrink-0">
            <RegionThumb src={imageSrc} rect={group.rect} aspect={imageAspect} />
            <span className={cn('absolute -left-1 -top-1 size-2.5 rounded-[3px] ring-2 ring-card', STATE_STYLES[st].dot)} />
          </span>
        ) : (
          <span className={cn('size-2.5 shrink-0 rounded-[3px]', STATE_STYLES[st].dot)} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{group.name}</span>
          {meta && <span className="block truncate text-xs text-muted-foreground">{meta}</span>}
        </span>
        <span className="mono shrink-0 text-sm">{priceRange(group, locale)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-3 pb-3">
          {group.variants.map(v => (
            <div key={v.id} className="flex flex-col gap-2 rounded-lg border border-border-soft bg-card/60 p-2.5">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-semibold">{v.size ?? t('picker.oneSize')}</span>
                <span className="mono ml-auto text-sm font-semibold">{v.price != null ? formatMoney(v.price, v.currency, locale) : '—'}</span>
                <PriceConverted amount={v.price} currency={v.currency} />
              </div>
              <MarkControls product={v} canMark={canMark} />
            </div>
          ))}
          {canMark && <BundleHints booth={booth} products={group.variants} />}
          <div className="flex flex-wrap items-center gap-1">
            {onFocus && group.rect && (
              <Button variant="ghost" size="sm" onClick={onFocus}><Focus /> {t('picker.zoomTo')}</Button>
            )}
            {first.website && (
              <Button variant="ghost" size="sm" asChild>
                <a href={first.website} target="_blank" rel="noopener noreferrer"><ExternalLink /> {t('picker.link')}</a>
              </Button>
            )}
            {canEdit && (
              <>
                <Button variant="ghost" size="sm" className="ml-auto" onClick={onEdit}><Pencil /> {t('common.edit')}</Button>
                <Button variant="ghost" size="sm" className="text-must hover:text-must" onClick={() => setConfirm(true)}><Trash2 /></Button>
              </>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('picker.deleteItemTitle', { name: group.name })}
        description={group.variants.length > 1 ? t('picker.deleteItemDescSizes', { n: group.variants.length }) : undefined}
        confirmLabel={t('common.delete')}
        onConfirm={async () => {
          try {
            for (const v of group.variants) await deleteProduct(v.id)
            setConfirm(false)
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}
