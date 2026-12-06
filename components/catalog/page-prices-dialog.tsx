'use client'

import { useMemo, useState } from 'react'
import { Loader2, Plus, Trash2, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type Booth, type CatalogImage } from '@/stores/events'
import { pagePrices, parsePriceText, type PagePrice } from './page-prices'
import { CURRENCIES, DEFAULT_SIZES, imageTitle, mergeValues, symbolFor } from './shared'

interface Row { size: string; price: string; currency: string }

const toRows = (list: PagePrice[]): Row[] => list.map(p => ({ size: p.size, price: String(p.price), currency: p.currency }))

/**
 * Editor for a catalog page's section prices ("A3/A4/A6 Prints | 20/15/6€").
 * Rows of size + price + currency; a paste box turns a printed price line into rows.
 */
export function PagePricesDialog({ image, booth, open, onOpenChange }: {
  image: CatalogImage
  booth: Booth
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const { t } = useT()
  const updateImage = useEventsStore(s => s.updateImage)
  const products = useMemo(() => booth.products ?? [], [booth.products])
  const boothCurrency = useMemo(() => {
    const n = new Map<string, number>()
    for (const p of products) if (p.currency && p.price != null) n.set(p.currency, (n.get(p.currency) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'EUR'
  }, [products])

  const [rows, setRows] = useState<Row[]>(() => {
    const cur = pagePrices(image)
    return cur.length ? toRows(cur) : [{ size: '', price: '', currency: boothCurrency }]
  })
  const [paste, setPaste] = useState('')
  const [busy, setBusy] = useState(false)

  // Sizes the booth already uses come first in the suggestions.
  const suggestions = useMemo(
    () => mergeValues([], [...products.map(p => p.size), ...DEFAULT_SIZES]),
    [products],
  )
  const unused = suggestions.filter(s => !rows.some(r => r.size.trim().toLowerCase() === s.toLowerCase())).slice(0, 12)
  const lastCurrency = rows[rows.length - 1]?.currency ?? boothCurrency

  const set = (i: number, patch: Partial<Row>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const addRow = (size = '') => setRows(rs => {
    // Fill an empty trailing row before adding another.
    const emptyIdx = rs.findIndex(r => !r.size.trim() && !r.price.trim())
    if (emptyIdx !== -1) return rs.map((r, j) => (j === emptyIdx ? { ...r, size } : r))
    return [...rs, { size, price: '', currency: lastCurrency }]
  })

  const applyPaste = () => {
    const parsed = parsePriceText(paste, lastCurrency)
    if (!parsed.length) { toast.error(t('extras.pasteNothing')); return }
    setRows(rs => {
      const keep = rs.filter(r => r.size.trim() && !parsed.some(p => p.size.toLowerCase() === r.size.trim().toLowerCase()))
      return [...keep, ...toRows(parsed)]
    })
    setPaste('')
  }

  const num = (s: string) => Number(s.replace(',', '.'))
  const filled = rows.filter(r => r.size.trim() || r.price.trim())
  const invalid = filled.some(r => !r.size.trim() || r.price.trim() === '' || !Number.isFinite(num(r.price)) || num(r.price) < 0)

  const save = async (list: PagePrice[] | null) => {
    setBusy(true)
    try {
      await updateImage(image.id, { priceList: list })
      toast.success(list ? t('extras.pagePricesSaved') : t('extras.pagePricesCleared'))
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('extras.pagePrices')}</DialogTitle>
          <DialogDescription>{t('extras.pagePricesDesc', { page: imageTitle(image) })}</DialogDescription>
        </DialogHeader>

        <form
          id="page-prices-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (invalid || busy) return
            save(filled.length ? filled.map(r => ({ size: r.size.trim(), price: num(r.price), currency: r.currency })) : null)
          }}
        >
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_2rem] gap-1.5 px-0.5 text-[11px] font-semibold text-muted-foreground">
              <span>{t('picker.size')}</span><span>{t('picker.price')}</span><span>{t('picker.currency')}</span><span />
            </div>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_2rem] items-center gap-1.5">
                <input
                  value={r.size}
                  onChange={e => set(i, { size: e.target.value })}
                  list="page-price-sizes"
                  placeholder="A4"
                  aria-label={t('picker.size')}
                  className="h-9 min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm outline-none focus:border-sky"
                />
                <label className="flex h-9 items-center gap-1 rounded-md border border-input px-2 focus-within:border-sky">
                  <span className="text-xs text-faint">{symbolFor(r.currency)}</span>
                  <input
                    value={r.price}
                    onChange={e => set(i, { price: e.target.value })}
                    inputMode="decimal"
                    placeholder="0"
                    aria-label={t('picker.price')}
                    className="mono h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
                  />
                </label>
                <select
                  value={r.currency}
                  onChange={e => set(i, { currency: e.target.value })}
                  aria-label={t('picker.currency')}
                  className="h-9 rounded-md border border-input bg-transparent px-1.5 text-sm outline-none focus:border-sky"
                >
                  {CURRENCIES.map(c => <option key={c} value={c} className="bg-popover">{c}</option>)}
                </select>
                <Button type="button" variant="ghost" size="icon" className="size-8 text-faint" aria-label={t('common.delete')} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>
                  <X className="size-4" />
                </Button>
              </div>
            ))}
            <datalist id="page-price-sizes">{suggestions.map(s => <option key={s} value={s} />)}</datalist>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => addRow()}><Plus /> {t('extras.addRow')}</Button>
              {unused.map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => addRow(s)}
                  className="h-7 rounded-md border border-dashed border-border px-2 text-[11px] font-semibold text-muted-foreground hover:border-sky hover:text-foreground"
                >
                  + {s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 rounded-xl border border-border-soft bg-surface-2/50 p-3">
            <span className="text-xs font-semibold text-muted-foreground">{t('extras.pasteLabel')}</span>
            <div className="flex gap-1.5">
              <textarea
                value={paste}
                onChange={e => setPaste(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); applyPaste() } }}
                rows={2}
                placeholder="A3/A4/A6 Prints | 20/15/6€"
                className="mono min-h-[2.5rem] min-w-0 flex-1 resize-y rounded-md border border-input bg-transparent px-2.5 py-2 text-xs outline-none focus:border-sky"
              />
              <Button type="button" variant="outline" className="h-auto self-stretch" onClick={applyPaste} disabled={!paste.trim()}>
                <Wand2 /> <span className="hidden sm:inline">{t('extras.pasteApply')}</span>
              </Button>
            </div>
            <span className="text-[11px] text-faint">{t('extras.pasteHint')}</span>
          </div>
        </form>

        <DialogFooter className={cn('gap-2', pagePrices(image).length ? 'sm:justify-between' : '')}>
          {pagePrices(image).length > 0 && (
            <Button type="button" variant="ghost" className="text-must hover:text-must" disabled={busy} onClick={() => save(null)}>
              <Trash2 /> {t('extras.clearPrices')}
            </Button>
          )}
          <div className="flex gap-2 max-sm:flex-col-reverse">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>{t('common.cancel')}</Button>
            <Button type="submit" form="page-prices-form" disabled={busy || invalid} className="grad-primary text-on-accent">
              {busy && <Loader2 className="size-4 animate-spin" />}{t('common.save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
