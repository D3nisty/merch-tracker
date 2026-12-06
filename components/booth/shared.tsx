'use client'

import { useState } from 'react'
import { Plus, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatMoney } from '@/lib/format'
import type { Locale } from '@/lib/i18n'
import { CURRENCIES } from '@/lib/merch-constants'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

/**
 * DialogContent className that turns a centered dialog into a bottom sheet on
 * phones (full width, anchored to the bottom, scrolls internally).
 */
export const sheetDialogClass = cn(
  'max-h-[92dvh] overflow-y-auto rounded-2xl border-border bg-card p-5 sm:max-w-lg',
  'max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]',
)

/** "12.00 € · ¥3,000" — null when every entry is ~0. */
export function formatCostMap(map: Record<string, number>, locale: Locale, digits?: number): string | null {
  const entries = Object.entries(map).filter(([, v]) => Math.abs(v) > 0.005)
  if (!entries.length) return null
  return entries.map(([cur, amt]) => formatMoney(amt, cur, locale, digits)).join(' · ')
}

/** net = gross − savings, per currency (consumer-side, see CLAUDE.md discounts note). */
export function subtractMap(gross: Record<string, number>, minus: Record<string, number>): Record<string, number> {
  const out = { ...gross }
  for (const [cur, v] of Object.entries(minus)) out[cur] = (out[cur] ?? 0) - v
  return out
}

export function FieldLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mb-1.5 text-xs font-semibold text-muted-foreground', className)}>{children}</div>
}

/** Small toggle chip. */
export function Pill({ active, onClick, children, tone = 'sky', className }: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  tone?: 'sky' | 'conv'
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'min-h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors max-sm:min-h-9',
        active
          ? tone === 'conv' ? 'border-conv bg-conv/15 text-conv' : 'border-sky bg-sky/15 text-sky'
          : 'border-border text-muted-foreground hover:border-sky/50 hover:text-foreground',
        className,
      )}
    >
      {children}
    </button>
  )
}

/**
 * Chip row with an inline "+" to type a custom value (session-only; it
 * persists naturally once saved on a product/discount).
 * Single-select (`value: string`) — click the active pill to clear.
 */
export function PillPicker({ options, value, onChange, addLabel }: {
  options: string[]
  value: string
  onChange: (v: string) => void
  addLabel: string
}) {
  const [custom, setCustom] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const all = [...options, ...custom.filter((c) => !options.includes(c))]
  if (value && !all.includes(value)) all.push(value)

  function commit() {
    const v = draft.trim()
    setAdding(false)
    setDraft('')
    if (!v) return
    if (!all.includes(v)) setCustom((c) => [...c, v])
    onChange(v)
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {all.map((o) => (
        <Pill key={o} active={value === o} onClick={() => onChange(value === o ? '' : o)}>{o}</Pill>
      ))}
      {adding ? (
        <span className="flex items-center gap-1">
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commit() }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAdding(false); setDraft('') }
            }}
            className="h-8 w-28 rounded-lg border border-sky bg-surface-2 px-2 text-xs outline-none"
          />
          <button type="button" aria-label="OK" onClick={commit} className="flex size-8 items-center justify-center rounded-lg bg-bought text-on-accent"><Check className="size-3.5" /></button>
          <button type="button" aria-label="Cancel" onClick={() => { setAdding(false); setDraft('') }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
        </span>
      ) : (
        <button
          type="button"
          aria-label={addLabel}
          title={addLabel}
          onClick={() => setAdding(true)}
          className="flex size-8 items-center justify-center rounded-lg border border-dashed border-border text-muted-foreground hover:border-sky hover:text-sky max-sm:size-9"
        >
          <Plus className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/** Compact currency picker (symbol + code). */
export function CurrencySelect({ value, onChange, className, ariaLabel }: {
  value: string
  onChange: (v: string) => void
  className?: string
  ariaLabel?: string
}) {
  const known = CURRENCIES.some((c) => c.code === value)
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn('w-full', className)} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {!known && value && <SelectItem value={value}>{value}</SelectItem>}
        {CURRENCIES.map((c) => (
          <SelectItem key={c.code} value={c.code}>
            <span className="mono w-8 text-muted-foreground">{c.symbol}</span>{c.code}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
