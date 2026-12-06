'use client'

import { cn } from '@/lib/utils'
import { useCurrencyStore } from '@/stores/currency'

/**
 * "≈ €12.40" caption beside a price. Hidden when amount is empty, the currency
 * already is the display currency, or the rate hasn't loaded yet (it appears
 * once the fetch lands — the component subscribes to the rates map).
 * Stored prices are never converted — display only.
 */
export function PriceConverted({ amount, currency, date, variant = 'inline', className }: {
  amount: number | null | undefined
  currency: string
  date?: string | null
  variant?: 'inline' | 'caption'
  className?: string
}) {
  useCurrencyStore((s) => s.rates)
  useCurrencyStore((s) => s.displayCurrency)
  const conv = useCurrencyStore.getState().convert(amount ?? null, currency, date)
  if (!conv) return null
  let formatted: string
  try {
    formatted = new Intl.NumberFormat(undefined, { style: 'currency', currency: conv.target, maximumFractionDigits: conv.value >= 100 ? 0 : 2 }).format(conv.value)
  } catch {
    formatted = `${conv.value.toFixed(2)} ${conv.target}`
  }
  return (
    <span
      className={cn('mono whitespace-nowrap text-faint', variant === 'caption' ? 'mt-0.5 block text-xs' : 'ml-1.5 text-xs', className)}
      title={`1 ${currency} = ${conv.rate.toFixed(6)} ${conv.target} (${conv.provider}${conv.fellBack ? ' fallback' : ''})`}
    >
      ≈ {formatted}
    </span>
  )
}
