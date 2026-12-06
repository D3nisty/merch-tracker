'use client'

import { BadgeCheck, Sparkles } from 'lucide-react'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { bundleHints, discountMatches, type BundleHint } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useEvents, type Booth, type BoothDiscount, type Product } from '@/stores/events'

function discountLabel(d: BoothDiscount, t: ReturnType<typeof useT>['t'], locale: 'en' | 'de') {
  if (d.label?.trim()) return d.label.trim()
  if (d.type === 'bundle' && d.bundlePrice != null && d.bundleCurrency) {
    return t('money.bundleDefault', { n: d.triggerQty, price: formatMoney(d.bundlePrice, d.bundleCurrency, locale) })
  }
  return t('money.bogoDefault', { pay: d.triggerQty - (d.freeQty ?? 0), free: d.freeQty ?? 0 })
}

/** The viewer's bundle progress for one booth (recomputes on every tree/rate change). */
export function useBundleHints(booth: Booth | undefined): BundleHint[] {
  const store = useEvents()
  const pid = store.currentEvent?.viewerPersonId ?? null
  if (!booth || !pid) return []
  return bundleHints(booth, pid, store.unitsForBooth, store.applyBoothDiscounts)
}

/**
 * Compact chips: "1 more A4 → 3 for €40 applies (saves ≈ €5)" and "… applied ✓".
 * Pass `products` to only show discounts that concern those products (item cards).
 */
export function BundleHints({ booth, products, className }: { booth: Booth | undefined; products?: Product[]; className?: string }) {
  const { t, locale } = useT()
  const all = useBundleHints(booth)
  const hints = products ? all.filter(h => products.some(p => discountMatches(h.discount, p))) : all
  if (!hints.length) return null
  return (
    <ul className={cn('flex flex-col gap-1.5', className)}>
      {hints.map(h => {
        const label = discountLabel(h.discount, t, locale)
        return (
          <li key={`${h.discount.id}:${h.currency}`} className="flex flex-col gap-1.5">
            {h.batches > 0 && (
              <span className="inline-flex items-start gap-1.5 self-start rounded-lg bg-bought/12 px-2.5 py-1.5 text-xs font-semibold text-bought">
                <BadgeCheck className="mt-px size-3.5 shrink-0" />
                <span>
                  {h.batches > 1 ? t('money.bundleAppliedN', { label, n: h.batches }) : t('money.bundleApplied', { label })}
                  <span className="mono ml-1.5 font-normal opacity-80">{t('money.bundleSaves', { amount: formatMoney(h.saved, h.currency, locale) })}</span>
                </span>
              </span>
            )}
            {h.need > 0 && (
              <span className="inline-flex items-start gap-1.5 self-start rounded-lg border border-dashed border-planned/50 bg-planned/10 px-2.5 py-1.5 text-xs font-semibold text-planned">
                <Sparkles className="mt-px size-3.5 shrink-0" />
                <span>{t('money.bundleAlmost', { n: h.need, scope: h.discount.scopeValue, label, amount: formatMoney(h.extra, h.currency, locale) })}</span>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
