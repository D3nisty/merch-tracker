'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Banknote, Pencil, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CurrencySelect } from '@/components/booth/shared'
import { api, errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cashSpent, committedSpend } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useCurrencyStore } from '@/stores/currency'
import { useEvents, type Event } from '@/stores/events'

export interface EventBudget {
  eventId: string
  personId: string
  budget: number | null
  currency: string
  cashStart: number | null
  cashCurrency: string
  updatedAt: string | null
}

const NEAR = 0.85

function parseAmount(s: string): number | null | 'bad' {
  const v = s.trim().replace(',', '.')
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 'bad'
}

/**
 * "My budget" on the event page: planned + bought (net of bundle savings) against
 * the viewer's own budget, converted to the display currency, plus cash left =
 * starting cash − purchases paid in cash (same currency). Inline editor.
 */
export function BudgetTile({ event }: { event: Event }) {
  const { t, locale } = useT()
  const store = useEvents() // subscribes to tree + FX rates
  const currency = useCurrencyStore.getState()
  const me = event.viewerPersonId ?? null
  const [budget, setBudget] = useState<EventBudget | null>(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    if (!me) return
    let alive = true
    api<EventBudget>(`/api/events/${event.id}/budget`)
      .then((b) => { if (alive) setBudget(b) })
      .catch(() => { /* offline / no access: tile shows the empty state */ })
    return () => { alive = false }
  }, [event.id, me])

  if (!me) return null

  const target = currency.displayCurrency.toUpperCase()
  const { planned, bought } = committedSpend(store.currentEvent, me, store.unitsForBooth, store.applyBoothDiscounts)
  const toTarget = (by: Record<string, number>) => {
    const entries = Object.entries(by).filter(([, v]) => Math.abs(v) > 0.005)
    if (!entries.length) return { value: 0, partial: false }
    const c = currency.convertTotals(Object.fromEntries(entries))
    return { value: c?.value ?? 0, partial: !!c?.partial }
  }
  const committed = toTarget(planned)
  const paid = toTarget(bought)

  const budgetAmt = budget?.budget ?? null
  const budgetCur = (budget?.currency ?? target).toUpperCase()
  const budgetInTarget = budgetAmt == null ? null
    : budgetCur === target ? budgetAmt
    : currency.convert(budgetAmt, budgetCur)?.value ?? null
  const converting = committed.partial || paid.partial || (budgetAmt != null && budgetInTarget == null)

  const ratio = budgetInTarget ? committed.value / budgetInTarget : 0
  const tone = budgetInTarget == null ? 'sky' : ratio > 1 ? 'must' : ratio >= NEAR ? 'planned' : 'bought'
  const left = budgetInTarget != null ? budgetInTarget - committed.value : null
  const boughtPct = budgetInTarget ? Math.min(100, (paid.value / budgetInTarget) * 100) : 0
  const committedPct = budgetInTarget ? Math.min(100, (committed.value / budgetInTarget) * 100) : 0

  const cashCur = (budget?.cashCurrency ?? target).toUpperCase()
  const cash = cashSpent(store.currentEvent, me, cashCur, store.applyBoothDiscounts)
  const cashStart = budget?.cashStart ?? null
  const cashLeft = cashStart != null ? cashStart - cash.spent : null
  const otherCash = Object.entries(cash.otherCurrencies).filter(([, v]) => v > 0.005)

  const money = (v: number, cur = target) => formatMoney(v, cur, locale)
  const toneText = { sky: 'text-sky', bought: 'text-bought', planned: 'text-planned', must: 'text-must' }[tone]
  const toneBg = { sky: 'bg-sky', bought: 'bg-bought', planned: 'bg-planned', must: 'bg-must' }[tone]

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="budget-title">
      <header className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky/12 text-sky"><Wallet className="size-4" /></span>
        <h2 id="budget-title" className="font-display text-[15px] font-bold">{t('money.budget')}</h2>
        {!editing && (
          <Button variant="ghost" size="sm" className="ml-auto h-9" onClick={() => setEditing(true)} aria-label={t('money.edit')}>
            <Pencil /><span className="hidden sm:inline">{t('money.edit')}</span>
          </Button>
        )}
      </header>

      {editing ? (
        <BudgetEditor
          eventId={event.id}
          initial={budget}
          fallbackCurrency={target}
          onCancel={() => setEditing(false)}
          onSaved={(b) => { setBudget(b); setEditing(false); toast.success(t('money.saved')) }}
        />
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]">
          {/* Budget left */}
          <div className="min-w-0">
            {budgetAmt == null ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-sm text-muted-foreground">{t('money.budgetHint')}</p>
                <div className="mono text-xs text-faint">{t('money.committed')}: {money(committed.value)}{committed.partial && ' *'}</div>
                <Button size="sm" variant="outline" className="h-9" onClick={() => setEditing(true)}>{t('money.setBudget')}</Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className={cn('mono text-2xl font-semibold', toneText)}>
                    {left != null ? (left >= 0 ? t('money.budgetLeft', { amount: money(left) }) : t('money.overBudget', { amount: money(-left) })) : '—'}
                  </span>
                  <span className="mono text-xs text-muted-foreground">{t('money.ofBudget', { amount: money(budgetAmt, budgetCur) })}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
                  <div className="relative h-full" style={{ width: `${committedPct}%` }}>
                    <div className={cn('absolute inset-0 rounded-full opacity-35', toneBg)} />
                    <div className={cn('absolute inset-y-0 left-0 rounded-full', toneBg)} style={{ width: committedPct ? `${(boughtPct / committedPct) * 100}%` : 0 }} />
                  </div>
                </div>
                <div className="mono mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{t('money.committed')} <b className="text-foreground">{money(committed.value)}</b></span>
                  <span>{t('money.bought')} <b className="text-bought">{money(paid.value)}</b></span>
                  <span>{Math.round(ratio * 100)}%</span>
                </div>
                {tone === 'planned' && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-planned"><AlertTriangle className="size-3.5" />{t('money.nearBudget')}</p>
                )}
                {converting && <p className="mt-1 text-[11px] text-faint">{t('money.converting')}</p>}
              </>
            )}
          </div>

          {/* Cash left */}
          <div className="min-w-0 rounded-xl border border-border-soft bg-surface-2 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <Banknote className="size-3.5" />{t('money.cashLeft')}
            </div>
            {cashLeft == null ? (
              <button type="button" onClick={() => setEditing(true)} className="mt-1 text-left text-xs text-muted-foreground hover:text-foreground">{t('money.noCash')}</button>
            ) : (
              <>
                <div className={cn('mono mt-0.5 text-xl font-semibold', cashLeft < 0 ? 'text-must' : 'text-foreground')}>{money(cashLeft, cashCur)}</div>
                <div className="mono text-[11px] text-muted-foreground">{t('money.cashOf', { amount: money(cashStart!, cashCur) })}</div>
              </>
            )}
            {otherCash.length > 0 && (
              <div className="mono mt-1 text-[11px] text-faint">
                {t('money.cashOther', { amount: otherCash.map(([c, v]) => money(v, c)).join(' · ') })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function BudgetEditor({ eventId, initial, fallbackCurrency, onCancel, onSaved }: {
  eventId: string
  initial: EventBudget | null
  fallbackCurrency: string
  onCancel: () => void
  onSaved: (b: EventBudget) => void
}) {
  const { t } = useT()
  const [amount, setAmount] = useState(initial?.budget != null ? String(initial.budget) : '')
  const [cur, setCur] = useState(initial?.currency ?? fallbackCurrency)
  const [cash, setCash] = useState(initial?.cashStart != null ? String(initial.cashStart) : '')
  const [cashCur, setCashCur] = useState(initial?.cashCurrency ?? fallbackCurrency)
  const [saving, setSaving] = useState(false)
  const a = parseAmount(amount)
  const c = parseAmount(cash)
  const invalid = a === 'bad' || c === 'bad'

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (invalid || saving) return
    setSaving(true)
    try {
      const b = await api<EventBudget>(`/api/events/${eventId}/budget`, {
        method: 'PUT',
        body: { budget: a, currency: cur, cashStart: c, cashCurrency: cashCur },
      })
      onSaved(b)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const row = (label: string, id: string, value: string, set: (v: string) => void, currencyValue: string, setCurrency: (v: string) => void, bad: boolean) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">{label}</label>
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => set(e.target.value)}
          placeholder={t('money.placeholder')}
          aria-invalid={bad || undefined}
          className="mono h-10 min-w-0 flex-1"
        />
        <CurrencySelect value={currencyValue} onChange={setCurrency} className="h-10 w-28" ariaLabel={label} />
      </div>
    </div>
  )

  return (
    <form onSubmit={save} className="mt-3 flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {row(t('money.budgetAmount'), 'budget-amount', amount, setAmount, cur, setCur, a === 'bad')}
        {row(t('money.cashStart'), 'budget-cash', cash, setCash, cashCur, setCashCur, c === 'bad')}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" className="h-10" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" className="grad-primary h-10 font-semibold" disabled={invalid || saving}>{t('common.save')}</Button>
      </div>
    </form>
  )
}
