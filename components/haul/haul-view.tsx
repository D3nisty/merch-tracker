'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, Crown, Download, FileSpreadsheet, ImageOff, Printer, ShoppingBag } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { RegionThumb } from '@/components/catalog/item-list'
import { exportCsv, exportXlsx, type ExportColumn } from '@/lib/export'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useAuth } from '@/stores/auth'
import { useCurrencyStore } from '@/stores/currency'
import { useEvents } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { addInto, bucketize, buildHaul, type HaulBooth, type HaulLine } from './haul-data'

// Natural aspect per image URL — the region crops need it.
const aspectCache = new Map<string, number>()
function useAspects(srcs: string[]) {
  const [, bump] = useState(0)
  const key = srcs.join('|')
  useEffect(() => {
    let alive = true
    for (const src of key ? key.split('|') : []) {
      if (aspectCache.has(src)) continue
      const img = new Image()
      img.onload = () => {
        if (img.naturalWidth) aspectCache.set(src, img.naturalWidth / img.naturalHeight)
        if (alive) bump(n => n + 1)
      }
      img.src = src
    }
    return () => { alive = false }
  }, [key])
  return (src: string) => aspectCache.get(src) ?? null
}

const entriesOf = (m: Record<string, number>) => Object.entries(m).filter(([, v]) => Math.abs(v) > 0.005).sort((a, b) => b[1] - a[1])

