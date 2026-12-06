'use client'

import { useState } from 'react'
import { Plus, X, Zap, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import type { BoothPreset } from '@/stores/events'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { CurrencySelect } from './shared'

/** Compact chip editor for booth price presets (editors only). */
export function PresetsCard({ presets, onAdd, onRemove, defaultCurrency = 'EUR' }: {
  presets: BoothPreset[]
  onAdd: (d: { label: string; price: number; currency: string }) => Promise<unknown>
  onRemove: (id: string) => Promise<unknown>
  defaultCurrency?: string
}) {
  const { t, locale } = useT()
  const [adding, setAdding] = useState(false)
  const [label, setLabel] = useState('')
  const [price, setPrice] = useState('')
  const [currency, setCurrency] = useState(defaultCurrency)
  const [busy, setBusy] = useState(false)

  const priceNum = Number(price.replace(',', '.'))
  const valid = label.trim() !== '' && price.trim() !== '' && Number.isFinite(priceNum) && priceNum >= 0

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    try {
      await onAdd({ label: label.trim(), price: priceNum, currency })
      setLabel(''); setPrice(''); setAdding(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    try { await onRemove(id) } catch (err) { toast.error(errorMessage(err)) }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-faint">
          <Zap className="size-3.5 text-planned" />{t('booth.pricePresets')}
        </h3>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground">
            <Plus className="size-3.5" />{t('booth.addPreset')}
          </button>
        )}
      </div>

      {presets.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <span key={p.id} className="flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface-2 pl-2.5 text-xs">
              <span className="text-muted-foreground">{p.label}</span>
              <span className="mono font-semibold text-planned">{formatMoney(p.price, p.currency, locale)}</span>
              <button type="button" onClick={() => void remove(p.id)} aria-label={t('common.delete')} className="flex size-8 items-center justify-center rounded-lg text-faint hover:text-must">
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : !adding && <p className="text-xs text-faint">{t('booth.noPresetsHint')}</p>}

      {adding && (
        <form onSubmit={save} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_6rem_6.5rem_auto]">
          <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('booth.label')} className="col-span-2 sm:col-span-1" />
          <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" className="mono" aria-label={t('booth.price')} />
          <CurrencySelect value={currency} onChange={setCurrency} ariaLabel={t('booth.currency')} />
          <div className="col-span-2 flex gap-1.5 sm:col-span-1">
            <Button type="submit" size="sm" disabled={!valid || busy} className="h-9 flex-1">
              {busy && <Loader2 className="animate-spin" />}{t('common.save')}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setAdding(false)}>{t('common.cancel')}</Button>
          </div>
        </form>
      )}
    </section>
  )
}
