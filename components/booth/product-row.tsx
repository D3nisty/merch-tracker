'use client'

import { useState } from 'react'
import { Check, X, MoreHorizontal, Pencil, Trash2, Minus, Plus, ExternalLink, Euro } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useEventsStore, type Product } from '@/stores/events'
import { PriceConverted } from '@/components/common/price-converted'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface Props {
  product: Product
  /** Per-booth edit right (booth.canEdit ?? event.canEdit). */
  canEdit: boolean
  /** Logged in with a viewer person — may mark for self. */
  canMark: boolean
  onEdit: (p: Product) => void
  onDelete: (p: Product) => void
}

/**
 * One product line. Shows ONLY the viewer's own mark state (mark privacy) —
 * `isPlanned`/`isPurchased` are server-substituted with the viewer's mark.
 */
export function ProductRow({ product, canEdit, canMark, onEdit, onDelete }: Props) {
  const { t, locale } = useT()
  const setMark = useEventsStore((s) => s.setMark)
  const updateProduct = useEventsStore((s) => s.updateProduct)
  const viewerPersonId = useEventsStore((s) => s.currentEvent?.viewerPersonId ?? null)
  const [editingPrice, setEditingPrice] = useState(false)
  const [priceDraft, setPriceDraft] = useState('')
  const [busy, setBusy] = useState(false)

  const myMark = viewerPersonId ? (product.marks ?? []).find((m) => m.personId === viewerPersonId) ?? null : null
  const myQty = Math.max(1, myMark?.quantity ?? 1)
  const marked = product.isPlanned || product.isPurchased
  const qtyMultiplier = marked ? myQty : product.quantity || 1

  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    try { await fn() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  const togglePurchased = () => canMark && run(() => setMark(product.id, { isPurchased: !product.isPurchased }))
  const togglePlanned = () => canMark && run(() => setMark(product.id, { isPlanned: !product.isPlanned }))
  const adjustQty = (delta: number) => canMark && run(() => {
    const next = (myMark?.quantity ?? 1) + delta
    // "−" at 1 un-marks entirely.
    return next < 1
      ? setMark(product.id, { isPlanned: false, isPurchased: false })
      : setMark(product.id, { quantity: next })
  })

  function startPriceEdit() {
    if (!canEdit) return
    setPriceDraft(product.price != null ? String(product.price) : '')
    setEditingPrice(true)
  }
  async function savePrice() {
    const n = priceDraft.trim() === '' ? null : Number(priceDraft.replace(',', '.'))
    if (n !== null && (!Number.isFinite(n) || n < 0)) { toast.error(t('booth.invalidPrice')); return }
    await run(() => updateProduct(product.id, { price: n }))
    setEditingPrice(false)
  }

  const priceTone = product.isPurchased ? 'text-bought' : product.isPlanned ? 'text-planned' : 'text-foreground'

  return (
    <div className={cn('group flex items-start gap-3 border-b border-border-soft px-3 py-3 last:border-b-0 sm:px-4', busy && 'opacity-70')}>
      {/* Bought checkbox — 44px touch target on phones */}
      <button
        type="button"
        role="checkbox"
        aria-checked={product.isPurchased}
        aria-label={t('plist.bought')}
        disabled={!canMark}
        onClick={togglePurchased}
        className="-m-2.5 flex size-11 shrink-0 items-center justify-center rounded-xl disabled:cursor-not-allowed sm:-m-1.5 sm:size-8"
      >
        <span className={cn(
          'flex size-[22px] items-center justify-center rounded-md transition-colors',
          product.isPurchased ? 'bg-bought text-on-accent' : 'border-2 border-border',
          !canMark && 'opacity-50',
        )}>
          {product.isPurchased && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      </button>

      {/* Priority bar */}
      <span className={cn(
        'mt-0.5 h-7 w-[3px] shrink-0 rounded-full',
        product.priority === 2 ? 'bg-must' : product.priority === 1 ? 'bg-planned' : 'bg-transparent',
      )} />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn('text-sm font-semibold break-words', product.isPurchased ? 'text-muted-foreground line-through' : 'text-foreground')}>
            {product.name}
          </span>
          {product.website && (
            <a href={product.website} target="_blank" rel="noreferrer" className="text-faint hover:text-sky" aria-label={t('common.website')}>
              <ExternalLink className="size-3.5" />
            </a>
          )}
          {product.priority === 2 && <span className="rounded-md bg-must/15 px-1.5 py-0.5 text-[10px] font-bold text-must">{t('product.must')}</span>}
          {product.priority === 1 && <span className="rounded-md bg-planned/15 px-1.5 py-0.5 text-[10px] font-bold text-planned">{t('product.want')}</span>}
        </div>
        {product.description && <p className="mt-0.5 line-clamp-2 text-xs text-faint">{product.description}</p>}

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {canMark && (
            <button
              type="button"
              onClick={togglePlanned}
              aria-pressed={product.isPlanned}
              className={cn(
                'h-7 rounded-md px-2 text-[11px] font-bold transition-colors max-sm:h-8',
                product.isPlanned ? 'bg-planned/15 text-planned' : 'border border-border text-faint hover:border-planned hover:text-planned',
              )}
            >
              {product.isPlanned ? t('catalog.planned') : t('catalog.planQ')}
            </button>
          )}
          {canMark && marked && (
            <div className="flex h-7 items-center rounded-md border border-border bg-surface-2 max-sm:h-8">
              <button type="button" onClick={() => adjustQty(-1)} aria-label={t('product.qtyDecrement')} title={t('product.qtyDecrement')} className="flex h-full w-8 items-center justify-center text-muted-foreground hover:text-foreground">
                <Minus className="size-3" />
              </button>
              <span className="mono w-6 text-center text-xs">{myQty}</span>
              <button type="button" onClick={() => adjustQty(1)} aria-label={t('product.qtyIncrement')} title={t('product.qtyIncrement')} className="flex h-full w-8 items-center justify-center text-muted-foreground hover:text-foreground">
                <Plus className="size-3" />
              </button>
            </div>
          )}
          {product.size && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{product.size}</span>}
          {product.category && <span className="rounded-md bg-sky/10 px-1.5 py-0.5 text-[10px] text-sky">{product.category}</span>}
          {!marked && product.quantity > 1 && <span className="rounded-md bg-conv/15 px-1.5 py-0.5 text-[10px] text-conv">×{product.quantity}</span>}
        </div>
      </div>

      {/* Price + actions */}
      <div className="flex shrink-0 items-start gap-1">
        {editingPrice ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              inputMode="decimal"
              value={priceDraft}
              onChange={(e) => setPriceDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void savePrice()
                if (e.key === 'Escape') setEditingPrice(false)
              }}
              className="mono h-8 w-20 rounded-lg border border-sky bg-surface-2 px-2 text-xs outline-none"
              aria-label={t('booth.price')}
            />
            <button type="button" onClick={() => void savePrice()} aria-label={t('common.save')} className="flex size-8 items-center justify-center rounded-lg bg-bought text-on-accent"><Check className="size-3.5" /></button>
            <button type="button" onClick={() => setEditingPrice(false)} aria-label={t('common.cancel')} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
          </div>
        ) : product.price != null && product.price > 0 ? (
          <div className="min-w-[4.5rem] text-right">
            <button
              type="button"
              disabled={!canEdit}
              onClick={startPriceEdit}
              title={canEdit ? t('booth.editPrice') : undefined}
              className={cn('mono text-sm font-semibold', priceTone, canEdit && 'hover:underline')}
            >
              {formatMoney(product.price * qtyMultiplier, product.currency || 'EUR', locale)}
            </button>
            {qtyMultiplier > 1 && (
              <div className="mono text-[10px] text-faint">{qtyMultiplier} × {formatMoney(product.price, product.currency || 'EUR', locale)}</div>
            )}
            <PriceConverted amount={product.price * qtyMultiplier} currency={product.currency || 'EUR'} variant="caption" className="text-[10px]" />
          </div>
        ) : canEdit ? (
          <button type="button" onClick={startPriceEdit} title={t('booth.editPrice')} aria-label={t('booth.editPrice')} className="flex size-8 items-center justify-center rounded-lg text-faint hover:text-foreground">
            <Euro className="size-4" />
          </button>
        ) : null}

        {canEdit && !editingPrice && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t('common.edit')} className="-mr-1 flex size-9 items-center justify-center rounded-lg text-faint hover:bg-surface-2 hover:text-foreground sm:size-8">
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEdit(product)}><Pencil />{t('common.edit')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => onDelete(product)}><Trash2 />{t('common.delete')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