export function HaulView() {
  const { t, locale } = useT()
  const store = useEvents()
  const { user } = useAuth()
  const currentPersonId = usePersonsStore(s => s.currentPersonId)
  const persons = usePersonsStore(s => s.persons)
  const event = store.currentEvent!
  const slug = event.slug ?? event.id
  const conv = event.type === 'convention'
  const personId = currentPersonId ?? event.viewerPersonId ?? user?.personId ?? null
  const viewingOther = !!currentPersonId && currentPersonId !== (event.viewerPersonId ?? user?.personId)
  const personName = viewingOther ? persons.find(p => p.id === currentPersonId)?.name : null

  const haul = useMemo(() => buildHaul(event, personId), [event, personId])
  const lines = useMemo(() => haul.flatMap(b => b.lines.map(l => ({ ...l, b }))), [haul])
  const aspectOf = useAspects(useMemo(() => [...new Set(lines.filter(l => l.image?.rect).map(l => l.image!.src))], [lines]))

  // Money: gross per currency, minus realised booth discounts for this person.
  const savings = useMemo(() => {
    const s: Record<string, number> = {}
    for (const b of haul) addInto(s, store.getBoothSavingsByCurrency(b.booth.id, personId))
    return s
  }, [haul, personId, store])
  const gross = useMemo(() => haul.reduce((acc, b) => addInto(acc, b.gross), {} as Record<string, number>), [haul])
  const net = useMemo(() => addInto({ ...gross }, savings, -1), [gross, savings])

  const fx = useCurrencyStore.getState()
  const target = fx.displayCurrency.toUpperCase()
  const totalConv = Object.keys(net).length ? fx.convertTotals(net) : null
  const currencies = [...new Set(lines.filter(l => l.total != null).map(l => l.currency))]
  // Bars compare amounts: one shared currency needs no conversion, mixed ones go through the display currency.
  const chartCurrency = currencies.length === 1 ? currencies[0]! : target
  const toChart = (amount: number, currency: string) => (currency === chartCurrency ? amount : fx.convert(amount, currency)?.value ?? null)

  const byCategory = bucketize(lines, l => l.product.category || t('extras.uncategorized'), l => (l.total != null ? { amount: l.total, currency: l.currency } : null), toChart)
  const byBooth = bucketize(lines, l => l.b.booth.name, l => (l.total != null ? { amount: l.total, currency: l.currency } : null), toChart)
  const priciest = lines.filter(l => l.unit != null)
    .map(l => ({ l, v: toChart(l.unit!, l.currency) }))
    .filter((x): x is { l: typeof lines[number]; v: number } => x.v != null)
    .sort((a, b) => b.v - a.v)[0]?.l
  const itemCount = lines.reduce((s, l) => s + l.qty, 0)

  useEffect(() => {
    document.title = `${t('extras.haulTitle')} — ${event.name}`
  }, [event.name, t])

  // ── export ──
  const columns: ExportColumn[] = [
    { key: 'booth', label: t('purchases.colBooth') },
    { key: 'boothNr', label: t('extras.colBoothNr') },
    { key: 'item', label: t('purchases.colItem') },
    { key: 'size', label: t('purchases.colSize') },
    { key: 'category', label: t('purchases.colCategory') },
    { key: 'qty', label: t('purchases.colQty'), numeric: true },
    { key: 'unit', label: t('purchases.colUnit'), numeric: true },
    { key: 'currency', label: t('purchases.colCurrency') },
    { key: 'lineTotal', label: t('purchases.colLineTotal'), numeric: true },
  ]
  const exportRows = () => lines.map(l => ({
    booth: l.b.booth.name, boothNr: l.b.booth.boothNr ?? '', item: l.product.name, size: l.product.size ?? '', category: l.product.category ?? '',
    qty: l.qty, unit: l.unit ?? '', currency: l.currency, lineTotal: l.total ?? '',
  }))
  const fileBase = `${event.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'haul'} - ${t('extras.haulShort')}`

  const back = (
    <Link href={`/events/${slug}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
      <ChevronLeft className="size-4" />{event.name}
    </Link>
  )

  if (!personId) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 lg:px-8">
        {back}
        <EmptyState icon={<ShoppingBag className="size-7 text-sky" />} title={t('extras.haulTitle')} body={t('extras.haulNoPerson')} />
      </div>
    )
  }

  return (
    <div id="haul-print" className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
      <PrintStyles />
      {back}
      <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold leading-tight sm:text-3xl">
            {personName ? t('extras.haulOf', { name: personName }) : t('extras.haulTitle')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="hidden print:inline">{event.name} · </span>
            {t('extras.haulSubtitle', { items: itemCount, booths: haul.length })}
          </p>
        </div>
        {lines.length > 0 && (
          <div className="flex gap-2 print:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10"><Download />{t('extras.export')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => exportCsv(fileBase, columns, exportRows())}><FileSpreadsheet /> CSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportXlsx(fileBase, [{ name: t('extras.haulShort'), columns, rows: exportRows() }])}><FileSpreadsheet /> Excel (.xlsx)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" className="h-10" onClick={() => window.print()}><Printer />{t('extras.print')}</Button>
          </div>
        )}
      </header>

      {lines.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className={cn('size-7', conv ? 'text-conv' : 'text-sky')} />}
          title={t('extras.haulEmpty')}
          body={t('extras.haulEmptyDesc')}
          action={<Button asChild className={cn('font-semibold', conv ? 'grad-conv' : 'grad-primary')}><Link href={`/events/${slug}`}>{t('extras.backToEvent')}</Link></Button>}
        />
      ) : (
        <>
          {/* Summary */}
          <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Tile label={t('extras.totalSpent')}>
              <div className="mono text-3xl font-semibold text-bought">
                {totalConv ? formatMoney(totalConv.value, totalConv.target, locale) : '—'}
                {totalConv?.partial && <span className="text-base text-faint" title={t('settings.convertedTotalPartial')}> *</span>}
              </div>
              {(currencies.length > 1 || (currencies[0] && currencies[0] !== target)) && (
                <div className="mono mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  {entriesOf(net).map(([c, v]) => <span key={c}>{formatMoney(v, c, locale)}</span>)}
                </div>
              )}
              {entriesOf(savings).length > 0 && (
                <div className="mono mt-1 text-xs text-bought/80">
                  −{entriesOf(savings).map(([c, v]) => formatMoney(v, c, locale)).join(' · ')} {t('discount.saved')}
                </div>
              )}
            </Tile>
            <Tile label={t('extras.items')}>
              <div className="flex items-baseline gap-3">
                <span className={cn('font-display text-3xl font-bold', conv ? 'text-conv' : 'text-sky')}>{itemCount}</span>
                <span className="text-sm text-muted-foreground">{t('extras.fromBooths', { n: haul.length })}</span>
              </div>
              {lines.some(l => l.unit == null) && <div className="mt-1 text-xs text-faint">{t('extras.unpriced', { n: lines.filter(l => l.unit == null).length })}</div>}
            </Tile>
            {priciest && (
              <Tile label={<span className="inline-flex items-center gap-1"><Crown className="size-3 text-planned" />{t('extras.priciest')}</span>} className="sm:col-span-2 lg:col-span-1">
                <div className="flex items-center gap-3">
                  <Thumb line={priciest} aspect={priciest.image?.rect ? aspectOf(priciest.image.src) : null} className="size-14 shrink-0 rounded-lg" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{priciest.product.name}{priciest.product.size && <span className="text-muted-foreground"> · {priciest.product.size}</span>}</div>
                    <div className="truncate text-xs text-muted-foreground">{priciest.b.booth.name}</div>
                    <div className="mono mt-0.5 text-sm font-semibold">{formatMoney(priciest.unit!, priciest.currency, locale)}</div>
                  </div>
                </div>
              </Tile>
            )}
          </section>

          <section className="mt-3 grid gap-3 lg:grid-cols-2">
            <Bars title={t('extras.byCategory')} rows={byCategory.rows} partial={byCategory.partial} currency={chartCurrency} color="bg-planned" />
            <Bars title={conv ? t('extras.byBooth') : t('extras.byShop')} rows={byBooth.rows} partial={byBooth.partial} currency={chartCurrency} color={conv ? 'bg-conv' : 'bg-sky'} />
          </section>

          {/* Grid per booth */}
          <div className="mt-6 flex flex-col gap-6">
            {haul.map(b => (
              <BoothBlock key={b.booth.id} group={b} slug={slug} conv={conv} aspectOf={aspectOf} savings={store.getBoothSavingsByCurrency(b.booth.id, personId)} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function BoothBlock({ group, slug, conv, aspectOf, savings }: { group: HaulBooth; slug: string; conv: boolean; aspectOf: (src: string) => number | null; savings: Record<string, number> }) {
  const { t, locale } = useT()
  const { booth, location, lines } = group
  const net = entriesOf(addInto({ ...group.gross }, savings, -1))
  return (
    <section className="break-inside-avoid-page">
      <header className="mb-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border-soft pb-2">
        {booth.iconPath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={booth.iconPath} alt="" className="size-7 rounded-md object-cover" />
        )}
        <Link href={`/events/${slug}/booth/${booth.slug ?? booth.id}`} className="min-w-0 truncate font-display text-base font-bold hover:underline">{booth.name}</Link>
        {booth.boothNr && <span className={cn('mono rounded px-1.5 py-0.5 text-[11px]', conv ? 'bg-conv/15 text-conv' : 'bg-sky/15 text-sky')}>{booth.boothNr}</span>}
        <span className="text-xs text-muted-foreground">{location.name}</span>
        <span className="mono ml-auto text-sm font-semibold">
          {net.length ? net.map(([c, v]) => formatMoney(v, c, locale)).join(' · ') : '—'}
        </span>
      </header>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 print:grid-cols-5">
        {lines.map(l => (
          <li key={l.key} className="flex min-w-0 break-inside-avoid flex-col overflow-hidden rounded-xl border border-border bg-card">
            <div className="relative">
              <Thumb line={l} aspect={l.image?.rect ? aspectOf(l.image.src) : null} className="aspect-square w-full" />
              {l.qty > 1 && <span className="mono absolute right-1.5 top-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">×{l.qty}</span>}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 p-2.5">
              <div className="line-clamp-2 text-[13px] font-semibold leading-snug">{l.product.name}</div>
              {(l.product.size || l.product.category) && (
                <div className="truncate text-[11px] text-muted-foreground">{[l.product.size, l.product.category].filter(Boolean).join(' · ')}</div>
              )}
              <div className="mt-auto flex items-baseline justify-between gap-1 pt-1">
                <span className="mono text-[11px] text-faint">{l.unit != null && l.qty > 1 ? `${l.qty} × ${formatMoney(l.unit, l.currency, locale)}` : ''}</span>
                <span className="mono text-sm font-semibold">{l.total != null ? formatMoney(l.total, l.currency, locale) : '—'}</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Region crop, whole photo, or a placeholder — centred in a dark box. */
function Thumb({ line, aspect, className }: { line: HaulLine; aspect: number | null; className?: string }) {
  const img = line.image
  return (
    <div className={cn('flex items-center justify-center overflow-hidden bg-[#05080c]', className)}>
      {!img ? (
        <ImageOff className="size-6 text-white/25" aria-hidden />
      ) : img.rect ? (
        aspect ? (
          <RegionThumb
            src={img.src}
            rect={img.rect}
            aspect={aspect}
            className={cn('rounded-none border-0', cropAspect(img.rect, aspect) >= 1 ? 'h-auto w-full' : 'h-full w-auto')}
          />
        ) : <span className="size-full animate-pulse bg-white/5" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img.src} alt="" loading="lazy" className="size-full object-cover" />
      )}
    </div>
  )
}

// Same clamp RegionThumb applies, so the box orientation matches its crop.
function cropAspect(r: { w: number; h: number }, aspect: number) {
  return Math.min(1.6, Math.max(0.55, (Math.max(r.w, 0.5) * aspect) / Math.max(r.h, 0.5)))
}

function Tile({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0 break-inside-avoid rounded-2xl border border-border bg-card p-4', className)}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">{label}</div>
      <div className="mt-1.5">{children}</div>
    </div>
  )
}

function Bars({ title, rows, partial, currency, color }: { title: string; rows: { label: string; value: number }[]; partial: boolean; currency: string; color: string }) {
  const { t, locale } = useT()
  const [all, setAll] = useState(false)
  const max = Math.max(0, ...rows.map(r => r.value))
  const limit = 8
  const shown = all ? rows : rows.slice(0, limit)
  return (
    <div className="min-w-0 break-inside-avoid rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-faint">{title}</h2>
        {partial && <span className="text-[11px] text-faint">{t('extras.ratesLoading')}</span>}
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">—</p> : (
        <ul className="flex flex-col gap-2">
          {shown.map(r => (
            <li key={r.label} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] items-center gap-2.5 text-xs sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]">
              <span className="truncate text-muted-foreground" title={r.label}>{r.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted">
                <span className={cn('block h-full rounded-full print-exact', color)} style={{ width: `${max ? Math.max(2, (r.value / max) * 100) : 0}%` }} />
              </span>
              <span className="mono text-right font-semibold">{formatMoney(r.value, currency, locale, 0)}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > limit && (
        <button type="button" onClick={() => setAll(a => !a)} className="mt-2 text-xs font-semibold text-sky hover:underline print:hidden">
          {all ? t('extras.showLess') : t('extras.showAll', { n: rows.length })}
        </button>
      )}
    </div>
  )
}

function EmptyState({ icon, title, body, action }: { icon: React.ReactNode; title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent">{icon}</div>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

/**
 * "Save as PDF": print only the haul, on white, with the light palette and the
 * bar colours kept. Mounted with the page, so it never leaks to other routes.
 */
function PrintStyles() {
  return (
    <style>{`
@media print {
  @page { margin: 12mm; }
  html, html.dark {
    --background: #ffffff; --foreground: #16202e; --card: #ffffff; --card-foreground: #16202e;
    --surface-2: #f2f5f9; --muted: #eef2f7; --muted-foreground: #526277; --faint: #7c8ba0;
    --border: #d4dce7; --border-soft: #e4e9f0; --accent: #e8f6fe;
    color-scheme: light;
  }
  html, body { background: #ffffff !important; font-size: 11pt !important; }
  body * { visibility: hidden; }
  aside, nav, [data-sonner-toaster] { display: none !important; }
  #haul-print, #haul-print * { visibility: visible; }
  #haul-print { position: absolute; left: 0; top: 0; width: 100%; max-width: none; padding: 0; }
  #haul-print .print-exact, #haul-print img { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #haul-print .break-inside-avoid { break-inside: avoid; }
}
`}</style>
  )
}
