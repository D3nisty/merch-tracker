'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Plus, Tags, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type BoothPreset, type Product } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { CURRENCIES, DEFAULT_CATEGORIES, DEFAULT_SIZES, mergeValues, symbolFor, type ItemGroup, type Rect } from './shared'
import { priceForSize, type PagePrice } from './page-prices'

// Session-wide extras typed via "+" so they show on every page right away
// (they become permanent once a product is saved with them).
const sessionSizes: string[] = []
const sessionCats: string[] = []

const NO_PRICES: PagePrice[] = []

const presetCache = new Map<string, Promise<BoothPreset[]>>()
export function useBoothPresetList(boothId: string) {
  const [presets, setPresets] = useState<BoothPreset[]>([])
  useEffect(() => {
    let alive = true
    let p = presetCache.get(boothId)
    if (!p) {
      p = api<BoothPreset[]>(`/api/booths/${boothId}/presets`).catch(() => [])
      presetCache.set(boothId, p)
      // Short cache — presets are edited on the booth page.
      setTimeout(() => presetCache.delete(boothId), 15_000)
    }
    p.then(v => { if (alive) setPresets(v) })
    return () => { alive = false }
  }, [boothId])
  return presets
}

interface SizeRow { size: string; price: string; id?: string }

export interface ItemFormProps {
  boothId: string
  catalogImageId: string | null
  /** Region for a new item (from Draw); ignored when editing. */
  rect?: Rect | null
  /** Edit an existing item group (all size variants). */
  group?: ItemGroup | null
  /** Every product of the booth — feeds "sizes/categories you used before". */
  boothProducts: Product[]
  onDone: (createdOrUpdated?: Product[]) => void
  onCancel: () => void
  autoFocus?: boolean
  className?: string
  /** Prefill for a new item (OCR, or the previous item when drawing a series). */
  initial?: { name?: string; price?: number | null; currency?: string; category?: string | null; sizes?: Array<{ size: string; price: string }> }
  /** Name used when the field is left empty (e.g. "Print 4"). */
  autoName?: (category: string) => string
  /** Section prices printed on this page — fill a size's price when it is toggled on (new items). */
  pagePrices?: PagePrice[]
}

