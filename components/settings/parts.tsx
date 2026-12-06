'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { COLOR_BG_MAP } from '@/lib/person-color'

export const PERSON_COLORS = Object.keys(COLOR_BG_MAP)

/** Page title row used by every settings/admin page. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-xl font-bold lg:text-2xl">{title}</h2>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Rounded card with an optional header row. */
export function Section({ title, description, actions, children, className, bodyClassName }: {
  title?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('rounded-2xl border border-border-soft bg-card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border-soft px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            {title && <h3 className="font-semibold">{title}</h3>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  )
}

/** The 8 person colours as 44px touch targets. */
export function ColorPicker({ value, onChange, disabled }: { value: string | null | undefined; onChange: (c: string) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup">
      {PERSON_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          title={c}
          disabled={disabled}
          onClick={() => onChange(c)}
          className="flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <span className={cn(
            'flex size-8 items-center justify-center rounded-full transition-transform',
            COLOR_BG_MAP[c],
            value === c ? 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-card' : 'opacity-80 hover:scale-105 hover:opacity-100',
          )}>
            {value === c && <Check className="size-4 text-white" />}
          </span>
        </button>
      ))}
    </div>
  )
}

/** Small segmented control (2–4 options). */
export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: React.ReactNode }[]
  className?: string
}) {
  return (
    <div className={cn('flex rounded-xl border border-border-soft bg-surface-2 p-1', className)} role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors',
            value === o.value ? 'bg-card text-foreground shadow-elevated' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function RoleBadge({ role, label }: { role: string; label: string }) {
  return (
    <span className={cn(
      'shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
      role === 'admin' ? 'bg-bought/15 text-bought' : role === 'editor' ? 'bg-sky/15 text-sky' : 'bg-muted text-muted-foreground',
    )}>
      {label}
    </span>
  )
}
