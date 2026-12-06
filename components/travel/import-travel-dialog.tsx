'use client'

// Excel/CSV import. Create mode (no targetEvent): builds a new trip or
// convention from the sheet. Append mode: merges the parsed stops into an
// existing trip, de-duplicating cities (same name + identical dates) and day
// items (same date + title).
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronDown, CircleMinus, CirclePlus, FileSpreadsheet, Globe, Loader2, Store, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { ItineraryParseError, normKey, parseItinerary, type ItineraryBlock } from '@/lib/itinerary-import'
import { useEventsStore, type Event, type Location } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FieldLabel, sheetDialogClass } from '@/components/booth/shared'
import { fmtDate, travelCities } from './itinerary-shared'

type EditBlock = ItineraryBlock & { include: boolean; expanded: boolean }

interface Plan {
  matchLoc: Location | null
  items: { date: string | null; title: string; dup: boolean }[]
  newCount: number
  dupCount: number
  fullyDup: boolean
}

function planFor(b: ItineraryBlock, existing: Location[] | null): Plan {
  const items = (b.days ?? [])
    .map((d) => ({ date: d.date, title: (d.note ?? '').trim().slice(0, 120) }))
    .filter((x) => x.title)
  const matchLoc = existing?.find((l) =>
    normKey(l.name) === normKey(b.name)
    && (l.dateFrom ?? '') === (b.dateFrom ?? '')
    && (l.dateTo ?? '') === (b.dateTo ?? ''),
  ) ?? null
  const existingKeys = new Set((matchLoc?.itinerary ?? []).map((i) => `${i.date ?? ''}|${normKey(i.title)}`))
  const withDup = items.map((x) => ({ ...x, dup: existingKeys.has(`${x.date ?? ''}|${normKey(x.title)}`) }))
  const newCount = withDup.filter((x) => !x.dup).length
  return { matchLoc, items: withDup, newCount, dupCount: withDup.length - newCount, fullyDup: !!matchLoc && newCount === 0 }
}

