'use client'

import { useState } from 'react'
import { SaveOfflineButton } from '@/components/pwa/save-offline-button'
import { ImportExhibitorsDialog } from '@/components/import/import-exhibitors-dialog'
import Link from 'next/link'
import { Globe, Lock, Map as MapIcon, MapPin, CalendarDays, Pencil, Share2, ShoppingBag, Ticket, Plane, Route, Upload, UserPlus, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { countdown, formatDateRange, formatMoney } from '@/lib/format'
import { useCurrencyStore } from '@/stores/currency'
import type { Event } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { MoneyList } from './booth-tile'

interface Props {
  event: Event
  canEdit: boolean
  canShare: boolean
  onEdit: () => void
  onShare: () => void
  /** Travel extras — each button renders only when its handler is passed. */
  onMap?: () => void
  onImport?: () => void
  onParticipants?: () => void
}

const ghostCls = 'h-10 border-white/15 bg-white/5 font-semibold text-white hover:bg-white/10 hover:text-white'

export function EventHeader({ event, canEdit, canShare, onEdit, onShare, onMap, onImport, onParticipants }: Props) {
  const { t, locale } = useT()
  const conv = event.type === 'convention'
  const slug = event.slug ?? event.id
  const cd = countdown(event.date, event.dateTo, locale)
  const dateLabel = formatDateRange(event.date, event.dateTo, locale)
  // Many travel actions → icon-only secondary buttons on phones so they fit one row.
  const compact = !!(onParticipants || onImport) || conv
  const [exhibitorsOpen, setExhibitorsOpen] = useState(false)
  // "My haul" needs a person to have bought something for.
  const showHaul = !!event.viewerPersonId

  return (
    <div className={cn('relative overflow-hidden rounded-2xl border p-5 sm:p-7', conv ? 'cover-conv border-conv/25' : 'cover-travel border-sky/20')}>
      {conv
        ? <Ticket aria-hidden className="pointer-events-none absolute -bottom-10 right-8 size-40 rotate-[-14deg] text-conv/10" />
        : <Plane aria-hidden className="pointer-events-none absolute -bottom-10 right-8 size-40 rotate-[-14deg] text-sky/10" />}

      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-on-accent', conv ? 'bg-conv' : 'bg-sky')}>
              {conv ? t('events.convention') : t('events.travelType')}
            </span>
            {cd && (
              <span className={cn(
                'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                cd.tone === 'live' ? 'bg-bought text-on-accent' : cd.tone === 'soon' ? 'bg-planned/90 text-on-accent' : 'bg-white/10 text-white/85',
              )}>
                {cd.tone === 'live' && <span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-on-accent align-middle" />}
                {cd.label}
              </span>
            )}
            <span className={cn(
              'flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold',
              event.isPublic ? 'bg-bought/20 text-bought' : 'bg-white/10 text-white/70',
            )}>
              {event.isPublic ? <Globe className="size-3" /> : <Lock className="size-3" />}
              {event.isPublic ? t('sharing.public') : t('sharing.private')}
            </span>
          </div>
          <h1 className="break-words text-2xl font-bold leading-tight text-white sm:text-3xl">{event.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/70">
            {dateLabel && <span className="flex items-center gap-1.5"><CalendarDays className="size-3.5" />{dateLabel}</span>}
            {event.location && <span className="flex items-center gap-1.5"><MapPin className="size-3.5" />{event.location}</span>}
          </div>
          {event.description && <p className="mt-3 max-w-2xl whitespace-pre-line text-sm text-white/60">{event.description}</p>}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {conv && (
            <Button asChild className="h-10 flex-1 font-semibold grad-conv sm:flex-none">
              <Link href={`/events/${slug}/hallplan`}><MapIcon />{t('event.hallPlan')}</Link>
            </Button>
          )}
          {conv && (
            <Button asChild variant="outline" className={cn(ghostCls, 'max-sm:w-10 max-sm:px-0')}>
              <Link href={`/events/${slug}/hallplan?route=1`} aria-label={t('route.title')} title={t('route.title')}>
                <Route /><span className="max-sm:sr-only">{t('route.title')}</span>
              </Link>
            </Button>
          )}
          {onMap && (
            <Button className="h-10 flex-1 font-semibold grad-primary sm:flex-none" onClick={onMap}>
              <MapIcon />{t('map.button')}
            </Button>
          )}
          {onParticipants && (
            <Button variant="outline" className={cn(ghostCls, 'max-sm:w-10 max-sm:px-0')} onClick={onParticipants} aria-label={t('participants.title')} title={t('participants.title')}>
              <Users /><span className="max-sm:sr-only">{t('participants.title')}</span>
            </Button>
          )}
          {onImport && (
            <Button variant="outline" size="icon" className={cn(ghostCls, 'size-10')} onClick={onImport} aria-label={t('import.addTitle')} title={t('import.addTitle')}>
              <Upload />
            </Button>
          )}
          {conv && canEdit && (
            <Button variant="outline" size="icon" className={cn(ghostCls, 'size-10')} onClick={() => setExhibitorsOpen(true)} aria-label={t('extras.importTitle')} title={t('extras.importTitle')}>
              <UserPlus />
            </Button>
          )}
          {showHaul && (
            <Button asChild variant="outline" className={cn(ghostCls, 'max-sm:w-10 max-sm:px-0')}>
              <Link href={`/events/${slug}/haul`} aria-label={t('extras.haulTitle')} title={t('extras.haulTitle')}>
                <ShoppingBag /><span className="max-sm:sr-only lg:max-xl:sr-only">{t('extras.haulShort')}</span>
              </Link>
            </Button>
          )}
          <SaveOfflineButton event={event} className={ghostCls} />
          {canShare && (
            <Button variant="outline" className={cn(ghostCls, compact ? 'max-sm:w-10 max-sm:px-0' : 'flex-1 sm:flex-none')} onClick={onShare} aria-label={t('sharing.share')}>
              <Share2 /><span className={cn(compact && 'max-sm:sr-only')}>{t('sharing.share')}</span>
            </Button>
          )}
          {canEdit && (
            <Button
              variant="outline" size="icon"
              className="size-10 border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              aria-label={t('event.editTitle')} title={t('event.editTitle')}
              onClick={onEdit}
            >
              <Pencil />
            </Button>
          )}
        </div>
      </div>
      {conv && canEdit && exhibitorsOpen && <ImportExhibitorsDialog open={exhibitorsOpen} onOpenChange={setExhibitorsOpen} event={event} />}
    </div>
  )
}

const EPS = 0.005

function StatTile({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0 rounded-2xl border border-border bg-card p-4', className)}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">{label}</div>
      <div className="mt-1.5">{children}</div>
    </div>
  )
}

interface StatsProps {
  event: Event
  stats: { total: number; purchased: number }
  planned: [string, number][]
  paid: [string, number][]
  savings: [string, number][]
  showMoney: boolean
}

/** Counts + per-currency planned/paid (paid is NET of realised discount savings) + converted totals. */
export function EventStats({ event, stats, planned, paid, savings, showMoney }: StatsProps) {
  const { t, locale } = useT()
  const conv = event.type === 'convention'
  const locCount = event.locations?.length ?? 0
  const boothCount = event.locations?.reduce((s, l) => s + (l.booths?.length ?? 0), 0) ?? 0
  const pct = stats.total ? Math.round((stats.purchased / stats.total) * 100) : 0

  // Converted grand total, shown when any amount isn't already in the display currency.
  const currency = useCurrencyStore.getState()
  const target = currency.displayCurrency.toUpperCase()
  const converted = (entries: [string, number][]) => {
    if (!entries.some(([c]) => c.toUpperCase() !== target)) return null
    return currency.convertTotals(Object.fromEntries(entries))
  }
  const plannedConv = converted(planned)
  const paidConv = converted(paid)

  const convLine = (v: ReturnType<typeof converted>) => v && Math.abs(v.value) > EPS ? (
    <div className="mono mt-1 text-xs text-faint" title={v.partial ? t('settings.convertedTotalPartial') : undefined}>
      ≈ {formatMoney(v.value, v.target, locale, 0)}{v.partial && ' *'}
    </div>
  ) : null

  return (
    <div className={cn('grid gap-3', showMoney ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3')}>
      <StatTile label={conv ? t('event.halls') : t('event.locations')} className={showMoney ? 'hidden lg:block' : undefined}>
        <div className="flex items-baseline gap-3">
          <span className={cn('font-display text-2xl font-bold', conv ? 'text-conv' : 'text-sky')}>{locCount}</span>
          <span className="text-sm text-muted-foreground"><b className="text-foreground">{boothCount}</b> {conv ? t('events.booths') : t('events.shops')}</span>
        </div>
      </StatTile>
      {!showMoney && (
        <StatTile label={conv ? t('event.booths') : t('event.shops')}>
          <span className="font-display text-2xl font-bold">{boothCount}</span>
        </StatTile>
      )}
      <StatTile label={t('event.purchased')} className={showMoney ? 'col-span-2 lg:col-span-1' : undefined}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="mono text-2xl font-semibold"><span className="text-bought">{stats.purchased}</span><span className="text-faint">/{stats.total}</span></span>
          <span className="mono text-xs text-muted-foreground">{pct}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn('h-full rounded-full transition-[width] duration-500', conv ? 'bg-gradient-to-r from-conv to-bought' : 'grad-progress')} style={{ width: `${pct}%` }} />
        </div>
      </StatTile>
      {showMoney && (
        <>
          <StatTile label={t('event.plannedBudget')}>
            <MoneyList entries={planned} locale={locale} className="mono flex flex-wrap text-lg font-semibold text-planned" />
            {convLine(plannedConv)}
          </StatTile>
          <StatTile label={t('event.paid')}>
            <MoneyList entries={paid} locale={locale} className="mono flex flex-wrap text-lg font-semibold text-bought" />
            {convLine(paidConv)}
            {savings.length > 0 && (
              <div className="mono mt-1 text-xs text-bought/80">
                −<MoneyList entries={savings} locale={locale} /> {t('discount.saved')}
              </div>
            )}
          </StatTile>
        </>
      )}
    </div>
  )
}
