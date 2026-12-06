'use client'

// Artist-alley / exhibitor list import for convention events: .xlsx/.csv →
// column mapping (auto-detected, editable) → ADD/SKIP preview (de-duped against
// existing booths) → missing halls + booths created → event refetched.
import { useMemo, useRef, useState } from 'react'
import { Check, ExternalLink, FileSpreadsheet, Loader2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import {
  ARTIST_FIELDS, ArtistParseError, extractRows, guessFields, normHall, planImport, readArtistFile, setField,
  type ArtistField, type ArtistSheet,
} from '@/lib/artist-import'
import { useEventsStore, type Booth, type Event, type Location } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FieldLabel, sheetDialogClass } from '@/components/booth/shared'

const NEW_HALL = '__new__'

export function ImportExhibitorsDialog({ open, onOpenChange, event }: { open: boolean; onOpenChange: (o: boolean) => void; event: Event }) {
  const { t } = useT()
  const fetchEvent = useEventsStore(s => s.fetchEvent)
  const fileRef = useRef<HTMLInputElement>(null)

  const [parsing, setParsing] = useState(false)
  const [error, setError] = useState('')
  const [fileName, setFileName] = useState('')
  const [sheet, setSheet] = useState<ArtistSheet | null>(null)
  const [fields, setFields] = useState<ArtistField[]>([])
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [filter, setFilter] = useState<'all' | 'add' | 'skip'>('all')
  const halls: Location[] = useMemo(() => event.locations ?? [], [event.locations])
  const [defaultHall, setDefaultHall] = useState<string>(() => halls[0]?.id ?? NEW_HALL)
  const [newHallName, setNewHallName] = useState('Artist Alley')
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number } | null>(null)
  const [committing, setCommitting] = useState(false)

  const booths = useMemo(() => halls.flatMap(l => (l.booths ?? []).map((b: Booth) => ({ id: b.id, name: b.name, boothNr: b.boothNr, locationId: l.id }))), [halls])
  const rows = useMemo(() => (sheet ? extractRows(sheet, fields) : []), [sheet, fields])
  const plan = useMemo(() => planImport(rows, booths, halls.map(h => ({ id: h.id, name: h.name }))), [rows, booths, halls])
  const willAdd = plan.filter((p, i) => p.status === 'add' && !excluded.has(i))
  const skipCount = plan.filter(p => p.status === 'skip').length
  const needsDefaultHall = willAdd.some(p => p.hallId === undefined)
  const newHalls = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of willAdd) if (p.hallId === null && p.hallName) m.set(normHall(p.hallName), m.get(normHall(p.hallName)) ?? p.hallName)
    const typedExists = halls.some(h => normHall(h.name) === normHall(newHallName))
    if (needsDefaultHall && defaultHall === NEW_HALL && newHallName.trim() && !typedExists) m.set(normHall(newHallName), m.get(normHall(newHallName)) ?? newHallName.trim())
    return m
  }, [willAdd, needsDefaultHall, defaultHall, newHallName, halls])
  const sample = (i: number) => sheet?.rows.find(r => r[i])?.[i] ?? ''
  const hasNameOrBooth = fields.includes('name') || fields.includes('boothNr')

  const reset = () => { setSheet(null); setFields([]); setExcluded(new Set()); setError(''); setFileName(''); setProgress(null) }

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setParsing(true); setError('')
    try {
      const s = await readArtistFile(file)
      if (!s.rows.length) { setError(t('extras.importEmpty')); return }
      setSheet(s); setFields(guessFields(s)); setExcluded(new Set()); setFileName(file.name)
    } catch (err) {
      setError(err instanceof ArtistParseError ? t('extras.importUnreadable') : errorMessage(err))
    } finally {
      setParsing(false)
    }
  }

  const commit = async () => {
    if (!willAdd.length || committing) return
    setCommitting(true)
    const total = willAdd.length
    let done = 0, failed = 0
    setProgress({ done, total, failed })
    try {
      // 1. Halls that don't exist yet (by normalized name).
      const hallIds = new Map<string, string>()
      for (const [key, name] of newHalls) {
        const loc = await api<Location>('/api/locations', { method: 'POST', body: { eventId: event.id, name, type: 'hall' } })
        hallIds.set(key, loc.id)
      }
      // A typed "new" hall name that already exists reuses that hall.
      const fallbackHall = defaultHall === NEW_HALL
        ? hallIds.get(normHall(newHallName)) ?? halls.find(h => normHall(h.name) === normHall(newHallName))?.id
        : defaultHall
      // 2. Booths, one at a time (SQLite is happiest with sequential writes; 35–500 rows is quick).
      for (const p of willAdd) {
        const locationId = p.hallId ?? (p.hallName ? hallIds.get(normHall(p.hallName)) : undefined) ?? fallbackHall
        try {
          if (!locationId) throw new Error('no hall')
          const b = await api<Booth>('/api/booths', {
            method: 'POST',
            body: { locationId, name: p.name, boothNr: p.boothNr || null, website: p.website || null },
          })
          // The create endpoint has no tags field; set them right after.
          if (p.tags.length) await api(`/api/booths/${b.id}`, { method: 'PUT', body: { tags: p.tags } }).catch(() => {})
        } catch {
          failed++
        }
        done++
        setProgress({ done, total, failed })
      }
      await fetchEvent(event.id)
      if (failed) toast.error(t('extras.importPartial', { n: done - failed, failed }))
      else toast.success(t('extras.importDone', { n: done }))
      onOpenChange(false)
      reset()
    } catch (err) {
      toast.error(errorMessage(err))
      await fetchEvent(event.id).catch(() => {})
    } finally {
      setCommitting(false)
    }
  }

  const fieldLabel = (f: ArtistField) => t(`extras.field_${f}`)
  const shown = plan.map((p, i) => ({ p, i })).filter(({ p }) => filter === 'all' || p.status === filter)

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!committing) { onOpenChange(o); if (!o) reset() } }}>
      <DialogContent className={cn(sheetDialogClass, 'grid-cols-[minmax(0,1fr)] gap-0 p-0 sm:max-w-2xl')}>
        <DialogHeader className="border-b border-border-soft px-5 py-4 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Users className="size-4 text-conv" />{t('extras.importTitle')}
          </DialogTitle>
          <DialogDescription className="text-xs">{t('extras.importDesc', { name: event.name })}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 px-5 py-4">
          {!sheet ? (
            <>
              <button
                type="button"
                disabled={parsing}
                onClick={() => fileRef.current?.click()}
                className="flex w-full flex-col items-center rounded-2xl border-[1.5px] border-dashed border-conv/40 bg-surface-2 px-4 py-9 text-center transition-colors hover:border-conv hover:bg-conv/5"
              >
                <span className="mb-3 flex size-12 items-center justify-center rounded-xl bg-conv/12">
                  {parsing ? <Loader2 className="size-5 animate-spin text-conv" /> : <FileSpreadsheet className="size-5 text-conv" />}
                </span>
                <span className="text-sm font-semibold">{parsing ? t('import.parsing') : t('import.chooseFile')}</span>
                <span className="mono mt-1 text-xs text-faint">{t('import.formats')}</span>
              </button>
              <p className="text-xs leading-relaxed text-faint">{t('extras.importHint')}</p>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-border-soft bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                <FileSpreadsheet className="size-4 shrink-0 text-bought" />
                <span className="min-w-0 flex-1 truncate">{fileName}{sheet.sheetName ? ` · ${sheet.sheetName}` : ''}</span>
                <span className="mono shrink-0">{t('extras.nRows', { n: sheet.rows.length })}</span>
                <Button variant="ghost" size="sm" className="h-8 text-conv hover:text-conv" disabled={committing} onClick={() => fileRef.current?.click()}>{t('import.otherFile')}</Button>
              </div>

              {/* Column mapping */}
              <section>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-faint">{t('extras.columns')}</span>
                  {sheet.headerRow < 0 && <span className="text-[11px] text-planned">{t('extras.noHeader')}</span>}
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {sheet.headers.map((h, i) => (
                    <label key={i} className={cn('flex min-w-0 items-center gap-2 rounded-xl border px-3 py-1.5', fields[i] === 'ignore' ? 'border-border-soft' : 'border-conv/40 bg-conv/5')}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold">{h}</span>
                        <span className="block truncate text-[11px] text-faint">{sample(i) || '—'}</span>
                      </span>
                      <select
                        value={fields[i] ?? 'ignore'}
                        onChange={e => { setFields(f => setField(f, i, e.target.value as ArtistField)); setExcluded(new Set()) }}
                        disabled={committing}
                        aria-label={t('extras.columnFor', { name: h })}
                        className="h-9 w-[7.5rem] shrink-0 rounded-md border border-input bg-card px-1.5 text-xs outline-none focus:border-conv"
                      >
                        {ARTIST_FIELDS.map(f => <option key={f} value={f} className="bg-popover">{fieldLabel(f)}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {!hasNameOrBooth && <p className="mt-2 text-xs text-must">{t('extras.needNameColumn')}</p>}
              </section>

              {/* Default hall */}
              {needsDefaultHall && (
                <section className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <FieldLabel>{t('extras.defaultHall')}</FieldLabel>
                    <select
                      value={defaultHall}
                      onChange={e => setDefaultHall(e.target.value)}
                      disabled={committing}
                      className="h-10 w-full rounded-md border border-input bg-card px-2 text-sm outline-none focus:border-conv"
                    >
                      {halls.map(h => <option key={h.id} value={h.id} className="bg-popover">{h.name}</option>)}
                      <option value={NEW_HALL} className="bg-popover">{t('extras.newHall')}</option>
                    </select>
                  </div>
                  {defaultHall === NEW_HALL && (
                    <div>
                      <FieldLabel>{t('extras.newHallName')}</FieldLabel>
                      <Input value={newHallName} onChange={e => setNewHallName(e.target.value)} className="h-10" disabled={committing} />
                    </div>
                  )}
                </section>
              )}

              {/* Preview */}
              <section>
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {(['all', 'add', 'skip'] as const).map(f => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      aria-pressed={filter === f}
                      className={cn(
                        'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold',
                        filter === f
                          ? f === 'add' ? 'border-bought/60 bg-bought/15 text-bought' : f === 'skip' ? 'border-border bg-muted text-foreground' : 'border-conv/60 bg-conv/15 text-conv'
                          : 'border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t(`extras.filter_${f}`)}
                      <span className="mono">{f === 'all' ? plan.length : f === 'add' ? plan.length - skipCount : skipCount}</span>
                    </button>
                  ))}
                  {newHalls.size > 0 && (
                    <span className="ml-auto text-xs text-muted-foreground">{t('extras.newHallsCount', { n: newHalls.size, names: [...newHalls.values()].join(', ') })}</span>
                  )}
                </div>
                <div className="max-h-[40dvh] divide-y divide-border-soft overflow-y-auto rounded-xl border border-border">
                  {shown.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t('extras.nothingHere')}</p>}
                  {shown.map(({ p, i }) => {
                    const add = p.status === 'add'
                    const on = add && !excluded.has(i)
                    const hallLabel = p.hallId ? halls.find(h => h.id === p.hallId)?.name : p.hallName
                    return (
                      <div key={i} className={cn('flex items-center gap-2.5 px-3 py-2', !on && 'opacity-60')}>
                        {add ? (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            aria-label={p.name}
                            disabled={committing}
                            onClick={() => setExcluded(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })}
                            className="-m-2 flex size-10 shrink-0 items-center justify-center"
                          >
                            <span className={cn('flex size-[18px] items-center justify-center rounded-[5px]', on ? 'bg-conv text-on-accent' : 'border-2 border-border')}>
                              {on && <Check className="size-3" strokeWidth={3} />}
                            </span>
                          </button>
                        ) : <span className="size-6 shrink-0" />}
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-sm font-medium">{p.name}</span>
                            {p.website && (
                              <a href={p.website} target="_blank" rel="noopener noreferrer" className="shrink-0 text-faint hover:text-conv" aria-label={p.website}>
                                <ExternalLink className="size-3.5" />
                              </a>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {p.boothNr && <span className="mono rounded bg-muted px-1 text-foreground">{p.boothNr}</span>}
                            {hallLabel && <span className={cn(p.hallId === null && 'text-conv')}>{hallLabel}{p.hallId === null && ` · ${t('extras.newBadge')}`}</span>}
                            {p.tags.slice(0, 4).map(tag => <span key={tag} className="rounded bg-surface-2 px-1">{tag}</span>)}
                            {p.tags.length > 4 && <span className="text-faint">+{p.tags.length - 4}</span>}
                            {!add && (
                              <span className="text-faint">
                                {p.reason === 'file' ? t('extras.skipFile') : t(p.reason === 'booth' ? 'extras.skipBooth' : 'extras.skipName', { name: p.match ?? '' })}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase', add ? 'bg-bought/15 text-bought' : 'bg-muted text-faint')}>
                          {add ? t('import.addFlag') : t('import.skip')}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>
            </>
          )}
          {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}
          <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={onFile} />
        </div>

        <DialogFooter className="flex-row items-center justify-end gap-2 border-t border-border-soft px-5 py-3.5">
          {progress && (
            <span className="mono mr-auto text-xs text-muted-foreground" aria-live="polite">
              {progress.done}/{progress.total}{progress.failed > 0 && <span className="text-must"> · {progress.failed}✕</span>}
            </span>
          )}
          <Button variant="ghost" className="h-10" disabled={committing} onClick={() => { onOpenChange(false); reset() }}>{t('common.cancel')}</Button>
          {sheet && (
            <Button
              className="h-10 font-bold grad-conv"
              disabled={committing || !willAdd.length || !hasNameOrBooth || (needsDefaultHall && defaultHall === NEW_HALL && !newHallName.trim())}
              onClick={commit}
            >
              {committing && <Loader2 className="animate-spin" />}
              {t('extras.importButton', { n: willAdd.length })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
