'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { useCurrency, useCurrencyStore, type Provider } from '@/stores/currency'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PageHeader, Section } from './parts'

interface AdminSettings {
  currencyProvider: Provider
  displayCurrency: string
  defaultPublic: boolean
  allowGuest: boolean
}

const CURRENCIES = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'CNY', 'KRW', 'TWD', 'HKD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF']
const RATE_SOURCES = ['JPY', 'KRW', 'USD', 'GBP', 'TWD', 'CHF', 'EUR']

/** Re-sync the client currency store and drop cached rates so every price re-converts live. */
async function resyncCurrency() {
  useCurrencyStore.setState({ rates: {} })
  await useCurrencyStore.getState().fetchSettings(true)
}

export function AppSettingsAdmin() {
  const { t } = useT()
  const [saved, setSaved] = useState<AdminSettings | null>(null)
  const [draft, setDraft] = useState<AdminSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    api<AdminSettings>('/api/admin/settings')
      .then((s) => { setSaved(s); setDraft(s) })
      .catch((e) => toast.error(errorMessage(e)))
  }, [])

  const persist = useCallback(async (body: Partial<AdminSettings>) => {
    const res = await api<AdminSettings>('/api/admin/settings', { method: 'PUT', body })
    setSaved(res)
    return res
  }, [])

  const currencyDirty = !!draft && !!saved && (draft.currencyProvider !== saved.currencyProvider || draft.displayCurrency !== saved.displayCurrency)

  async function saveCurrency() {
    if (!draft) return
    setSaving(true)
    try {
      const res = await persist({ currencyProvider: draft.currencyProvider, displayCurrency: draft.displayCurrency })
      setDraft((d) => (d ? { ...d, currencyProvider: res.currencyProvider, displayCurrency: res.displayCurrency } : d))
      await resyncCurrency()
      toast.success(t('settings.saved'))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  // Defaults toggles save immediately (no separate save button).
  async function toggleDefault(key: 'defaultPublic' | 'allowGuest', value: boolean) {
    setDraft((d) => (d ? { ...d, [key]: value } : d))
    try {
      const res = await persist({ [key]: value })
      setDraft((d) => (d ? { ...d, [key]: res[key] } : d))
      toast.success(t('settings.saved'))
    } catch (e) {
      setDraft((d) => (d ? { ...d, [key]: !value } : d))
      toast.error(errorMessage(e))
    }
  }

  async function refreshRates() {
    setRefreshing(true)
    try {
      await api('/api/admin/settings/refresh-rates', { method: 'POST' })
      await resyncCurrency()
      toast.success(t('settings.ratesRefreshed'))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setRefreshing(false)
    }
  }

  if (!draft) {
    return (
      <div>
        <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
        <div className="space-y-5"><Skeleton className="h-96 rounded-2xl" /><Skeleton className="h-32 rounded-2xl" /></div>
      </div>
    )
  }

  const providers: { value: Provider; label: string; hint: string }[] = [
    { value: 'visa', label: t('settings.providerVisa'), hint: t('settings.providerVisaHint') },
    { value: 'frankfurter', label: t('settings.providerFrankfurter'), hint: t('settings.providerFrankfurterHint') },
  ]

  return (
    <div className="space-y-5">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <Section title={t('settings.currencySection')} description={t('settings.currencySectionHint')}>
        <div className="space-y-6">
          <div className="space-y-1.5">
            <Label htmlFor="display-currency">{t('settings.displayCurrency')}</Label>
            <Select value={draft.displayCurrency} onValueChange={(v) => setDraft({ ...draft, displayCurrency: v })}>
              <SelectTrigger id="display-currency" className="mono h-11 w-full sm:w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(CURRENCIES.includes(draft.displayCurrency) ? CURRENCIES : [draft.displayCurrency, ...CURRENCIES]).map((c) => (
                  <SelectItem key={c} value={c} className="mono">{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-faint">{t('settings.displayCurrencyHint')}</p>
          </div>

          <div>
            <Label className="mb-2 block">{t('settings.provider')}</Label>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
              {providers.map((p) => {
                const active = draft.currencyProvider === p.value
                return (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setDraft({ ...draft, currencyProvider: p.value })}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors',
                      active ? 'border-sky/60 bg-sky/10' : 'border-border-soft bg-surface-2 hover:border-border',
                    )}
                  >
                    <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2', active ? 'border-sky bg-sky' : 'border-faint')}>
                      {active && <span className="size-1.5 rounded-full bg-on-accent" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{p.label}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{p.hint}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <RatesTable />

          <div className="flex flex-col-reverse gap-2 border-t border-border-soft pt-4 sm:flex-row sm:items-center sm:justify-end">
            {currencyDirty && <span className="text-xs text-planned sm:mr-auto">{t('settingsArea.unsaved')}</span>}
            <Button variant="outline" className="h-11" onClick={refreshRates} disabled={refreshing}>
              {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}{t('settings.refreshRates')}
            </Button>
            <Button className="h-11 grad-primary font-semibold" onClick={saveCurrency} disabled={!currencyDirty || saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Check />}{t('common.save')}
            </Button>
          </div>
        </div>
      </Section>

      <Section title={t('settings.defaultsSection')} bodyClassName="p-2 sm:p-3">
        <ToggleRow id="default-public" label={t('settings.defaultPublic')} checked={draft.defaultPublic} onChange={(v) => toggleDefault('defaultPublic', v)} />
        <ToggleRow id="allow-guest" label={t('settings.allowGuest')} checked={draft.allowGuest} onChange={(v) => toggleDefault('allowGuest', v)} />
      </Section>
    </div>
  )
}

function ToggleRow({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl px-3 hover:bg-muted/50">
      <span className="text-sm">{label}</span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

/** Live rates from common source currencies into the (saved) display currency. */
function RatesTable() {
  const { t } = useT()
  const currency = useCurrency()
  const target = currency.displayCurrency
  const rows = RATE_SOURCES.filter((c) => c !== target).map((c) => ({
    from: c,
    conv: currency.convert(1, c),
    failed: currency.rates[`${c}->${target}@latest`]?.status === 'error',
  }))

  return (
    <div>
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-faint">{t('settingsArea.ratesInto', { cur: target })}</div>
      <div className="overflow-hidden rounded-xl border border-border-soft">
        <div className="grid grid-cols-2 divide-border-soft sm:grid-cols-3 [&>*]:border-b [&>*]:border-border-soft">
          {rows.map((r) => (
            <div key={r.from} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
              <span className="mono text-muted-foreground">1 {r.from}</span>
              <span className="mono" title={r.conv ? `${r.conv.provider}${r.conv.fellBack ? ' (fallback)' : ''}` : undefined}>
                {r.conv ? r.conv.rate.toFixed(r.conv.rate < 0.1 ? 5 : 4) : r.failed ? <span className="text-faint">—</span> : '…'}
              </span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 bg-bought/10 px-3.5 py-2 text-xs text-bought">
          <RefreshCw className="size-3.5 shrink-0" />{t('settings.ratesAutoNote')}
        </div>
      </div>
    </div>
  )
}
