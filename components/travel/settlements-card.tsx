'use client'

import { ArrowRight, HandCoins } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { formatMoney } from '@/lib/format'
import { useEvents, type Event } from '@/stores/events'
import { formatCurrencyMap, PersonDot, useTripPeople } from './receipt-shared'

/**
 * Event-wide "who owes whom". Each receipt's debts are converted to the
 * display currency at that receipt's date and netted per pair in the store
 * (`eventSettlements`). Renders nothing when everything is settled.
 */
export function SettlementsCard({ event }: { event: Event }) {
  const { t, locale } = useT()
  const store = useEvents() // subscribes to the tree + FX rates
  const { byId } = useTripPeople(event)
  const settlements = store.eventSettlements()
  if (!settlements.length) return null

  const target = settlements[0]!.target
  const anyPartial = settlements.some((s) => s.partial)

  return (
    <section className="rounded-2xl border border-border-soft bg-card p-4 sm:p-5" aria-labelledby="settlements-title">
      <header className="mb-3 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-planned/15 text-planned">
          <HandCoins className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="settlements-title" className="flex items-center gap-2 font-display text-[15px] font-bold">
            {t('receipts.settlementsTitle')}
            <span className="mono rounded-md bg-sky/12 px-1.5 py-0.5 text-[10px] font-bold text-sky">{settlements.length}</span>
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('receipts.settlementsHint', { currency: target })}</p>
        </div>
      </header>

      <ul className="flex flex-col gap-2">
        {settlements.map((s) => {
          const debtor = byId(s.debtorPersonId)
          const creditor = byId(s.creditorPersonId)
          const foreign = Object.keys(s.byCurrency).some((c) => c.toUpperCase() !== s.target)
          return (
            <li
              key={`${s.debtorPersonId}-${s.creditorPersonId}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-border-soft bg-surface-2 px-3 py-2.5"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <PersonDot person={debtor} size="md" />
                <b className="truncate">{debtor?.name ?? '?'}</b>
                <ArrowRight className="size-3.5 shrink-0 text-faint" aria-label={t('upload.owes')} />
                <PersonDot person={creditor} size="md" />
                <b className="truncate">{creditor?.name ?? '?'}</b>
              </span>
              <span className="ml-auto flex flex-col items-end text-right">
                {!s.partial && s.converted != null ? (
                  <>
                    <span className="mono text-base font-bold text-planned">{formatMoney(s.converted, s.target, locale)}</span>
                    {foreign && <span className="mono text-[11px] text-faint">{formatCurrencyMap(s.byCurrency, locale)}</span>}
                  </>
                ) : (
                  <>
                    <span className="mono text-sm font-semibold text-planned">{formatCurrencyMap(s.byCurrency, locale)}</span>
                    <span className="text-[11px] text-faint">{t('receipts.ratesLoading')}</span>
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {anyPartial && <p className="mt-2.5 text-[11px] text-faint">{t('receipts.settlementsPartial')}</p>}
    </section>
  )
}
