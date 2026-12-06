'use client'

import { useState } from 'react'
import { Banknote, Check, ChevronDown, CreditCard, Gift, Minus, MoreHorizontal, Plus, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTripPeople, PersonDot } from '@/components/travel/receipt-shared'
import { errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { isPaymentMethod, lastPaymentMethod, PAYMENT_METHODS, rememberPaymentMethod, type PaymentMethod } from '@/lib/payment'
import { cn } from '@/lib/utils'
import type { MarkFlags } from '@/lib/offline'
import { useEventsStore, type Event, type Product } from '@/stores/events'

const METHOD_ICON: Record<PaymentMethod, React.ElementType> = { cash: Banknote, card: CreditCard, paypal: Wallet, other: MoreHorizontal }

/** Small chip showing how a purchase was paid; tap to change (remembers the choice as the new default). */
export function PayMethodMenu({ value, onPick, className, compact }: {
  value: string | null | undefined
  onPick: (m: PaymentMethod) => void
  className?: string
  compact?: boolean
}) {
  const { t } = useT()
  const current = isPaymentMethod(value) ? value : null
  const Icon = current ? METHOD_ICON[current] : CreditCard
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={`${t('money.payment')}: ${current ? t(`money.${current}`) : '—'}`}
          aria-label={`${t('money.payment')}: ${current ? t(`money.${current}`) : '—'}`}
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-xs font-semibold text-muted-foreground transition-colors hover:border-muted-foreground hover:text-foreground',
            current === 'cash' && 'border-bought/40 text-bought',
            className,
          )}
        >
          <Icon className="size-3.5" />
          {!compact && current && <span className="hidden sm:inline">{t(`money.${current}`)}</span>}
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t('money.payment')}</DropdownMenuLabel>
        {PAYMENT_METHODS.map(m => {
          const I = METHOD_ICON[m]
          return (
            <DropdownMenuItem key={m} className="min-h-10" onSelect={() => { rememberPaymentMethod(m); onPick(m) }}>
              <I className="size-4" />{t(`money.${m}`)}
              {current === m && <Check className="ml-auto size-4 text-sky" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** "Buy for someone else": pick a participant → bought for them, paid by me. */
export function BuyForButton({ product, event, me, busy, run, className }: {
  product: Product
  event: Event
  me: string
  busy: boolean
  run: (flags: MarkFlags) => Promise<void>
  className?: string
}) {
  const { t } = useT()
  const { people } = useTripPeople(event)
  const [open, setOpen] = useState(false)
  const others = people.filter(p => p.id !== me)
  const markOf = (pid: string) => (product.marks ?? []).find(m => m.personId === pid)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={busy}
          title={t('money.buyFor')}
          aria-label={t('money.buyFor')}
          className={cn('inline-flex shrink-0 items-center justify-center rounded-lg border border-border px-2.5 text-muted-foreground transition-colors hover:border-muted-foreground hover:text-foreground disabled:opacity-60', className)}
        >
          <Gift className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <div className="px-1.5 pb-2 pt-1">
          <div className="text-sm font-semibold">{t('money.buyForTitle')}</div>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('money.buyForHint')}</p>
        </div>
        {others.length === 0 ? (
          <p className="px-1.5 pb-2 text-xs text-faint">{t('money.noOthers')}</p>
        ) : (
          <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
            {others.map(p => {
              const m = markOf(p.id)
              const mine = !!m?.isPurchased && m.paidByPersonId === me
              const taken = !!m?.isPurchased && !mine
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={taken || busy}
                    onClick={async () => {
                      setOpen(false)
                      if (mine) return
                      await run({ personId: p.id, isPurchased: true, paidByPersonId: me, quantity: 1, paymentMethod: lastPaymentMethod() })
                    }}
                    className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <PersonDot person={p} size="sm" />
                    <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                    {mine && <span className="text-[11px] font-semibold text-bought">{t('money.boughtByYou')}</span>}
                    {taken && <span className="text-[11px] text-faint">{t('money.alreadyBought')}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}

/**
 * Chips under the mark controls: "Anna paid for you" on the viewer's own mark and
 * "Paid by you for Anna" (with −/qty/+ and undo) for purchases the viewer made for others.
 */
export function PaidForChips({ product, event, me, busy, run }: {
  product: Product
  event: Event
  me: string
  busy: boolean
  run: (flags: MarkFlags) => Promise<void>
}) {
  const { t } = useT()
  const { byId } = useTripPeople(event)
  const marks = product.marks ?? []
  const own = marks.find(m => m.personId === me)
  const payerId = own?.isPurchased && own.paidByPersonId && own.paidByPersonId !== me ? own.paidByPersonId : null
  const payer = payerId ? byId(payerId) : undefined
  const forOthers = marks.filter(m => m.personId !== me && m.isPurchased && m.paidByPersonId === me)
  if (!payerId && !forOthers.length) return null
  return (
    <div className="flex min-w-0 max-w-full flex-wrap gap-1.5">
      {payerId && (
        <span className="inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 truncate rounded-full bg-conv/12 px-2.5 text-xs font-semibold text-conv">
          <PersonDot person={payer} size="xs" />
          {t('money.paidForYou', { name: payer?.name ?? '?' })}
        </span>
      )}
      {forOthers.map(m => {
        const p = byId(m.personId)
        const name = p?.name ?? '?'
        const qty = Math.max(1, m.quantity ?? 1)
        const base = { personId: m.personId, paidByPersonId: me }
        return (
          <span key={m.personId} className="inline-flex h-8 max-w-full min-w-0 items-center gap-1 rounded-full border border-bought/35 bg-bought/10 pl-1.5 pr-0.5 text-xs font-semibold text-bought">
            <PersonDot person={p} size="xs" />
            <span className="min-w-0 truncate sm:max-w-[9rem]">{t('money.paidByYouFor', { name })}</span>
            <PayMethodMenu compact value={m.paymentMethod} onPick={pm => run({ ...base, paymentMethod: pm })} className="h-6 border-transparent px-1 text-bought hover:text-bought" />
            <button type="button" disabled={busy} aria-label="−" className="flex size-6 items-center justify-center rounded-full hover:bg-bought/15"
              onClick={() => (qty <= 1 ? run({ ...base, isPurchased: false }) : run({ ...base, quantity: qty - 1 }))}>
              <Minus className="size-3" />
            </button>
            <span className="mono w-4 text-center">{qty}</span>
            <button type="button" disabled={busy} aria-label="+" className="flex size-6 items-center justify-center rounded-full hover:bg-bought/15"
              onClick={() => run({ ...base, quantity: qty + 1 })}>
              <Plus className="size-3" />
            </button>
            <button type="button" disabled={busy} aria-label={t('money.removeBuyFor', { name })} title={t('money.removeBuyFor', { name })}
              className="flex size-6 items-center justify-center rounded-full text-bought/70 hover:bg-bought/15 hover:text-bought"
              onClick={() => run({ ...base, isPurchased: false })}>
              <X className="size-3" />
            </button>
          </span>
        )
      })}
    </div>
  )
}

/** Shared runner so the extras and the main controls share one busy flag + error toast. */
export function useMarkRunner(productId: string) {
  const setMark = useEventsStore(s => s.setMark)
  const [busy, setBusy] = useState(false)
  const run = async (flags: MarkFlags) => {
    if (busy) return
    setBusy(true)
    try { await setMark(productId, flags) } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return { busy, run }
}
