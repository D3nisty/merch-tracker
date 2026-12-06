'use client'

import { useEffect, useState } from 'react'
import { Ban, CircleCheck, Clock, Loader2, PackageX, Radio, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { personColorClass } from '@/lib/person-color'
import { useEventsStore, type Booth, type BoothLiveStatus, type BoothStatusKind } from '@/stores/events'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { STATUS_KINDS, relativeTime, useNow } from './intel'

const META: Record<BoothStatusKind, { icon: React.ElementType; key: string; chip: string; dot: string }> = {
  open: { icon: CircleCheck, key: 'intel.open', chip: 'border-bought/30 bg-bought/12 text-bought', dot: 'bg-bought' },
  sold_out: { icon: PackageX, key: 'intel.soldOut', chip: 'border-must/30 bg-must/12 text-must', dot: 'bg-must' },
  restock: { icon: Clock, key: 'intel.restock', chip: 'border-planned/30 bg-planned/12 text-planned', dot: 'bg-planned' },
  closed: { icon: Ban, key: 'intel.closed', chip: 'border-border bg-muted text-muted-foreground', dot: 'bg-muted-foreground' },
}

export function useStatusLabel() {
  const { t } = useT()
  return (s: Pick<BoothLiveStatus, 'status' | 'restockAt'>) =>
    s.status === 'restock' && s.restockAt ? t('intel.restockAt', { time: s.restockAt }) : t(META[s.status].key)
}

/** Small coloured pill: "Sold out" / "Restock 14:00". */
export function BoothStatusBadge({ status, size = 'sm', className }: { status: BoothLiveStatus | null | undefined; size?: 'xs' | 'sm'; className?: string }) {
  const label = useStatusLabel()
  if (!status) return null
  const m = META[status.status]
  const Icon = m.icon
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border font-semibold',
        size === 'xs' ? 'px-1.5 py-px text-[10px]' : 'px-2 py-0.5 text-[11px]',
        m.chip,
        className,
      )}
      title={status.note ?? undefined}
    >
      <Icon className={size === 'xs' ? 'size-3' : 'size-3.5'} />
      {label(status)}
    </span>
  )
}

/** "updated 5 min ago by Anna" (with the reporter's colour dot). */
export function StatusUpdatedLine({ status, className }: { status: BoothLiveStatus; className?: string }) {
  const { t, locale } = useT()
  const now = useNow()
  const time = now ? (relativeTime(status.updatedAt, now, locale) ?? t('intel.justNow')) : ''
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-[11px] text-faint', className)}>
      {status.updatedByName && <span className={cn('size-2 shrink-0 rounded-full', personColorClass(status.updatedByColor))} aria-hidden />}
      <span className="truncate">
        {status.updatedByName ? t('intel.updatedBy', { time, name: status.updatedByName }) : t('intel.updatedAgo', { time })}
      </span>
    </span>
  )
}

/**
 * Booth page header control: current status (or a "Report status" button) that opens a
 * quick picker — Open / Sold out / Restock at … / Closed, an optional note, and Clear.
 * Any logged-in viewer may report (group coordination, like marks).
 */
export function BoothStatusControl({ booth, canSet, conv }: { booth: Booth; canSet: boolean; conv: boolean }) {
  const { t } = useT()
  const label = useStatusLabel()
  const setBoothStatus = useEventsStore((s) => s.setBoothStatus)
  const clearBoothStatus = useEventsStore((s) => s.clearBoothStatus)
  const status = booth.status ?? null
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<BoothStatusKind>('open')
  const [restockAt, setRestockAt] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  // Seed the form from the live status each time the picker opens (not on background refreshes).
  useEffect(() => {
    if (!open) return
    setKind(status?.status ?? 'sold_out')
    setRestockAt(status?.restockAt ?? '')
    setNote(status?.note ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function save(next: BoothStatusKind = kind) {
    setBusy(true)
    try {
      await setBoothStatus(booth.id, { status: next, note: note.trim() || null, restockAt: next === 'restock' ? restockAt || null : null })
      setOpen(false)
      toast.success(t('intel.statusSaved'))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    setBusy(true)
    try {
      await clearBoothStatus(booth.id)
      setOpen(false)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const summary = status && (
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <BoothStatusBadge status={status} />
      {status.note && <span className="max-w-[16rem] truncate text-xs text-muted-foreground">“{status.note}”</span>}
      <StatusUpdatedLine status={status} />
    </span>
  )

  if (!canSet) return status ? <div className="mt-2">{summary}</div> : null

  return (
    <Popover open={open} onOpenChange={(o) => { if (!busy) setOpen(o) }}>
      <PopoverTrigger asChild>
        {status ? (
          <button type="button" className="-mx-1 mt-1 flex max-w-full items-start rounded-xl p-1 text-left outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('intel.setStatus')}>
            {summary}
          </button>
        ) : (
          <button
            type="button"
            className={cn(
              'mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-dashed px-3 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground',
              conv ? 'border-conv/40 hover:border-conv' : 'border-sky/40 hover:border-sky',
            )}
          >
            <Radio className="size-3.5" />{t('intel.setStatus')}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-3">
        <p className="text-sm font-semibold">{t('intel.status')}</p>
        <p className="mb-3 text-xs text-muted-foreground">{t('intel.statusHint')}</p>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t('intel.status')}>
          {STATUS_KINDS.map((k) => {
            const m = META[k]
            const Icon = m.icon
            const active = kind === k
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setKind(k)}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-xl border px-2.5 text-left text-xs font-semibold transition-colors',
                  active ? m.chip : 'border-border text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" />{label({ status: k, restockAt: null })}
              </button>
            )
          })}
        </div>
        {kind === 'restock' && (
          <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Clock className="size-3.5" />{t('intel.restockTime')}
            <Input type="time" value={restockAt} onChange={(e) => setRestockAt(e.target.value)} className="ml-auto h-9 w-28" />
          </label>
        )}
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save() } }}
          maxLength={200}
          placeholder={t('intel.notePlaceholder')}
          aria-label={t('intel.note')}
          className="mt-3 h-9 text-xs"
        />
        <div className="mt-3 flex items-center gap-2">
          {status && (
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={clear} disabled={busy}>
              <X />{t('intel.clearStatus')}
            </Button>
          )}
          <Button type="button" size="sm" className={cn('ml-auto font-semibold', conv ? 'grad-conv' : 'grad-primary')} onClick={() => save()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}{t('common.save')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
