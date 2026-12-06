'use client'

import Link from 'next/link'
import { ShoppingBag, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT, type Locale } from '@/lib/i18n'
import { formatMoney } from '@/lib/format'
import { useEvents, type Booth } from '@/stores/events'
import { BoothStatusBadge } from '@/components/intel/booth-status'
import { DayChip } from '@/components/intel/day-picker'
import { boothTags, isUnavailable } from '@/components/intel/intel'

const EPS = 0.005

export function nonZero(map: Record<string, number>): [string, number][] {
  return Object.entries(map).filter(([, v]) => Math.abs(v) > EPS)
}

/** Net = gross − savings, per currency (subtraction lives in the consumer by design). */
export function netOf(gross: Record<string, number>, savings: Record<string, number>): Record<string, number> {
  const net: Record<string, number> = { ...gross }
  for (const [cur, save] of Object.entries(savings)) net[cur] = (net[cur] ?? 0) - save
  return net
}

/** Compact multi-currency money line: "¥12,000 · €40". */
export function MoneyList({ entries, locale, className }: { entries: [string, number][]; locale: Locale; className?: string }) {
  if (!entries.length) return <span className={cn('text-faint', className)}>—</span>
  return (
    <span className={className}>
      {entries.map(([cur, amt], i) => (
        <span key={cur} className="whitespace-nowrap">
          {i > 0 && <span className="px-1 text-faint">·</span>}
          {formatMoney(amt, cur, locale, 0)}
        </span>
      ))}
    </span>
  )
}

/** Article-aware purchased/total counts for one booth, filtered to a person (legacy BoothCard rules). */
export function boothProgress(booth: Booth, personId: string | null) {
  const images = booth.images ?? []
  const products = booth.products ?? []
  const articleIds = new Set(images.filter((i) => i.imageType === 'article').map((i) => i.id))
  const bought = (pId: string) => {
    const marks = products.find((p) => p.id === pId)?.marks ?? []
    return personId ? marks.some((m) => m.personId === personId && m.isPurchased) : marks.some((m) => m.isPurchased)
  }
  let purchased = 0
  for (const id of articleIds) if (products.some((p) => p.catalogImageId === id && bought(p.id))) purchased++
  let total = articleIds.size
  for (const p of products) {
    if (articleIds.has(p.catalogImageId ?? '')) continue
    total++
    if (bought(p.id)) purchased++
  }
  return { total, purchased, pct: total ? Math.round((purchased / total) * 100) : 0 }
}

interface Props {
  booth: Booth
  eventSlug: string
  conv: boolean
  personId: string | null
  showMoney: boolean
  /** Rendered in the top-right corner (drag handle); clicks there don't navigate. */
  handle?: React.ReactNode
  className?: string
}

export function BoothTile({ booth, eventSlug, conv, personId, showMoney, handle, className }: Props) {
  const { t, locale } = useT()
  const store = useEvents()

  const planned = nonZero(store.getBoothPlannedByCurrency(booth.id, personId))
  const paid = nonZero(netOf(store.getBoothPaidByCurrency(booth.id, personId), store.getBoothSavingsByCurrency(booth.id, personId)))
  const everything = nonZero(store.getBoothBuyEverythingByCurrency(booth.id))
  const { total, purchased, pct } = boothProgress(booth, personId)
  const done = total > 0 && purchased >= total
  const loc = [booth.hallNr, booth.boothNr].filter(Boolean).join('-')
  const cats = booth.shopCategory ? booth.shopCategory.split(',').filter(Boolean) : []
  const FallbackIcon = conv ? Store : ShoppingBag
  const tags = boothTags(booth)
  const status = booth.status ?? null

  return (
    <div className={cn('group/tile relative h-full', className)}>
      <Link
        href={`/events/${eventSlug}/booth/${booth.slug ?? booth.id}`}
        className={cn(
          'flex h-full flex-col rounded-2xl border bg-card p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          conv ? 'border-border hover:border-conv/50' : 'border-border hover:border-sky/50',
          done && 'border-bought/30',
        )}
      >
        <div className="flex items-start gap-3 pr-7">
          <span className={cn('flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl', conv ? 'cover-conv' : 'cover-travel')}>
            {booth.iconPath
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={booth.iconPath} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
              : <FallbackIcon className={cn('size-5', conv ? 'text-conv' : 'text-sky')} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className={cn('truncate text-sm font-bold leading-snug', isUnavailable(status) && 'text-muted-foreground')}>{booth.name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {loc && (
                <span className={cn('mono rounded-md px-1.5 py-0.5 text-[11px] font-semibold', conv ? 'bg-conv/12 text-conv' : 'bg-sky/12 text-sky')}>{loc}</span>
              )}
              {booth.visitDay && <DayChip day={booth.visitDay} />}
              {tags.slice(0, 2).map((tag) => (
                <span key={'t:' + tag} className="max-w-[9rem] truncate rounded-full border border-conv/30 px-1.5 py-px text-[10px] font-medium text-conv">#{tag}</span>
              ))}
              {tags.length > 2 && <span className="mono text-[10px] text-faint">+{tags.length - 2}</span>}
              {cats.slice(0, tags.length ? 1 : 2).map((c) => (
                <span key={c} className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{c}</span>
              ))}
            </div>
            {status && <BoothStatusBadge status={status} size="xs" className="mt-1.5" />}
          </div>
        </div>

        {showMoney && (planned.length > 0 || paid.length > 0) && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-faint">{t('booth.planned')}</div>
              <MoneyList entries={planned} locale={locale} className="mono block truncate font-semibold text-planned" />
            </div>
            <div className="min-w-0 text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-faint">{t('booth.spent')}</div>
              <MoneyList entries={paid} locale={locale} className="mono block truncate font-semibold text-bought" />
            </div>
          </div>
        )}

        <div className="mt-auto pt-3">
          {total > 0 ? (
            <>
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="mono"><b className={done ? 'text-bought' : 'text-foreground'}>{purchased}</b>/{total}</span>
                {everything.length > 0
                  ? <span className="truncate pl-2 text-faint">{t('booth.buyEverything')} <MoneyList entries={everything} locale={locale} className="mono" /></span>
                  : <span className="mono">{pct}%</span>}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn('h-full rounded-full transition-[width] duration-500', done ? 'bg-bought' : conv ? 'bg-gradient-to-r from-conv to-bought' : 'grad-progress')}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </>
          ) : (
            <div className="text-[11px] text-faint">{t('booth.noProductsYet')}</div>
          )}
        </div>
      </Link>
      {handle && <div className="absolute right-2 top-2 z-10">{handle}</div>}
    </div>
  )
}
