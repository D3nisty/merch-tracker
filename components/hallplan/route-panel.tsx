'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { Check, ChevronUp, ExternalLink, Flag, FlagOff, Route as RouteIcon, RotateCcw, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import type { Booth } from '@/stores/events'
import { Button } from '@/components/ui/button'
import type { RouteStop, StopState } from './route'
import { BoothStatusBadge, StatusUpdatedLine } from '@/components/intel/booth-status'
import { DayChip } from '@/components/intel/day-picker'
import { isUnavailable } from '@/components/intel/intel'

export interface RoutePanelProps {
  stops: RouteStop[]
  mappedCount: number
  states: Map<string, StopState>
  /** boothId → formatted open total ("¥2,400 · €12") */
  openTotals: Map<string, React.ReactNode>
  selectedBoothId: string | null
  completed: number
  picking: boolean
  hasStart: boolean
  hrefFor: (b: Booth) => string
  onFocus: (s: RouteStop) => void
  onToggleVisited: (s: RouteStop) => void
  onTogglePicking: () => void
  onClearStart: () => void
  onReset: () => void
}

/** Progress header + action row. Shared by the desktop panel and the phone sheet. */
export function RouteProgress({ total, completed, className }: { total: number; completed: number; className?: string }) {
  const { t } = useT()
  const pct = total ? Math.round((completed / total) * 100) : 0
  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-foreground">{t('route.progress', { n: completed, m: total })}</span>
        <span className="mono text-faint">{pct}%</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}>
        <div className="grad-progress h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function RoutePanel(p: RoutePanelProps) {
  const { t } = useT()
  const listRef = useRef<HTMLOListElement>(null)

  // Map selection → bring the matching row into view.
  useEffect(() => {
    if (!p.selectedBoothId) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-stop="${CSS.escape(p.selectedBoothId)}"]`)
    const box = el?.closest<HTMLElement>('[data-route-scroll]')
    if (!el || !box || !box.clientHeight) return
    // Scroll only the list container (scrollIntoView would also move the page).
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect()
    const pad = 44 // sticky group header
    if (r.top < b.top + pad) box.scrollBy({ top: r.top - b.top - pad, behavior: 'smooth' })
    else if (r.bottom > b.bottom) box.scrollBy({ top: r.bottom - b.bottom + 8, behavior: 'smooth' })
  }, [p.selectedBoothId])

  if (!p.stops.length) {
    return (
      <div className="flex flex-col items-center px-4 py-8 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-conv/15"><RouteIcon className="size-6 text-conv" /></div>
        <p className="text-sm font-semibold">{t('route.empty')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('route.emptyDesc')}</p>
      </div>
    )
  }

  const rows: React.ReactNode[] = []
  let lastGroup = ''
  let lastHall = ''
  p.stops.forEach((s, i) => {
    const group = i >= p.mappedCount ? 'unmapped' : s.must ? 'must' : 'rest'
    if (group !== lastGroup) {
      lastGroup = group
      lastHall = ''
      rows.push(
        <li key={`g-${group}`} className="sticky top-0 z-[1] -mx-1 bg-card/95 px-1 pb-1 pt-3 backdrop-blur first:pt-0">
          <p className={cn('flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em]', group === 'must' ? 'text-must' : 'text-faint')}>
            {group === 'must' && <Star className="size-3" fill="currentColor" />}
            {t(group === 'must' ? 'route.groupMust' : group === 'rest' ? 'route.groupRest' : 'route.groupUnmapped')}
          </p>
          {group === 'unmapped' && <p className="mt-0.5 text-[11px] normal-case text-faint">{t('route.unmappedHint')}</p>}
        </li>,
      )
    }
    if (s.location.id !== lastHall) {
      lastHall = s.location.id
      rows.push(<li key={`h-${group}-${s.location.id}`} className="px-1 pb-0.5 pt-1.5 text-xs font-semibold text-muted-foreground">{s.location.name}</li>)
    }
    rows.push(<StopRow key={s.booth.id} stop={s} state={p.states.get(s.booth.id) ?? 'stop'} {...p} />)
  })

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap gap-1.5 pb-3">
        <Button
          variant="outline"
          size="sm"
          className={cn('h-9', p.picking && 'border-conv bg-conv/15 text-conv hover:text-conv')}
          aria-pressed={p.picking}
          onClick={p.onTogglePicking}
        >
          <Flag />{p.picking ? t('route.pickingStart') : t('route.setStart')}
        </Button>
        {p.hasStart && (
          <Button variant="ghost" size="sm" className="h-9 text-muted-foreground" onClick={p.onClearStart}>
            <FlagOff />{t('route.clearStart')}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="ml-auto h-9 text-muted-foreground" onClick={p.onReset}>
          <RotateCcw />{t('route.reset')}
        </Button>
      </div>
      <ol ref={listRef} className="space-y-1">{rows}</ol>
    </div>
  )
}

function StopRow({ stop: s, state, openTotals, selectedBoothId, hrefFor, onFocus, onToggleVisited }: { stop: RouteStop; state: StopState } & RoutePanelProps) {
  const { t } = useT()
  const grey = state === 'visited' || state === 'done'
  const next = state === 'next'
  const sel = selectedBoothId === s.booth.id
  const mustOpen = s.open.filter(p => p.priority === 2).length
  const live = s.booth.status ?? null
  const blocked = state !== 'done' && isUnavailable(live)
  return (
    <li
      data-stop={s.booth.id}
      className={cn(
        'flex items-center gap-1 rounded-xl border transition-colors',
        next ? 'border-sky/60 bg-sky/10' : sel ? 'border-conv/60 bg-conv/10' : 'border-transparent hover:bg-muted/60',
      )}
    >
      <button
        type="button"
        onClick={() => onFocus(s)}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-xl py-2 pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-conv"
        aria-label={`${t('route.stopN', { n: s.n })}: ${s.booth.name}`}
      >
        <span
          className={cn(
            'mono flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
            next && 'bg-sky text-on-accent',
            state === 'must' && 'bg-must text-white',
            state === 'stop' && 'bg-planned text-on-accent',
            state === 'visited' && 'bg-muted text-muted-foreground',
            state === 'done' && 'bg-bought text-on-accent',
          )}
        >
          {state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : s.n}
        </span>
        <span className={cn('min-w-0 flex-1', (grey || blocked) && 'opacity-60')}>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn('truncate text-sm font-semibold', (state === 'visited' || blocked) && 'line-through decoration-muted-foreground/60')}>{s.booth.name}</span>
            {s.booth.boothNr && <span className="mono shrink-0 rounded bg-conv/15 px-1 text-[11px] text-conv">{s.booth.boothNr}</span>}
          </span>
          {(live || s.booth.visitDay) && (
            <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
              {live && state !== 'done' && <BoothStatusBadge status={live} size="xs" />}
              {s.booth.visitDay && <DayChip day={s.booth.visitDay} />}
              {live && state !== 'done' && <StatusUpdatedLine status={live} className="min-w-0" />}
            </span>
          )}
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {state === 'done' ? (
              <span className="text-bought">{t('route.allBought')}</span>
            ) : (
              <>
                <span>{t('route.openItems', { n: s.open.length })}</span>
                {mustOpen > 0 && <span className="text-must">{t('route.mustItems', { n: mustOpen })}</span>}
                {openTotals.get(s.booth.id) && <span className="mono text-planned">{openTotals.get(s.booth.id)}</span>}
              </>
            )}
          </span>
        </span>
      </button>
      <Button asChild variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground">
        <Link href={hrefFor(s.booth)} aria-label={t('route.openBooth', { name: s.booth.name })} title={t('route.openBooth', { name: s.booth.name })}>
          <ExternalLink />
        </Link>
      </Button>
      <button
        type="button"
        role="checkbox"
        aria-checked={grey}
        disabled={state === 'done'}
        aria-label={t('route.markVisited', { name: s.booth.name })}
        title={t('route.visited')}
        onClick={() => onToggleVisited(s)}
        className="mr-1 flex size-11 shrink-0 items-center justify-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-conv disabled:cursor-default"
      >
        <span
          className={cn(
            'flex size-6 items-center justify-center rounded-md border-2 transition-colors',
            state === 'done' ? 'border-bought bg-bought text-on-accent'
              : state === 'visited' ? 'border-muted-foreground bg-muted-foreground text-card'
              : 'border-muted-foreground/50',
          )}
        >
          {grey && <Check className="size-4" strokeWidth={3} />}
        </span>
      </button>
    </li>
  )
}

/** Phone: collapsible sheet pinned above the bottom tab bar (non-modal, so the map stays usable). */
export function RouteSheet({ open, onOpenChange, total, completed, children }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  total: number
  completed: number
  children: React.ReactNode
}) {
  const { t } = useT()
  return (
    <div
      className="fixed inset-x-0 z-30 rounded-t-2xl border-t border-border bg-card shadow-pop lg:hidden"
      style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom))' }}
    >
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-controls="route-sheet-list"
        className="flex w-full items-center gap-3 px-4 pb-2 pt-2.5 text-left"
      >
        <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-border" aria-hidden />
        <RouteIcon className="size-4 shrink-0 text-conv" />
        <RouteProgress total={total} completed={completed} className="flex-1" />
        <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
          {open ? t('route.hideList') : t('route.showList')}
          <ChevronUp className={cn('size-4 transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <div id="route-sheet-list" data-route-scroll className="max-h-[52vh] overflow-y-auto overscroll-contain px-3 pb-8 pt-1">
          {children}
        </div>
      )}
      {!open && <div className="h-5" aria-hidden />}
    </div>
  )
}
