'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, Download, FileSpreadsheet, FileText, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { exportCsv, exportXlsx, type ExportColumn, type ExportSheet } from '@/lib/export'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PriceConverted } from '@/components/common/price-converted'
import { Section } from './parts'

interface PurchaseItem {
  boothId: string
  boothSlug: string | null
  boothName: string
  productId: string
  productName: string
  size: string | null
  category: string | null
  price: number | null
  currency: string
  /** Per-person mark quantity (what the viewer bought). */
  quantity: number
  defaultQty: number
  isPlanned: boolean
}
interface PurchaseGroup {
  eventId: string
  eventSlug: string | null
  eventName: string
  totals: Record<string, number>
  items: PurchaseItem[]
}

type ClearTarget = { scope: 'all' } | { scope: 'event'; eventId: string; eventName: string }

function recomputeTotals(items: PurchaseItem[]) {
  const totals: Record<string, number> = {}
  for (const it of items) {
    if (!it.price) continue
    const cur = it.currency || 'EUR'
    totals[cur] = (totals[cur] ?? 0) + it.price * it.quantity
  }
  return totals
}

function safeFile(name: string) {
  return name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'purchases'
}

/** "My purchases": everything the viewer marked as bought, grouped by event. */
export function PurchasesSection() {
  const { t, locale } = useT()
  const [groups, setGroups] = useState<PurchaseGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [clearTarget, setClearTarget] = useState<ClearTarget | null>(null)

  const load = useCallback(async () => {
    try {
      setGroups(await api<PurchaseGroup[]>('/api/me/purchases'))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  /** Apply a local edit to one product row and keep totals consistent. */
  function patchItem(productId: string, next: PurchaseItem | null) {
    setGroups((gs) => gs
      .map((g) => {
        if (!g.items.some((it) => it.productId === productId)) return g
        const items = next
          ? g.items.map((it) => (it.productId === productId ? next : it))
          : g.items.filter((it) => it.productId !== productId)
        return { ...g, items, totals: recomputeTotals(items) }
      })
      .filter((g) => g.items.length > 0))
  }

  async function unmark(item: PurchaseItem) {
    try {
      await api(`/api/products/${item.productId}/marks`, { body: { isPurchased: false } })
      patchItem(item.productId, null)
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function setQty(item: PurchaseItem, qty: number) {
    if (qty < 1) return unmark(item)
    try {
      await api(`/api/products/${item.productId}/marks`, { body: { quantity: qty } })
      patchItem(item.productId, { ...item, quantity: qty })
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function executeClear() {
    if (!clearTarget) return
    try {
      await api('/api/me/purchases', { method: 'DELETE', body: clearTarget.scope === 'event' ? { eventId: clearTarget.eventId } : {} })
      await load()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  // ── Export ──
  function columns(includeEvent: boolean): ExportColumn[] {
    const cols: ExportColumn[] = []
    if (includeEvent) cols.push({ key: 'event', label: t('purchases.colEvent') })
    cols.push(
      { key: 'booth', label: t('purchases.colBooth') },
      { key: 'item', label: t('purchases.colItem') },
      { key: 'size', label: t('purchases.colSize') },
      { key: 'category', label: t('purchases.colCategory') },
      { key: 'qty', label: t('purchases.colQty'), numeric: true },
      { key: 'unit', label: t('purchases.colUnit'), numeric: true },
      { key: 'currency', label: t('purchases.colCurrency') },
      { key: 'lineTotal', label: t('purchases.colLineTotal'), numeric: true },
      { key: 'planned', label: t('purchases.colPlanned') },
    )
    return cols
  }
  function rows(g: PurchaseGroup, includeEvent: boolean) {
    return g.items.map((it) => {
      const row: Record<string, unknown> = {
        booth: it.boothName,
        item: it.productName,
        size: it.size ?? '',
        category: it.category ?? '',
        qty: it.quantity,
        unit: it.price ?? '',
        currency: it.currency,
        lineTotal: it.price != null ? +(it.price * it.quantity).toFixed(2) : '',
        planned: it.isPlanned ? '✓' : '',
      }
      if (includeEvent) row.event = g.eventName
      return row
    })
  }
  function exportEvent(g: PurchaseGroup, fmt: 'csv' | 'xlsx') {
    const file = `purchases-${safeFile(g.eventName)}`
    if (fmt === 'csv') exportCsv(file, columns(false), rows(g, false))
    else exportXlsx(file, [{ name: g.eventName, columns: columns(false), rows: rows(g, false) }])
  }
  function exportAll(fmt: 'csv' | 'xlsx') {
    if (!groups.length) return
    if (fmt === 'csv') exportCsv('purchases-all', columns(true), groups.flatMap((g) => rows(g, true)))
    else exportXlsx('purchases-all', groups.map<ExportSheet>((g) => ({ name: g.eventName, columns: columns(false), rows: rows(g, false) })))
  }

  const totalItems = groups.reduce((n, g) => n + g.items.length, 0)

  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <ShoppingBag className="size-4 text-bought" />{t('purchases.title')}
          {totalItems > 0 && <span className="mono text-xs font-medium text-faint">{totalItems}</span>}
        </span>
      }
      description={t('purchases.desc')}
      bodyClassName="p-3 sm:p-4"
      actions={groups.length > 0 && (
        <>
          <ExportMenu label={t('purchases.exportAll')} onPick={exportAll} />
          <Button variant="ghost" size="icon" className="size-10 text-must hover:bg-must/10 hover:text-must" aria-label={t('purchases.clearAll')} title={t('purchases.clearAll')} onClick={() => setClearTarget({ scope: 'all' })}>
            <Trash2 className="size-4" />
          </Button>
        </>
      )}
    >
      {loading ? (
        <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
      ) : groups.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t('purchases.empty')}</p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => {
            const open = !collapsed[g.eventId]
            const totals = Object.entries(g.totals)
            return (
              <div key={g.eventId} className="overflow-hidden rounded-xl border border-border-soft bg-surface-2">
                <div className="flex items-center gap-1 py-1 pl-1 pr-1.5">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setCollapsed((c) => ({ ...c, [g.eventId]: open }))}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left hover:bg-muted/50"
                  >
                    <ChevronDown className={cn('size-4 shrink-0 text-faint transition-transform', !open && '-rotate-90')} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{g.eventName}</span>
                      <span className="block text-xs text-faint">
                        {g.items.length} {t('purchases.items')}
                        {totals.length > 0 && (
                          <span className="mono text-planned"> · {totals.map(([cur, amt]) => formatMoney(amt, cur, locale)).join(' · ')}</span>
                        )}
                      </span>
                    </span>
                  </button>
                  <ExportMenu iconOnly label={t('purchases.export')} onPick={(fmt) => exportEvent(g, fmt)} />
                  <Button
                    variant="ghost" size="icon"
                    className="size-10 text-muted-foreground hover:bg-must/10 hover:text-must"
                    aria-label={t('purchases.clearEvent')} title={t('purchases.clearEvent')}
                    onClick={() => setClearTarget({ scope: 'event', eventId: g.eventId, eventName: g.eventName })}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                {open && (
                  <ul className="divide-y divide-border-soft border-t border-border-soft bg-card/50">
                    {g.items.map((it) => (
                      <li key={it.productId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:flex-nowrap">
                        <Link href={`/events/${g.eventSlug ?? g.eventId}/booth/${it.boothSlug ?? it.boothId}`} className="group min-w-0 flex-1 basis-full sm:basis-auto">
                          <span className="flex items-center gap-1.5 text-sm">
                            <span className="truncate group-hover:text-sky">{it.productName}</span>
                            {it.isPlanned && <span className="shrink-0 rounded bg-planned/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-planned">{t('catalog.planned')}</span>}
                          </span>
                          <span className="block truncate text-xs text-faint">
                            {[it.boothName, it.size, it.category].filter(Boolean).join(' · ')}
                          </span>
                        </Link>
                        <div className="flex items-center rounded-lg border border-border-soft bg-card">
                          <button type="button" aria-label={t('product.qtyDecrement')} onClick={() => setQty(it, it.quantity - 1)} className="flex size-9 items-center justify-center text-muted-foreground hover:text-foreground">
                            <Minus className="size-3.5" />
                          </button>
                          <span className="mono min-w-6 text-center text-sm tabular-nums">{it.quantity}</span>
                          <button type="button" aria-label={t('product.qtyIncrement')} onClick={() => setQty(it, it.quantity + 1)} className="flex size-9 items-center justify-center text-muted-foreground hover:text-foreground">
                            <Plus className="size-3.5" />
                          </button>
                        </div>
                        <span className="ml-auto min-w-24 text-right sm:ml-0">
                          {it.price != null && it.price > 0 && (
                            <>
                              <span className="mono block text-sm tabular-nums text-planned">{formatMoney(it.price * it.quantity, it.currency || 'EUR', locale)}</span>
                              <PriceConverted amount={it.price * it.quantity} currency={it.currency || 'EUR'} variant="caption" className="mt-0" />
                            </>
                          )}
                        </span>
                        <Button variant="ghost" size="icon" className="size-10 text-muted-foreground" aria-label={t('purchases.unmark')} title={t('purchases.unmark')} onClick={() => unmark(it)}>
                          <X className="size-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!clearTarget}
        onOpenChange={(o) => { if (!o) setClearTarget(null) }}
        title={t('purchases.confirmTitle')}
        description={clearTarget?.scope === 'event' ? t('purchases.confirmEventDesc', { name: clearTarget.eventName }) : t('purchases.confirmAllDesc')}
        confirmLabel={t('purchases.clear')}
        onConfirm={executeClear}
      />
    </Section>
  )
}

function ExportMenu({ label, onPick, iconOnly = false }: { label: string; onPick: (fmt: 'csv' | 'xlsx') => void; iconOnly?: boolean }) {
  const { t } = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {iconOnly ? (
          <Button variant="ghost" size="icon" className="size-10 text-muted-foreground hover:text-sky" aria-label={label} title={label}>
            <Download className="size-4" />
          </Button>
        ) : (
          <Button variant="outline" className="h-10 gap-1.5 border-sky/40 text-sky hover:bg-sky/10 hover:text-sky">
            <Download className="size-4" />{label}<ChevronDown className="size-3.5" />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onPick('csv')}><FileText />{t('purchases.exportCsv')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onPick('xlsx')}><FileSpreadsheet />{t('purchases.exportExcel')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
