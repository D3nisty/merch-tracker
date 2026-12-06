'use client'

import { CalendarDays } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { formatDayLong, formatDayShort } from './intel'

/**
 * Segmented day chips: "Any day" + one chip per event day. `value` null = any/all.
 * Used for a booth's planned visit day and for the hall-plan route day filter.
 */
export function DayPicker({ days, value, onChange, anyLabel, tone = 'sky', size = 'md', today, className }: {
  days: string[]
  value: string | null
  onChange: (day: string | null) => void
  anyLabel: string
  tone?: 'sky' | 'conv'
  size?: 'sm' | 'md'
  /** ISO date to mark with a dot (computed after mount by the caller). */
  today?: string
  className?: string
}) {
  const { locale } = useT()
  const active = tone === 'conv' ? 'border-conv bg-conv/15 text-conv' : 'border-sky bg-sky/15 text-sky'
  const base = cn(
    'relative flex shrink-0 items-center gap-1 rounded-lg border font-semibold transition-colors',
    size === 'sm' ? 'min-h-8 px-2.5 text-xs max-sm:min-h-9' : 'min-h-9 px-3 text-xs max-sm:min-h-10',
  )
  const idle = 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground'
  // A stale value outside the current range still shows (so it can be cleared).
  const all = value && !days.includes(value) ? [...days, value] : days
  return (
    <div className={cn('flex max-w-full gap-1 overflow-x-auto scrollbar-none', className)} role="radiogroup">
      <button type="button" role="radio" aria-checked={value === null} onClick={() => onChange(null)} className={cn(base, value === null ? active : idle)}>
        {anyLabel}
      </button>
      {all.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={value === d}
          title={formatDayLong(d, locale)}
          onClick={() => onChange(d)}
          className={cn(base, value === d ? active : idle)}
        >
          {formatDayShort(d, locale)}
          {today === d && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-bought" aria-hidden />}
        </button>
      ))}
    </div>
  )
}

/** Tiny "Sat 14" chip for tiles and route rows. */
export function DayChip({ day, className }: { day: string; className?: string }) {
  const { t, locale } = useT()
  return (
    <span
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-md bg-sky/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky', className)}
      title={t('intel.visitOn', { day: formatDayLong(day, locale) })}
    >
      <CalendarDays className="size-3" />{formatDayShort(day, locale)}
    </span>
  )
}
