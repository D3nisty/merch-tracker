'use client'

import Link from 'next/link'
import { ArrowRight, MousePointerClick, Pencil, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useEventsStore, type Booth } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { boothStatus, STATUS_STYLE } from './layout'
import { BoothStatusControl } from '@/components/intel/booth-status'
import { DayChip } from '@/components/intel/day-picker'
import { boothTags } from '@/components/intel/intel'

interface Props {
  booth: Booth | null
  href: string | null
  canEditBooth: boolean
  canDeleteBooth: boolean
  canMark: boolean
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
}

/** Selected-booth summary next to (desktop) or below (mobile) the hall plan. */
export function BoothPanel({ booth, href, canEditBooth, canDeleteBooth, canMark, onEdit, onDelete, onClose }: Props) {
  const { t, locale } = useT()
  const togglePurchased = useEventsStore(s => s.togglePurchased)

  if (!booth) {
    return (
      <div className="hidden flex-col items-center rounded-2xl border border-dashed border-border px-6 py-10 text-center xl:flex">
        <MousePointerClick className="mb-3 size-9 text-faint" />
        <p className="text-sm font-medium">{t('hallplan.selectBooth')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('hallplan.selectBoothHint')}</p>
      </div>
    )
  }

  const products = booth.products ?? []
  const totals = new Map<string, { all: number; bought: number }>()
  for (const p of products) {
    if (p.price == null) continue
    const cur = totals.get(p.currency) ?? { all: 0, bought: 0 }
    const line = p.price * (p.quantity || 1)
    cur.all += line
    if (p.isPurchased) cur.bought += line
    totals.set(p.currency, cur)
  }
  const st = boothStatus(booth)

  return (
    <div className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-elevated">
      <div className="border-b border-border-soft p-4">
        <div className="flex items-start gap-3">
          <span className={cn('mt-2 size-2.5 shrink-0 rounded-full', STATUS_STYLE[st].chip)} />
          <h3 className="min-w-0 flex-1 break-words text-lg font-semibold leading-snug">{booth.name}</h3>
          <Button size="icon" variant="ghost" className="-mr-2 -mt-1.5 size-10 shrink-0" aria-label={t('common.close')} onClick={onClose}><X /></Button>
        </div>
        <div className="mt-1 flex items-center gap-2 pl-5.5 text-sm text-muted-foreground">
          {booth.hallNr && <span>{t('hallplan.hall')} {booth.hallNr}</span>}
          {booth.boothNr && <span className="mono rounded bg-conv/15 px-1.5 text-conv">{booth.boothNr}</span>}
          <span className="ml-auto flex">
            {canEditBooth && <Button size="icon" variant="ghost" className="size-10" aria-label={t('hallplan.editBooth')} onClick={onEdit}><Pencil /></Button>}
            {canDeleteBooth && <Button size="icon" variant="ghost" className="-mr-2 size-10 text-must hover:text-must" aria-label={t('common.delete')} onClick={onDelete}><Trash2 /></Button>}
          </span>
        </div>
        {(booth.visitDay || boothTags(booth).length > 0) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5.5">
            {booth.visitDay && <DayChip day={booth.visitDay} />}
            {boothTags(booth).slice(0, 4).map(tag => <span key={tag} className="rounded-full border border-conv/30 px-1.5 py-px text-[10px] font-medium text-conv">#{tag}</span>)}
          </div>
        )}
        <div className="pl-5.5"><BoothStatusControl booth={booth} canSet={canMark} conv /></div>
      </div>

      <div className="max-h-80 space-y-0.5 overflow-y-auto p-2">
        {products.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('hallplan.noProducts')}</p>}
        {products.map(p => (
          <label key={p.id} className={cn('flex min-h-11 items-center gap-3 rounded-lg px-2', canMark && 'cursor-pointer hover:bg-muted/60')}>
            <Checkbox
              className="size-5"
              checked={p.isPurchased}
              disabled={!canMark}
              onCheckedChange={() => togglePurchased(p).catch(e => toast.error(errorMessage(e)))}
            />
            <span className={cn('min-w-0 flex-1 truncate text-sm', p.isPurchased && 'text-muted-foreground line-through')}>{p.name}</span>
            {p.price != null && <span className="mono shrink-0 text-xs text-planned">{formatMoney(p.price, p.currency, locale)}</span>}
          </label>
        ))}
      </div>

      <div className="space-y-3 border-t border-border-soft p-4">
        {[...totals].map(([cur, v]) => (
          <div key={cur} className="flex justify-between text-xs text-muted-foreground">
            <span>{t('hallplan.budget')} · <span className="text-bought">{t('hallplan.spent')}</span></span>
            <span className="mono">
              <span className="text-planned">{formatMoney(v.all, cur, locale)}</span> · <span className="text-bought">{formatMoney(v.bought, cur, locale)}</span>
            </span>
          </div>
        ))}
        {href && (
          <Button asChild className="grad-conv h-11 w-full font-semibold">
            <Link href={href}>{t('hallplan.viewFullDetails')}<ArrowRight /></Link>
          </Button>
        )}
      </div>
    </div>
  )
}