export function ImportTravelDialog({ open, onOpenChange, targetEvent }: { open: boolean; onOpenChange: (o: boolean) => void; targetEvent?: Event | null }) {
  const { t, locale } = useT()
  const router = useRouter()
  const append = !!targetEvent
  const fileRef = useRef<HTMLInputElement>(null)

  const [parsing, setParsing] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [typeChoice, setTypeChoice] = useState<'travel' | 'convention'>('travel')
  const [dayCount, setDayCount] = useState(0)
  const [fileName, setFileName] = useState('')
  const [blocks, setBlocks] = useState<EditBlock[]>([])

  useEffect(() => {
    if (open) return
    setParsing(false); setCommitting(false); setProgress(null); setError('')
    setName(''); setTypeChoice('travel'); setDayCount(0); setFileName(''); setBlocks([])
  }, [open])

  const evType = targetEvent?.type ?? typeChoice
  const existing = append ? travelCities(targetEvent!) : null
  const plans = blocks.map((b) => planFor(b, existing))
  const willAdd = (i: number) => {
    const b = blocks[i]!, p = plans[i]!
    return b.include && !!b.name.trim() && (p.matchLoc == null || p.newCount > 0)
  }
  const addable = blocks.filter((_, i) => willAdd(i)).length
  const newStops = blocks.filter((_, i) => willAdd(i) && plans[i]!.matchLoc == null).length
  const itemsToAdd = blocks.reduce((n, _, i) => n + (willAdd(i) ? plans[i]!.newCount : 0), 0)
  const dupStops = plans.filter((p) => p.fullyDup).length

  const updateBlock = (i: number, patch: Partial<EditBlock>) => setBlocks((bs) => bs.map((b, idx) => (idx === i ? { ...b, ...patch } : b)))

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setParsing(true)
    setError('')
    try {
      const parsed = await parseItinerary(file)
      if (!parsed.blocks.length) {
        setError(t('import.errorEmpty'))
        setBlocks([])
        return
      }
      setFileName(file.name)
      if (!append) setName(parsed.suggestedName)
      setDayCount(parsed.rows.length)
      // Default-skip stops that are already fully in the trip.
      setBlocks(parsed.blocks.map((b) => ({ ...b, include: !planFor(b, existing).fullyDup, expanded: false })))
    } catch (err) {
      setError(err instanceof ItineraryParseError ? t('import.errorParse') : errorMessage(err, t('import.errorParse')))
    } finally {
      setParsing(false)
    }
  }

  async function commit() {
    const included = blocks.map((b, i) => ({ b, plan: plans[i]! })).filter((_, i) => willAdd(i))
    if (!included.length || (!append && !name.trim())) return
    setCommitting(true)
    setError('')
    const locType = evType === 'convention' ? 'hall' : 'city'
    const makeItems = evType !== 'convention'
    const total = included.reduce((n, { plan }) => n + (plan.matchLoc ? 0 : 1) + (makeItems ? plan.newCount : 0), 0) + (append ? 0 : 1)
    let done = 0
    const tick = () => setProgress({ done: ++done, total })
    setProgress({ done: 0, total })
    try {
      let eventId: string
      let target: { slug: string | null; id: string }
      if (append) {
        eventId = targetEvent!.id
        target = targetEvent!
      } else {
        const froms = included.map(({ b }) => b.dateFrom).filter(Boolean).sort() as string[]
        const tos = included.map(({ b }) => b.dateTo).filter(Boolean).sort() as string[]
        const created = await useEventsStore.getState().createEvent({
          name: name.trim(),
          type: evType,
          date: froms[0] ?? null,
          dateTo: tos.length ? tos[tos.length - 1]! : null,
        })
        tick()
        eventId = created.id
        target = created
      }
      for (const { b, plan } of included) {
        let locId = plan.matchLoc?.id
        if (!locId) {
          const loc = await api<{ id: string }>('/api/locations', {
            method: 'POST',
            body: {
              eventId, name: b.name.trim(), type: locType, dateFrom: b.dateFrom, dateTo: b.dateTo,
              transport: b.transport || null, accommodation: b.accommodation || null, notes: b.notes || null,
            },
          })
          locId = loc.id
          tick()
        }
        if (makeItems) {
          for (const it of plan.items) {
            if (it.dup) continue
            await api('/api/itinerary', { method: 'POST', body: { locationId: locId, kind: 'activity', title: it.title, date: it.date } })
            tick()
          }
        }
      }
      if (append) {
        await useEventsStore.getState().fetchEvent(target.slug ?? target.id)
        onOpenChange(false)
      } else {
        onOpenChange(false)
        router.push(`/events/${target.slug ?? target.id}`)
      }
    } catch (err) {
      setError(errorMessage(err, t('import.errorCreate')))
    } finally {
      setCommitting(false)
      setProgress(null)
    }
  }

  const fmt = (d: string | null) => (d ? fmtDate(d, locale, { day: 'numeric', month: 'short' }) : '—')
  const conv = evType === 'convention'

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!committing) onOpenChange(o) }}>
      <DialogContent className={cn(sheetDialogClass, 'grid-cols-[minmax(0,1fr)] gap-0 p-0 sm:max-w-xl')}>
        <DialogHeader className="border-b border-border-soft px-5 py-4 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Upload className="size-4 text-sky" />{append ? t('import.addTitle') : t('import.title')}
          </DialogTitle>
          <DialogDescription className={cn('text-xs', !append && 'sr-only')}>
            {append ? t('import.addingTo', { name: targetEvent!.name }) : t('import.title')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 py-4">
          {!blocks.length ? (
            <>
              <button
                type="button"
                disabled={parsing}
                onClick={() => fileRef.current?.click()}
                className="flex w-full flex-col items-center rounded-2xl border-[1.5px] border-dashed border-sky/40 bg-surface-2 px-4 py-9 text-center transition-colors hover:border-sky hover:bg-sky/5"
              >
                <span className="mb-3 flex size-12 items-center justify-center rounded-xl bg-sky/12">
                  {parsing ? <Loader2 className="size-5 animate-spin text-sky" /> : <FileSpreadsheet className="size-5 text-sky" />}
                </span>
                <span className="text-sm font-semibold">{parsing ? t('import.parsing') : t('import.chooseFile')}</span>
                <span className="mono mt-1 text-xs text-faint">{t('import.formats')}</span>
              </button>
              <p className="text-xs leading-relaxed text-faint">{t('import.columnsHint')}</p>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-border-soft bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                <FileSpreadsheet className="size-4 shrink-0 text-bought" />
                <span className="min-w-0 flex-1 truncate">{fileName}</span>
                <Button variant="ghost" size="sm" className="h-8 text-sky hover:text-sky" disabled={committing} onClick={() => fileRef.current?.click()}>{t('import.otherFile')}</Button>
              </div>

              {!append && (
                <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                  <div>
                    <FieldLabel>{t('import.eventName')}</FieldLabel>
                    <Input value={name} onChange={(e) => setName(e.target.value)} className="h-10 max-sm:h-11" />
                  </div>
                  <div>
                    <FieldLabel>{t('import.type')}</FieldLabel>
                    <div className="flex h-10 gap-1 rounded-xl border border-border bg-surface-2 p-1 max-sm:h-11">
                      {(['travel', 'convention'] as const).map((ty) => (
                        <button
                          key={ty}
                          type="button"
                          aria-pressed={typeChoice === ty}
                          onClick={() => setTypeChoice(ty)}
                          className={cn(
                            'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs transition-colors',
                            typeChoice === ty ? (ty === 'travel' ? 'bg-sky font-bold text-on-accent' : 'grad-conv font-bold') : 'font-medium text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {ty === 'travel' ? <Globe className="size-3.5" /> : <Store className="size-3.5" />}
                          {ty === 'travel' ? t('import.typeTravel') : t('import.typeConvention')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-faint">{t('import.detected')}</span>
                <span className="text-xs text-muted-foreground">
                  {append
                    ? <>{t('import.willAddSummary', { cities: newStops, items: itemsToAdd })}{dupStops > 0 && ` · ${t('import.dupSummary', { n: dupStops })}`}</>
                    : t('import.summary', { days: dayCount, cities: addable })}
                </span>
              </div>

              <div className="max-h-[46dvh] divide-y divide-border-soft overflow-y-auto rounded-xl border border-border">
                {blocks.map((b, i) => {
                  const p = plans[i]!
                  return (
                    <div key={i} className={cn(!b.include && 'opacity-50')}>
                      <div className="flex items-center gap-2.5 px-3 py-2">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={b.include}
                          aria-label={b.name}
                          onClick={() => updateBlock(i, { include: !b.include })}
                          className="-m-2 flex size-10 shrink-0 items-center justify-center"
                        >
                          <span className={cn('flex size-[18px] items-center justify-center rounded-[5px]', b.include ? (conv ? 'bg-conv text-on-accent' : 'bg-sky text-on-accent') : 'border-2 border-border')}>
                            {b.include && <Check className="size-3" strokeWidth={3} />}
                          </span>
                        </button>
                        <div className="min-w-0 flex-1">
                          <input
                            value={b.name}
                            onChange={(e) => updateBlock(i, { name: e.target.value })}
                            aria-label={t('common.name')}
                            className="w-full min-w-0 rounded bg-transparent text-sm font-medium outline-none focus:bg-surface-2"
                          />
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="mono text-[11px] text-sky">{fmt(b.dateFrom)}{b.dateTo && b.dateTo !== b.dateFrom && ` – ${fmt(b.dateTo)}`}</span>
                            <span className="mono rounded bg-muted px-1 text-[10px] text-muted-foreground">{b.dayCount}d</span>
                            {append && (p.fullyDup
                              ? <span className="rounded bg-muted px-1.5 text-[10px] text-faint">{t('import.alreadyInTrip')}</span>
                              : p.matchLoc
                                ? <span className="rounded bg-planned/15 px-1.5 text-[10px] text-planned">{t('import.mergesInto', { n: p.newCount, m: p.dupCount })}</span>
                                : <span className="rounded bg-bought/15 px-1.5 text-[10px] text-bought">{t('import.newStop')}</span>)}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-expanded={b.expanded}
                          aria-label={b.expanded ? t('event.collapse') : t('event.expand')}
                          onClick={() => updateBlock(i, { expanded: !b.expanded })}
                          className="flex size-10 shrink-0 items-center justify-center rounded-lg text-faint hover:text-foreground"
                        >
                          <ChevronDown className={cn('size-4 transition-transform', b.expanded && 'rotate-180')} />
                        </button>
                      </div>
                      {b.expanded && (
                        <div className="space-y-1 pb-3 pl-11 pr-3">
                          {conv ? (
                            <p className="text-[11.5px] text-faint">{t('import.convNoItems')}</p>
                          ) : p.items.length === 0 ? (
                            <p className="text-[11.5px] text-faint">{t('import.noItems')}</p>
                          ) : p.items.map((it, j) => (
                            <div key={j} className={cn('flex items-center gap-2 text-[11.5px]', it.dup ? 'text-faint line-through' : 'text-muted-foreground')}>
                              {it.dup ? <CircleMinus className="size-3.5 shrink-0" /> : <CirclePlus className="size-3.5 shrink-0 text-bought" />}
                              <span className="mono w-14 shrink-0 text-[10.5px] text-faint">{fmt(it.date)}</span>
                              <span className="truncate">{it.title}</span>
                              <span className={cn('ml-auto shrink-0 rounded px-1 text-[9.5px] font-bold uppercase no-underline', it.dup ? 'bg-muted text-faint' : 'bg-bought/15 text-bought')}>
                                {it.dup ? t('import.skip') : t('import.addFlag')}
                              </span>
                            </div>
                          ))}
                          {append && p.matchLoc && <p className="pt-0.5 text-[10.5px] text-faint">{t('import.mergeNote')}</p>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
          {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}
          <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={onFile} />
        </div>

        <DialogFooter className="flex-row items-center justify-end gap-2 border-t border-border-soft px-5 py-3.5">
          {progress && <span className="mono mr-auto text-xs text-muted-foreground">{progress.done}/{progress.total}</span>}
          <Button variant="ghost" className="h-10" disabled={committing} onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          {blocks.length > 0 && (
            <Button
              className={cn('h-10 font-bold', conv ? 'grad-conv' : 'grad-primary')}
              disabled={committing || !addable || (!append && !name.trim())}
              onClick={commit}
            >
              {committing && <Loader2 className="animate-spin" />}
              {append ? t('import.addButton', { n: addable }) : t('import.createTrip', { n: addable })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
