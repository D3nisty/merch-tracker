'use client'

// Single add/edit surface for one itinerary item. Reused by the timetable,
// calendar, today view and the city planner.
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, Clock, Loader2, Paperclip, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Event, type ItineraryItem, type ItineraryKind } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { CurrencySelect, FieldLabel, sheetDialogClass } from '@/components/booth/shared'
import { KINDS, PersonDot, isImagePath, itemAttachments, kindLabelKey, kindMeta, shortName, travelCities } from './itinerary-shared'

interface PendingAssignee { personId: string | null; name: string; color: string | null }

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  event: Event
  /** Edit this item; omit to create. */
  item?: ItineraryItem | null
  /** Pre-select / lock the city when opened from a city. */
  locationId?: string | null
  defaultDate?: string | null
  defaultKind?: ItineraryKind
  /** Pre-fill the (departure) time, e.g. from a calendar slot click. */
  defaultTime?: string | null
}

const EMPTY = {
  locationId: '', kind: 'activity' as ItineraryKind, title: '', date: '', time: '', endTime: '',
  fromLoc: '', toLoc: '', price: '', currency: 'EUR', url: '', notes: '',
}

export function ItineraryItemDialog({ open, onOpenChange, event, item, locationId, defaultDate, defaultKind, defaultTime }: Props) {
  const { t } = useT()
  const store = useEventsStore.getState
  const persons = usePersonsStore((s) => s.persons)
  const isEdit = !!item
  // Live copy from the store so attachment / assignee changes show instantly.
  const live = useEventsStore((s) => {
    if (!item) return null
    for (const l of s.currentEvent?.locations ?? []) {
      const f = l.itinerary?.find((i) => i.id === item.id)
      if (f) return f
    }
    return null
  }) ?? item ?? null

  const cities = travelCities(event)
  const cityLocked = isEdit || !!locationId

  const [form, setForm] = useState(EMPTY)
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [pendingPeople, setPendingPeople] = useState<PendingAssignee[]>([])
  const [manualName, setManualName] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setForm((f) => ({ ...f, [k]: v }))

  // Seed the form every time the dialog opens.
  useEffect(() => {
    if (!open) return
    if (item) {
      setForm({
        locationId: item.locationId, kind: item.kind, title: item.title,
        date: item.date ?? '', time: item.time ?? '', endTime: item.endTime ?? '',
        fromLoc: item.fromLoc ?? '', toLoc: item.toLoc ?? '',
        price: item.price != null ? String(item.price) : '', currency: item.currency || 'EUR',
        url: item.url ?? '', notes: item.notes ?? '',
      })
    } else {
      setForm({
        ...EMPTY,
        locationId: locationId ?? cities[0]?.id ?? '',
        kind: defaultKind ?? 'activity',
        date: defaultDate ?? '',
        time: defaultTime ?? '',
      })
    }
    setPendingFiles([])
    setPendingPeople([])
    setManualName('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.id])

  // People pickable from the trip: explicit participants, else every known person.
  const assignees = isEdit ? (live?.assignees ?? []) : pendingPeople.map((p, i) => ({ id: `p${i}`, ...p }))
  const taken = new Set(assignees.map((a) => a.personId).filter(Boolean))
  const people = (event.participants?.length ? event.participants : persons).filter((p) => !taken.has(p.id))

  const transport = form.kind === 'transport'
  const showPrice = form.kind !== 'transport' && form.kind !== 'note'
  const canSubmit = !!form.locationId && (transport ? !!(form.title.trim() || form.fromLoc.trim() || form.toLoc.trim()) : !!form.title.trim())

  function patch() {
    const price = showPrice && form.price.trim() !== '' ? Number(form.price.replace(',', '.')) : null
    return {
      kind: form.kind,
      title: form.title.trim() || (transport ? `${form.fromLoc.trim() || '?'} → ${form.toLoc.trim() || '?'}` : ''),
      date: form.date || null,
      time: form.time || null,
      endTime: transport ? (form.endTime || null) : null,
      fromLoc: transport ? (form.fromLoc.trim() || null) : null,
      toLoc: transport ? (form.toLoc.trim() || null) : null,
      price: price != null && Number.isFinite(price) ? price : null,
      currency: form.currency || 'EUR',
      url: form.url.trim() || null,
      notes: form.notes.trim() || null,
    }
  }

  async function save() {
    if (!canSubmit || saving) return
    setSaving(true)
    try {
      if (item) {
        await store().updateItineraryItem(item.id, patch())
      } else {
        const created = await store().createItineraryItem({ locationId: form.locationId, ...patch() })
        if (pendingFiles.length) await store().uploadItineraryAttachments(created.id, pendingFiles)
        for (const a of pendingPeople) {
          await store().addItineraryPerson(created.id, a.personId ? { personId: a.personId } : { name: a.name })
        }
      }
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function addPerson(p: { id: string; name: string; color: string | null }) {
    if (item) {
      try { await store().addItineraryPerson(item.id, { personId: p.id }) } catch (e) { toast.error(errorMessage(e)) }
    } else {
      setPendingPeople((l) => [...l, { personId: p.id, name: p.name, color: p.color }])
    }
  }
  async function addManual() {
    const n = manualName.trim()
    if (!n) return
    setManualName('')
    if (item) {
      try { await store().addItineraryPerson(item.id, { name: n }) } catch (e) { toast.error(errorMessage(e)) }
    } else {
      setPendingPeople((l) => [...l, { personId: null, name: n, color: null }])
    }
  }
  async function removePerson(id: string) {
    if (item) {
      try { await store().removeItineraryPerson(item.id, id) } catch (e) { toast.error(errorMessage(e)) }
    } else {
      const idx = Number(id.slice(1))
      setPendingPeople((l) => l.filter((_, i) => i !== idx))
    }
  }

  async function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    if (item) {
      setUploading(true)
      try { await store().uploadItineraryAttachments(item.id, files) } catch (err) { toast.error(errorMessage(err)) } finally { setUploading(false) }
    } else {
      setPendingFiles((l) => [...l, ...files])
    }
  }

  const attachments = live ? itemAttachments(live) : []
  const fieldCls = 'h-10 max-sm:h-11'

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o) }}>
        <DialogContent className={cn(sheetDialogClass, 'grid-cols-[minmax(0,1fr)] gap-0 p-0 sm:max-w-lg')}>
          <DialogHeader className="border-b border-border-soft px-5 py-4 text-left">
            <DialogTitle className="flex items-center gap-2 text-base">
              <CalendarDays className="size-4 text-sky" />
              {isEdit ? t('itemModal.editTitle') : t('itemModal.addTitle')}
            </DialogTitle>
            <DialogDescription className="sr-only">{isEdit ? t('itemModal.editTitle') : t('itemModal.addTitle')}</DialogDescription>
          </DialogHeader>

          <form
            id="itinerary-item-form"
            className="space-y-4 px-5 py-4"
            onSubmit={(e) => { e.preventDefault(); void save() }}
          >
            {/* kind */}
            <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-0.5 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
              {KINDS.map((k) => {
                const m = kindMeta(k)
                const Icon = m.icon
                const active = form.kind === k
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    onClick={() => set('kind', k)}
                    className={cn(
                      'flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors max-sm:h-10',
                      active ? 'border-sky bg-sky/12 text-foreground' : 'border-border text-muted-foreground hover:border-sky/50 hover:text-foreground',
                    )}
                  >
                    <Icon className={cn('size-3.5', active ? m.text : '')} />{t(kindLabelKey(k))}
                  </button>
                )
              })}
            </div>

            {/* city */}
            <div>
              <FieldLabel>{t('itemModal.city')}</FieldLabel>
              <Select value={form.locationId} onValueChange={(v) => set('locationId', v)} disabled={cityLocked}>
                <SelectTrigger className={cn('w-full', fieldCls)}><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>
                  {cities.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {/* title */}
            <Input
              autoFocus={!isEdit}
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder={transport ? t('planner.transportModePlaceholder') : t('planner.titlePlaceholder')}
              className={cn(fieldCls, 'text-sm font-medium')}
            />

            {/* transport from → to */}
            {transport && (
              <div className="flex items-center gap-2">
                <Input value={form.fromLoc} onChange={(e) => set('fromLoc', e.target.value)} placeholder={t('planner.from')} className={cn(fieldCls, 'min-w-0 flex-1')} />
                <ArrowRight className="size-4 shrink-0 text-conv" />
                <Input value={form.toLoc} onChange={(e) => set('toLoc', e.target.value)} placeholder={t('planner.to')} className={cn(fieldCls, 'min-w-0 flex-1')} />
              </div>
            )}

            {/* date / time / arrival */}
            <div className={cn('grid gap-3', transport ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2')}>
              <div className={cn(transport && 'col-span-2 sm:col-span-1')}>
                <FieldLabel>{t('itemModal.date')}</FieldLabel>
                <Input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} className={fieldCls} />
              </div>
              <div>
                <FieldLabel className="flex items-center gap-1"><Clock className="size-3" />{transport ? t('planner.depart') : t('itemModal.time')}</FieldLabel>
                <Input type="time" value={form.time} onChange={(e) => set('time', e.target.value)} className={cn(fieldCls, 'mono')} />
              </div>
              {transport && (
                <div>
                  <FieldLabel className="flex items-center gap-1"><Clock className="size-3" />{t('planner.arrive')}</FieldLabel>
                  <Input type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} className={cn(fieldCls, 'mono')} />
                </div>
              )}
            </div>

            {/* price + currency */}
            {showPrice && (
              <div className="grid grid-cols-[1fr_8rem] gap-3">
                <div>
                  <FieldLabel>{t('itemModal.price')}</FieldLabel>
                  <Input inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} placeholder="0" className={cn(fieldCls, 'mono')} />
                </div>
                <div>
                  <FieldLabel>{t('itemModal.currency')}</FieldLabel>
                  <CurrencySelect value={form.currency} onChange={(v) => set('currency', v)} className={fieldCls} ariaLabel={t('itemModal.currency')} />
                </div>
              </div>
            )}

            <Input type="url" value={form.url} onChange={(e) => set('url', e.target.value)} placeholder={t('planner.urlPlaceholder')} className={fieldCls} />
            <Textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder={t('itemModal.notes')} rows={2} className="resize-none" />

            {/* who's involved */}
            <div className="rounded-xl border border-border-soft bg-surface-2 p-3">
              <FieldLabel>{t('itemModal.people')}</FieldLabel>
              {assignees.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {assignees.map((a) => (
                    <span key={a.id} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card pl-1.5 pr-1 text-xs">
                      <PersonDot name={a.name} color={a.color} />
                      {a.name}
                      <button type="button" aria-label={t('common.delete')} onClick={() => removePerson(a.id)} className="flex size-6 items-center justify-center rounded-full text-faint hover:text-must">
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {people.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {people.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addPerson(p)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border pl-1.5 pr-2.5 text-xs text-muted-foreground transition-colors hover:border-sky hover:text-foreground max-sm:h-9"
                    >
                      <PersonDot name={p.name} color={p.color} />{p.name}<Plus className="size-3" />
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <Input
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addManual() } }}
                  placeholder={t('itemModal.manualName')}
                  className="h-9 min-w-0 flex-1 bg-card text-xs max-sm:h-10"
                />
                <Button type="button" variant="outline" size="sm" className="h-9 max-sm:h-10" disabled={!manualName.trim()} onClick={addManual}>{t('common.add')}</Button>
              </div>
            </div>

            {/* attachments */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <FieldLabel className="mb-0">{t('itemModal.attachments')}</FieldLabel>
                <Button type="button" variant="ghost" size="sm" className="h-8 text-sky hover:text-sky" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}{t('itemModal.addFiles')}
                </Button>
              </div>
              {attachments.length || pendingFiles.length ? (
                <div className="flex flex-wrap items-center gap-2">
                  {attachments.map((a) => (
                    <span key={a.id} className="group/att relative">
                      <a href={a.path} target="_blank" rel="noopener noreferrer" title={a.name} className="block">
                        {isImagePath(a.path)
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={a.path} alt={a.name} className="size-14 rounded-lg border border-border object-cover" />
                          : <span className="inline-flex h-9 items-center rounded-lg border border-border px-2.5 text-[11px] text-bought">{shortName(a.name)}</span>}
                      </a>
                      {item && !a.id.startsWith('legacy-') && (
                        <button
                          type="button"
                          aria-label={t('common.delete')}
                          onClick={async () => { try { await store().deleteItineraryAttachment(item.id, a.id) } catch (e) { toast.error(errorMessage(e)) } }}
                          className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-must text-white shadow sm:opacity-0 sm:group-hover/att:opacity-100"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {pendingFiles.map((f, i) => (
                    <span key={`${f.name}-${i}`} className="relative inline-flex h-9 items-center gap-1 rounded-lg border border-dashed border-sky/60 px-2.5 text-[11px] text-sky" title={f.name}>
                      <Clock className="size-3" />{shortName(f.name)}
                      <button
                        type="button"
                        aria-label={t('common.delete')}
                        onClick={() => setPendingFiles((l) => l.filter((_, idx) => idx !== i))}
                        className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-must text-white shadow"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11.5px] text-faint">{t('itemModal.noFiles')}</p>
              )}
              <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={onFiles} />
            </div>
          </form>

          <DialogFooter className="flex-row items-center gap-2 border-t border-border-soft px-5 py-3.5 sm:justify-between">
            {isEdit ? (
              <Button type="button" variant="ghost" size="icon" className="size-10 text-must hover:bg-must/10 hover:text-must" aria-label={t('common.delete')} onClick={() => setConfirmDelete(true)}>
                <Trash2 />
              </Button>
            ) : <span />}
            <div className="flex flex-1 justify-end gap-2">
              <Button type="button" variant="ghost" className="h-10" onClick={() => onOpenChange(false)} disabled={saving}>{t('common.cancel')}</Button>
              <Button type="submit" form="itinerary-item-form" className="h-10 min-w-24 font-bold grad-primary" disabled={!canSubmit || saving}>
                {saving && <Loader2 className="animate-spin" />}{t('common.save')}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {item && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t('itemModal.deleteTitle')}
          description={item.title}
          onConfirm={async () => {
            try {
              await store().deleteItineraryItem(item.id)
              onOpenChange(false)
            } catch (e) { toast.error(errorMessage(e)) }
          }}
        />
      )}
    </>
  )
}
