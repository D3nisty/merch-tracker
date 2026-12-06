'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Tag, Pencil, Trash2, Loader2, Info } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { DEFAULT_CATEGORIES, DEFAULT_SIZES, uniqueOrdered, usedValues } from '@/lib/merch-constants'
import { useEventsStore, type Booth, type BoothDiscount } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { CurrencySelect, FieldLabel, PillPicker, sheetDialogClass } from './shared'

/**
 * Booth discount rules (buy_get_free / bundle) + realised savings caption.
 * `savingsLabel` is computed by the page (consumer-side discount math).
 */
export function DiscountsCard({ booth, canEdit, savingsLabel }: { booth: Booth; canEdit: boolean; savingsLabel: string | null }) {
  const { t, locale } = useT()
  const deleteDiscount = useEventsStore((s) => s.deleteDiscount)
  const [editing, setEditing] = useState<BoothDiscount | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const discounts = booth.discounts ?? []

  if (!discounts.length && !canEdit) return null

  function summary(d: BoothDiscount) {
    return d.type === 'bundle'
      ? t('discount.bundleSummary', { n: d.triggerQty, price: formatMoney(d.bundlePrice ?? 0, d.bundleCurrency || 'EUR', locale), cur: '', scope: d.scopeValue }).trim()
      : `${t('discount.buyN', { n: d.triggerQty - (d.freeQty ?? 0) })} ${d.scopeValue}, ${t('discount.getM', { m: d.freeQty ?? 0 })}`
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold uppercase tracking-[0.08em] text-faint">
          <span className="flex items-center gap-1.5"><Tag className="size-3.5 text-bought" />{t('discount.title')}</span>
          {savingsLabel && (
            <span className="mono text-xs font-semibold normal-case tracking-normal text-bought">− {savingsLabel} {t('discount.saved')}</span>
          )}
        </h3>
        {canEdit && (
          <button type="button" onClick={() => { setEditing(null); setDialogOpen(true) }} className="flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground">
            <Plus className="size-3.5" />{t('discount.add')}
          </button>
        )}
      </div>

      {discounts.length > 0 ? (
        <ul className="space-y-1.5">
          {discounts.map((d) => (
            <li key={d.id} className="flex items-center gap-2 rounded-xl border border-border-soft bg-surface-2 py-1 pl-3 pr-1 text-sm">
              <div className="min-w-0 flex-1 py-1">
                <div className="truncate font-medium">{d.label}</div>
                <div className="truncate text-xs text-faint">{summary(d)}</div>
              </div>
              {canEdit && (
                <>
                  <button type="button" aria-label={t('common.edit')} onClick={() => { setEditing(d); setDialogOpen(true) }} className="flex size-9 items-center justify-center rounded-lg text-faint hover:text-sky">
                    <Pencil className="size-3.5" />
                  </button>
                  <button type="button" aria-label={t('common.delete')} onClick={() => setDeleteId(d.id)} className="flex size-9 items-center justify-center rounded-lg text-faint hover:text-must">
                    <Trash2 className="size-3.5" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-faint">{t('discount.empty')}</p>}

      {canEdit && <DiscountDialog open={dialogOpen} onOpenChange={setDialogOpen} booth={booth} discount={editing} />}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) setDeleteId(null) }}
        title={t('discount.confirmDelete')}
        onConfirm={async () => {
          try { if (deleteId) await deleteDiscount(deleteId) } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </section>
  )
}

type Form = {
  label: string
  scopeType: 'size' | 'category'
  scopeValue: string
  type: 'buy_get_free' | 'bundle'
  triggerQty: number
  freeQty: number
  bundlePrice: string
  bundleCurrency: string
}

function DiscountDialog({ open, onOpenChange, booth, discount }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  booth: Booth
  discount: BoothDiscount | null
}) {
  const { t } = useT()
  const createDiscount = useEventsStore((s) => s.createDiscount)
  const updateDiscount = useEventsStore((s) => s.updateDiscount)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<Form>(() => seed(null))

  function seed(d: BoothDiscount | null): Form {
    return {
      label: d?.label ?? '',
      scopeType: d?.scopeType ?? 'size',
      scopeValue: d?.scopeValue ?? '',
      type: d?.type ?? 'buy_get_free',
      triggerQty: d?.triggerQty ?? 3,
      freeQty: d?.freeQty ?? 1,
      bundlePrice: d?.bundlePrice != null ? String(d.bundlePrice) : '',
      bundleCurrency: d?.bundleCurrency ?? 'EUR',
    }
  }

  useEffect(() => {
    if (open) setForm(seed(discount))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, discount?.id])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  // Pool = defaults ∪ values used on this booth's products ∪ values on its discounts.
  const sizePills = useMemo(() => uniqueOrdered(
    DEFAULT_SIZES, usedValues(booth.products, 'size'),
    (booth.discounts ?? []).filter((d) => d.scopeType === 'size').map((d) => d.scopeValue),
  ), [booth.products, booth.discounts])
  const categoryPills = useMemo(() => uniqueOrdered(
    DEFAULT_CATEGORIES, usedValues(booth.products, 'category'),
    (booth.discounts ?? []).filter((d) => d.scopeType === 'category').map((d) => d.scopeValue),
  ), [booth.products, booth.discounts])

  const bundlePriceNum = Number(form.bundlePrice.replace(',', '.'))
  const valid = !!form.label.trim() && !!form.scopeValue.trim() && form.triggerQty >= 2 && (
    form.type === 'buy_get_free'
      ? form.freeQty >= 1 && form.freeQty < form.triggerQty
      : form.bundlePrice.trim() !== '' && Number.isFinite(bundlePriceNum) && bundlePriceNum >= 0 && !!form.bundleCurrency
  )

  const scopeFallback = form.scopeType === 'size' ? t('discount.size') : t('discount.category')
  const preview = form.type === 'buy_get_free'
    ? t('discount.previewLine', {
        pay: Math.max(0, form.triggerQty - form.freeQty),
        trigger: form.triggerQty,
        free: form.freeQty,
        scope: form.scopeValue || scopeFallback,
      })
    : t('discount.bundlePreviewLine', {
        trigger: form.triggerQty,
        price: (Number.isFinite(bundlePriceNum) ? bundlePriceNum : 0).toFixed(2),
        cur: form.bundleCurrency,
        scope: form.scopeValue || scopeFallback,
      })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    const base = { label: form.label.trim(), scopeType: form.scopeType, scopeValue: form.scopeValue.trim(), triggerQty: form.triggerQty }
    const payload = form.type === 'buy_get_free'
      ? { ...base, type: 'buy_get_free' as const, freeQty: form.freeQty, bundlePrice: null, bundleCurrency: null }
      : { ...base, type: 'bundle' as const, freeQty: null, bundlePrice: bundlePriceNum, bundleCurrency: form.bundleCurrency }
    try {
      if (discount) await updateDiscount(discount.id, payload)
      else await createDiscount(booth.id, payload)
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const kinds = [
    { value: 'buy_get_free' as const, label: t('discount.kindFree'), hint: t('discount.kindFreeHint') },
    { value: 'bundle' as const, label: t('discount.kindBundle'), hint: t('discount.kindBundleHint') },
  ]

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o) }}>
      <DialogContent className={sheetDialogClass}>
        <DialogHeader>
          <DialogTitle>{discount ? t('discount.edit') : t('discount.add')}</DialogTitle>
          <DialogDescription className="sr-only">{t('discount.title')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div>
            <FieldLabel>{t('discount.label')}</FieldLabel>
            <Input autoFocus value={form.label} onChange={(e) => set('label', e.target.value)} placeholder={t('discount.labelPlaceholder')} />
          </div>

          <div>
            <FieldLabel>{t('discount.kind')}</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              {kinds.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  aria-pressed={form.type === k.value}
                  onClick={() => set('type', k.value)}
                  className={cn(
                    'rounded-xl border p-3 text-left text-sm transition-colors',
                    form.type === k.value ? 'border-sky bg-sky/10 text-foreground' : 'border-border text-muted-foreground hover:border-sky/50',
                  )}
                >
                  <div className="font-semibold">{k.label}</div>
                  <div className="mt-0.5 text-xs opacity-70">{k.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>{t('discount.scope')}</FieldLabel>
            <div className="mb-2 inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
              {(['size', 'category'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={form.scopeType === s}
                  onClick={() => setForm((f) => {
                    const list = s === 'size' ? sizePills : categoryPills
                    return { ...f, scopeType: s, scopeValue: list.includes(f.scopeValue) ? f.scopeValue : '' }
                  })}
                  className={cn('min-h-8 rounded-md px-3 text-xs font-semibold', form.scopeType === s ? 'bg-sky text-on-accent' : 'text-muted-foreground hover:text-foreground')}
                >
                  {s === 'size' ? t('discount.byScopeSize') : t('discount.byScopeCategory')}
                </button>
              ))}
            </div>
            <PillPicker
              key={form.scopeType}
              options={form.scopeType === 'size' ? sizePills : categoryPills}
              value={form.scopeValue}
              onChange={(v) => set('scopeValue', v)}
              addLabel={t('booth.addCustom')}
            />
          </div>

          {form.type === 'buy_get_free' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>{t('discount.triggerQty')}</FieldLabel>
                <Input type="number" min={2} max={20} value={form.triggerQty} onChange={(e) => set('triggerQty', Number(e.target.value))} className="mono" />
                <p className="mt-1 text-[11px] text-faint">{t('discount.triggerHelp')}</p>
              </div>
              <div>
                <FieldLabel>{t('discount.freeQty')}</FieldLabel>
                <Input type="number" min={1} max={Math.max(1, form.triggerQty - 1)} value={form.freeQty} onChange={(e) => set('freeQty', Number(e.target.value))} className="mono" />
                <p className="mt-1 text-[11px] text-faint">{t('discount.freeHelp')}</p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-[5rem_1fr_7rem] gap-2.5">
              <div>
                <FieldLabel>{t('discount.bundleTriggerQty')}</FieldLabel>
                <Input type="number" min={2} max={20} value={form.triggerQty} onChange={(e) => set('triggerQty', Number(e.target.value))} className="mono" />
              </div>
              <div>
                <FieldLabel>{t('discount.bundlePrice')}</FieldLabel>
                <Input inputMode="decimal" value={form.bundlePrice} onChange={(e) => set('bundlePrice', e.target.value)} placeholder="0.00" className="mono" />
              </div>
              <div>
                <FieldLabel>{t('discount.currency')}</FieldLabel>
                <CurrencySelect value={form.bundleCurrency} onChange={(v) => set('bundleCurrency', v)} />
              </div>
              <p className="col-span-3 -mt-1 text-[11px] text-faint">{t('discount.bundleTriggerHelp')} · {t('discount.bundlePriceHelp')}</p>
            </div>
          )}

          <div className="flex gap-2 rounded-xl border border-border-soft bg-surface-2 px-3 py-2.5 text-xs text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0 text-sky" />
            <span>{preview}</span>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>{t('common.cancel')}</Button>
            <Button type="submit" className="grad-primary font-bold" disabled={!valid || busy}>
              {busy && <Loader2 className="animate-spin" />}{t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