/** One form for creating and editing an item (name, sizes + prices, category, currency, link). */
export function ItemForm({ boothId, catalogImageId, rect, group, boothProducts, onDone, onCancel, autoFocus, className, initial, autoName, pagePrices = NO_PRICES }: ItemFormProps) {
  const { t, locale } = useT()
  const createProduct = useEventsStore(s => s.createProduct)
  const updateProduct = useEventsStore(s => s.updateProduct)
  const deleteProduct = useEventsStore(s => s.deleteProduct)
  const currentPersonId = usePersonsStore(s => s.currentPersonId)
  const viewerPersonId = useEventsStore(s => s.currentEvent?.viewerPersonId ?? null)
  const presets = useBoothPresetList(boothId)
  const first = group?.variants[0]

  // Default currency: what this page already uses, then the booth's most common one.
  const lastCurrency = useMemo(() => {
    const pick = (list: Product[]) => {
      const n = new Map<string, number>()
      for (const p of list) if (p.currency && p.price != null) n.set(p.currency, (n.get(p.currency) ?? 0) + 1)
      return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    }
    return pick(boothProducts.filter(p => p.catalogImageId === catalogImageId)) ?? pick(boothProducts) ?? 'EUR'
  }, [boothProducts, catalogImageId])

  const [name, setName] = useState(first?.name ?? initial?.name ?? '')
  const [category, setCategory] = useState(first?.category ?? initial?.category ?? '')
  // New item: page prices win over the serial-drawing template for the sizes they define.
  const [currency, setCurrency] = useState(() => {
    const pageHit = !group ? (initial?.sizes ?? []).map(r => priceForSize(pagePrices, r.size)).find(Boolean) : null
    return first?.currency ?? pageHit?.currency ?? initial?.currency ?? lastCurrency
  })
  const [website, setWebsite] = useState(first?.website ?? '')
  const [rows, setRows] = useState<SizeRow[]>(() =>
    group
      ? group.variants.filter(v => v.size).map(v => ({ size: v.size!, price: v.price != null ? String(v.price) : '', id: v.id }))
      : (initial?.sizes ?? []).map(r => {
          const hit = priceForSize(pagePrices, r.size)
          return hit ? { size: r.size, price: String(hit.price) } : { ...r }
        }),
  )
  const [single, setSingle] = useState(() => {
    if (group) {
      const noSize = group.variants.find(v => !v.size)
      return noSize?.price != null ? String(noSize.price) : ''
    }
    return initial?.price != null ? String(initial.price) : ''
  })
  const [custom, setCustom] = useState<null | 'size' | 'cat'>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [focusIdx, setFocusIdx] = useState<number | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => { if (autoFocus) setTimeout(() => nameRef.current?.focus(), 30) }, [autoFocus])

  const sizes = mergeValues(DEFAULT_SIZES, [...pagePrices.map(p => p.size), ...boothProducts.map(p => p.size)], sessionSizes)
  const cats = mergeValues(DEFAULT_CATEGORIES, boothProducts.map(p => p.category), sessionCats)

  /** Price for a size being switched on: the page price (new items, also sets the currency), else carry the single price over. */
  const priceOnAdd = (s: string) => {
    const hit = !group ? priceForSize(pagePrices, s) : null
    if (hit) {
      setCurrency(hit.currency)
      return String(hit.price)
    }
    return rows.length === 0 && single ? single : ''
  }
  const toggleSize = (s: string) => {
    if (rows.some(x => x.size === s)) setRows(r => r.filter(x => x.size !== s))
    else {
      const price = priceOnAdd(s)
      setRows(r => [...r, { size: s, price }])
    }
  }
  const commitCustom = () => {
    const v = draft.trim()
    if (v) {
      if (custom === 'size') {
        if (!sessionSizes.includes(v)) sessionSizes.push(v)
        if (!rows.some(x => x.size === v)) {
          const price = priceOnAdd(v)
          setRows(r => [...r, { size: v, price }])
        }
      } else {
        if (!sessionCats.includes(v)) sessionCats.push(v)
        setCategory(v)
      }
    }
    setCustom(null); setDraft('')
  }
  const applyPreset = (p: BoothPreset) => {
    setCurrency(p.currency)
    if (rows.length === 0) { setSingle(String(p.price)); return }
    const idx = focusIdx ?? rows.findIndex(r => !r.price)
    const target = idx === -1 ? rows.length - 1 : idx
    setRows(r => r.map((x, i) => (i === target ? { ...x, price: String(p.price) } : x)))
  }

  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const finalName = name.trim() || (autoName && !group ? autoName(category) : '')
    if (!finalName || busy) return
    setBusy(true)
    try {
      const shared = {
        name: finalName,
        currency,
        category: category || null,
        website: website.trim() || null,
      }
      const out: Product[] = []
      if (!group) {
        const base = {
          ...shared,
          boothId,
          catalogImageId,
          personId: currentPersonId ?? viewerPersonId ?? undefined,
          ...(rect ? { regionX: rect.x, regionY: rect.y, regionW: rect.w, regionH: rect.h } : {}),
        }
        if (rows.length) {
          for (const r of rows) out.push(await createProduct({ ...base, size: r.size, price: num(r.price) } as Partial<Product>))
        } else {
          out.push(await createProduct({ ...base, price: num(single) } as Partial<Product>))
        }
      } else {
        const ref = group.variants[0]!
        const region = group.rect ? { regionX: group.rect.x, regionY: group.rect.y, regionW: group.rect.w, regionH: group.rect.h } : {}
        const keep = new Set<string>()
        if (rows.length) {
          for (const r of rows) {
            if (r.id) {
              keep.add(r.id)
              out.push(await updateProduct(r.id, { ...shared, size: r.size, price: num(r.price) }))
            } else {
              out.push(await createProduct({
                ...shared, ...region, boothId, catalogImageId: ref.catalogImageId, personId: ref.personId, size: r.size, price: num(r.price),
              } as Partial<Product>))
            }
          }
        } else {
          // No sizes: keep (or create) exactly one size-less row.
          const noSize = group.variants.find(v => !v.size) ?? group.variants[0]!
          keep.add(noSize.id)
          out.push(await updateProduct(noSize.id, { ...shared, size: null, price: num(single) }))
        }
        for (const v of group.variants) if (!keep.has(v.id)) await deleteProduct(v.id)
      }
      onDone(out)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const chip = (on: boolean) => cn(
    'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors',
    on ? 'border-sky bg-sky/15 text-sky' : 'border-border bg-transparent text-foreground hover:border-sky/60',
  )

  return (
    <form onSubmit={submit} className={cn('flex flex-col gap-4', className)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground">{t('picker.itemName')}</span>
        <Input ref={nameRef} value={name} onChange={e => setName(e.target.value)} placeholder={autoName && !group ? autoName(category) : t('picker.itemNamePlaceholder')} required={!autoName || !!group} />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-muted-foreground">{t('picker.sizesPrices')}</span>
        <div className="flex flex-wrap gap-1.5">
          {sizes.map(s => (
            <button type="button" key={s} className={chip(rows.some(r => r.size === s))} onClick={() => toggleSize(s)}>
              {rows.some(r => r.size === s) && <Check className="size-3" />}{s}
            </button>
          ))}
          {custom === 'size' ? (
            <CustomInput value={draft} onChange={setDraft} onCommit={commitCustom} onCancel={() => setCustom(null)} placeholder={t('catalog.addCustomSize')} />
          ) : (
            <button type="button" className={cn(chip(false), 'border-dashed text-muted-foreground')} onClick={() => { setCustom('size'); setDraft('') }}>
              <Plus className="size-3" />{t('picker.size')}
            </button>
          )}
        </div>
        {pagePrices.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-surface-2/60 px-2 py-1.5">
            <Tags className="size-3.5 shrink-0 text-faint" aria-hidden />
            <span className="text-[11px] text-faint">{t('extras.pagePrices')}</span>
            {pagePrices.map(p => {
              const row = rows.find(r => priceForSize([p], r.size))
              return (
                <button
                  type="button"
                  key={p.size}
                  onClick={() => toggleSize(row?.size ?? p.size)}
                  aria-pressed={!!row}
                  className={cn(
                    'mono h-6 rounded-md border px-1.5 text-[11px]',
                    row ? 'border-sky/60 bg-sky/10 text-sky' : 'border-border-soft text-muted-foreground hover:border-sky hover:text-foreground',
                  )}
                >
                  {p.size} {formatMoney(p.price, p.currency, locale)}
                </button>
              )
            })}
          </div>
        )}
        {rows.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {rows.map((r, i) => (
              <label key={r.size} className="flex h-10 items-center gap-2 rounded-lg border border-border bg-surface-2 pl-3 pr-1 focus-within:border-sky">
                <span className="w-24 shrink-0 truncate text-xs font-semibold">{r.size}</span>
                <span className="text-xs text-faint">{symbolFor(currency)}</span>
                <input
                  inputMode="decimal"
                  className="mono h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
                  value={r.price}
                  onFocus={() => setFocusIdx(i)}
                  onChange={e => setRows(rs => rs.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                  placeholder="0"
                />
                <button type="button" aria-label={t('common.delete')} className="flex size-7 items-center justify-center rounded-md text-faint hover:text-foreground" onClick={() => toggleSize(r.size)}>
                  <X className="size-3.5" />
                </button>
              </label>
            ))}
          </div>
        ) : (
          <label className="flex h-10 max-w-[12rem] items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 focus-within:border-sky">
            <span className="text-xs text-faint">{t('picker.price')}</span>
            <span className="text-xs text-faint">{symbolFor(currency)}</span>
            <input inputMode="decimal" className="mono h-full min-w-0 flex-1 bg-transparent text-sm outline-none" value={single} onChange={e => setSingle(e.target.value)} placeholder="0" />
          </label>
        )}
        {presets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-faint">{t('picker.quickPrices')}</span>
            {presets.map(p => (
              <button type="button" key={p.id} onClick={() => applyPreset(p)} className="mono h-7 rounded-md border border-border-soft px-2 text-[11px] text-muted-foreground hover:border-sky hover:text-foreground">
                {p.label ? `${p.label} · ` : ''}{symbolFor(p.currency)}{p.price}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-muted-foreground">{t('picker.category')}</span>
        <div className="flex flex-wrap gap-1.5">
          {cats.map(c => (
            <button type="button" key={c} className={chip(category === c)} onClick={() => setCategory(category === c ? '' : c)}>{c}</button>
          ))}
          {custom === 'cat' ? (
            <CustomInput value={draft} onChange={setDraft} onCommit={commitCustom} onCancel={() => setCustom(null)} placeholder={t('catalog.addCustomCategory')} />
          ) : (
            <button type="button" className={cn(chip(false), 'border-dashed text-muted-foreground')} onClick={() => { setCustom('cat'); setDraft('') }}>
              <Plus className="size-3" />{t('picker.category')}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-[7rem_1fr] gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground">{t('picker.currency')}</span>
          <select
            value={currency}
            onChange={e => setCurrency(e.target.value)}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus:border-sky"
          >
            {CURRENCIES.map(c => <option key={c} value={c} className="bg-popover">{c} {symbolFor(c)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground">{t('picker.link')}</span>
          <Input value={website} onChange={e => setWebsite(e.target.value)} placeholder="https://…" inputMode="url" />
        </label>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={busy || (!name.trim() && (!autoName || !!group))} className="grad-primary text-on-accent">
          {busy && <Loader2 className="size-4 animate-spin" />}
          {group ? t('common.save') : t('picker.createItem')}
        </Button>
      </div>
    </form>
  )
}

function CustomInput({ value, onChange, onCommit, onCancel, placeholder }: {
  value: string; onChange: (v: string) => void; onCommit: () => void; onCancel: () => void; placeholder: string
}) {
  return (
    <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky bg-surface-2 pl-2 pr-1">
      <input
        autoFocus
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); onCommit() }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel() }
        }}
        onBlur={onCommit}
        placeholder={placeholder}
        className="w-28 bg-transparent text-xs outline-none"
      />
    </span>
  )
}
