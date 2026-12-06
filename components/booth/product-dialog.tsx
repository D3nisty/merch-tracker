'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { DEFAULT_CATEGORIES, DEFAULT_SIZES, uniqueOrdered, usedValues } from '@/lib/merch-constants'
import { useEventsStore, type BoothPreset, type Product } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PriceConverted } from '@/components/common/price-converted'
import { CurrencySelect, FieldLabel, PillPicker, sheetDialogClass } from './shared'

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  boothId: string
  /** When set, the dialog edits this product; otherwise it creates one. */
  product?: Product | null
  /** All products of the booth — feeds the size/category pills. */
  boothProducts: Product[]
  presets?: BoothPreset[]
}

type Form = {
  name: string
  price: string
  currency: string
  quantity: number
  size: string
  category: string
  priority: number
  personId: string | null
  description: string
  website: string
}

const NO_PERSON = '__none__'

export function ProductDialog({ open, onOpenChange, boothId, product, boothProducts, presets = [] }: Props) {
  const { t, locale } = useT()
  const createProduct = useEventsStore((s) => s.createProduct)
  const updateProduct = useEventsStore((s) => s.updateProduct)
  const persons = usePersonsStore((s) => s.persons)
  const currentPersonId = usePersonsStore((s) => s.currentPersonId)
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState<Form>(() => blank(null))

  function blank(p: Product | null | undefined): Form {
    return {
      name: p?.name ?? '',
      price: p?.price != null ? String(p.price) : '',
      currency: p?.currency || lastCurrency(boothProducts),
      quantity: p?.quantity ?? 1,
      size: p?.size ?? '',
      category: p?.category ?? '',
      priority: p?.priority ?? 0,
      personId: p ? p.personId : currentPersonId,
      description: p?.description ?? '',
      website: p?.website ?? '',
    }
  }

  // Re-seed every time the dialog opens (or switches product).
  useEffect(() => {
    if (open) setForm(blank(product))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  const sizes = useMemo(() => uniqueOrdered(DEFAULT_SIZES, usedValues(boothProducts, 'size')), [boothProducts])
  const categories = useMemo(() => uniqueOrdered(DEFAULT_CATEGORIES, usedValues(boothProducts, 'category')), [boothProducts])

  const priceNum = form.price.trim() === '' ? null : Number(form.price.replace(',', '.'))
  const priceValid = priceNum === null || (Number.isFinite(priceNum) && priceNum >= 0)

  function applyPreset(p: BoothPreset) {
    setForm((f) => ({
      ...f,
      price: String(p.price),
      currency: p.currency,
      // A preset label that matches a known size doubles as the size.
      size: sizes.includes(p.label) ? p.label : f.size,
      name: f.name || p.label,
    }))
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
    if (!form.name.trim()) return
    if (!priceValid) { toast.error(t('booth.invalidPrice')); return }
    setSubmitting(true)
    const data: Partial<Product> = {
      name: form.name.trim(),
      price: priceNum,
      currency: form.currency,
      quantity: Math.max(1, Math.floor(form.quantity || 1)),
      size: form.size || null,
      category: form.category || null,
      priority: form.priority,
      personId: form.personId,
      description: form.description.trim() || null,
      website: form.website.trim() || null,
    }
    try {
      if (product) await updateProduct(product.id, data)
      else await createProduct({ ...data, boothId, catalogImageId: null })
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const priorities = [
    { value: 0, label: t('addProduct.priorityNormal'), active: 'border-sky/60 bg-surface-2 text-foreground' },
    { value: 1, label: t('addProduct.priorityWant'), active: 'border-planned/60 bg-planned/15 text-planned' },
    { value: 2, label: t('addProduct.priorityMust'), active: 'border-must/60 bg-must/15 text-must' },
  ]

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!submitting) onOpenChange(o) }}>
      <DialogContent className={sheetDialogClass}>
        <DialogHeader>
          <DialogTitle>{product ? t('booth.editProduct') : t('booth.addProduct')}</DialogTitle>
          <DialogDescription className="sr-only">{t('booth.addProduct')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <FieldLabel>{t('common.name')} *</FieldLabel>
            <Input autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} placeholder={t('addProduct.namePlaceholder')} />
          </div>

          {presets.length > 0 && (
            <div>
              <FieldLabel className="flex items-center gap-1"><Zap className="size-3 text-planned" />{t('booth.pricePresets')}</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 text-xs hover:border-planned/60"
                  >
                    <span className="text-muted-foreground">{p.label}</span>
                    <span className="mono font-semibold text-planned">{formatMoney(p.price, p.currency, locale)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto_auto] gap-2.5">
            <div>
              <FieldLabel>{t('booth.price')}</FieldLabel>
              <Input inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} placeholder="0.00" aria-invalid={!priceValid} className="mono" />
            </div>
            <div className="w-28">
              <FieldLabel>{t('booth.currency')}</FieldLabel>
              <CurrencySelect value={form.currency} onChange={(v) => set('currency', v)} />
            </div>
            <div className="w-20">
              <FieldLabel>{t('addProduct.qty')}</FieldLabel>
              <Input type="number" min={1} value={form.quantity} onChange={(e) => set('quantity', Number(e.target.value))} className="mono" />
            </div>
          </div>
          {priceNum != null && priceNum > 0 && (
            <div className="-mt-2 text-right">
              <PriceConverted amount={priceNum * (form.quantity || 1)} currency={form.currency} />
            </div>
          )}

          <div>
            <FieldLabel>{t('booth.size')}</FieldLabel>
            <PillPicker options={sizes} value={form.size} onChange={(v) => set('size', v)} addLabel={t('booth.addCustom')} />
          </div>
          <div>
            <FieldLabel>{t('addProduct.category')}</FieldLabel>
            <PillPicker options={categories} value={form.category} onChange={(v) => set('category', v)} addLabel={t('booth.addCustom')} />
          </div>

          <div>
            <FieldLabel>{t('addProduct.priority')}</FieldLabel>
            <div className="grid grid-cols-3 gap-1.5">
              {priorities.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => set('priority', o.value)}
                  aria-pressed={form.priority === o.value}
                  className={cn(
                    'min-h-9 rounded-lg border px-2 text-xs font-semibold transition-colors max-sm:min-h-11',
                    form.priority === o.value ? o.active : 'border-border text-muted-foreground hover:border-sky/50',
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {persons.length > 0 && (
            <div>
              <FieldLabel>{t('nav.person')}</FieldLabel>
              <Select value={form.personId ?? NO_PERSON} onValueChange={(v) => set('personId', v === NO_PERSON ? null : v)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PERSON}>{t('addProduct.noPerson')}</SelectItem>
                  {persons.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div>
            <FieldLabel>{t('addProduct.descriptionNotes')}</FieldLabel>
            <Input value={form.description} onChange={(e) => set('description', e.target.value)} placeholder={t('addProduct.detailsPlaceholder')} />
          </div>
          <div>
            <FieldLabel>{t('common.website')}</FieldLabel>
            <Input type="url" value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" />
          </div>

          <DialogFooter className="gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>{t('common.cancel')}</Button>
            <Button type="submit" className="grad-primary font-bold" disabled={submitting || !form.name.trim() || !priceValid}>
              {submitting && <Loader2 className="animate-spin" />}
              {product ? t('common.save') : t('booth.addProduct')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Default currency for a new product = the most recent one used at this booth. */
function lastCurrency(products: Product[]): string {
  for (let i = products.length - 1; i >= 0; i--) if (products[i]?.currency) return products[i]!.currency
  return 'EUR'
}
