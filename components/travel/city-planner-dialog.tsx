'use client'

// Per-city planner: logistics, day-grouped itinerary, shopping wishlist and
// a city budget (booth products for the active person + wishlist items).
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, BedDouble, CalendarDays, ExternalLink, Loader2, Paperclip, Pencil, Plus, ShoppingBag, Trash2, TrainFront, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT, type Locale } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useAuth } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useEvents, useEventsStore, type Event, type ItineraryItem, type ItineraryKind, type Location } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { formatCostMap, sheetDialogClass, subtractMap } from '@/components/booth/shared'
import { ItineraryItemDialog } from './itinerary-item-dialog'
import { AssigneeChips, AttachmentStrip, DoneCheck, fmtDate, kindMeta } from './itinerary-shared'

function addInto(target: Record<string, number>, src: Record<string, number>) {
  for (const [k, v] of Object.entries(src)) target[k] = (target[k] ?? 0) + v
}

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex min-h-9 items-center justify-between gap-2">
      <h4 className="text-[11px] font-bold uppercase tracking-[0.08em] text-faint">{children}</h4>
      {action}
    </div>
  )
}

export function CityPlannerDialog({ open, onOpenChange, event, location }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  event: Event
  location: Location
}) {
  const { t, locale } = useT()
  const store = useEvents()
  const { user } = useAuth()
  const currentPersonId = usePersonsStore((s) => s.currentPersonId)
  // Live location from the store (the prop can be a stale snapshot).
  const loc = useEventsStore((s) => s.currentEvent?.locations?.find((l) => l.id === location.id)) ?? location
  const canEdit = !!event.canEdit

  // ── logistics ──
  const [transport, setTransport] = useState('')
  const [accommodation, setAccommodation] = useState('')
  useEffect(() => {
    if (!open) return
    setTransport(loc.transport ?? '')
    setAccommodation(loc.accommodation ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loc.id])
  async function saveLogistics() {
    if (!canEdit) return
    const tr = transport.trim() || null
    const ac = accommodation.trim() || null
    if (tr === (loc.transport ?? null) && ac === (loc.accommodation ?? null)) return
    try { await store.updateLocation(loc.id, { transport: tr, accommodation: ac }) } catch (e) { toast.error(errorMessage(e)) }
  }

  // ── itinerary (non-shopping) by day + wishlist ──
  const items = loc.itinerary ?? []
  const groups = (() => {
    const map = new Map<string, ItineraryItem[]>()
    for (const it of items) {
      if (it.kind === 'shopping') continue
      const k = it.date || ''
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(it)
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0] < b[0] ? -1 : 1))
      .map(([date, list]) => ({ date, items: [...list].sort((x, y) => (x.time || '').localeCompare(y.time || '') || x.sortOrder - y.sortOrder) }))
  })()
  const wishlist = items.filter((i) => i.kind === 'shopping')

  // ── budget: shop products for the active person + wishlist ──
  const pid = currentPersonId ?? event.viewerPersonId ?? user?.personId ?? null
  const planned: Record<string, number> = {}
  const spent: Record<string, number> = {}
  for (const b of loc.booths ?? []) {
    addInto(planned, store.getBoothPlannedByCurrency(b.id, pid))
    addInto(spent, subtractMap(store.getBoothPaidByCurrency(b.id, pid), store.getBoothSavingsByCurrency(b.id, pid)))
  }
  for (const w of wishlist) {
    if (w.price == null) continue
    const cur = w.currency || 'EUR'
    const target = w.done ? spent : planned
    target[cur] = (target[cur] ?? 0) + w.price
  }
  const plannedLabel = formatCostMap(planned, locale)
  const spentLabel = formatCostMap(spent, locale)

  // ── dialogs ──
  const [dlg, setDlg] = useState<{ open: boolean; item: ItineraryItem | null; kind: ItineraryKind }>({ open: false, item: null, kind: 'activity' })
  const [deleting, setDeleting] = useState<ItineraryItem | null>(null)
  const attachRef = useRef<HTMLInputElement>(null)
  const [attachTarget, setAttachTarget] = useState<string | null>(null)
  const [uploadingId, setUploadingId] = useState<string | null>(null)

  async function toggleDone(it: ItineraryItem) {
    if (!canEdit) return
    try { await store.updateItineraryItem(it.id, { done: !it.done }) } catch (e) { toast.error(errorMessage(e)) }
  }
  async function onAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    const id = attachTarget
    setAttachTarget(null)
    if (!files.length || !id) return
    setUploadingId(id)
    try { await store.uploadItineraryAttachments(id, files) } catch (err) { toast.error(errorMessage(err)) } finally { setUploadingId(null) }
  }

  const rowActions = (it: ItineraryItem, attach: boolean) => canEdit && (
    <div className="flex shrink-0 items-center">
      <IconBtn label={t('common.edit')} onClick={() => setDlg({ open: true, item: it, kind: it.kind })}><Pencil /></IconBtn>
      {attach && (
        <IconBtn label={t('planner.attach')} onClick={() => { setAttachTarget(it.id); attachRef.current?.click() }}>
          {uploadingId === it.id ? <Loader2 className="animate-spin" /> : <Paperclip />}
        </IconBtn>
      )}
      <IconBtn label={t('common.delete')} danger onClick={() => setDeleting(it)}><Trash2 /></IconBtn>
    </div>
  )

  const range = loc.dateFrom
    ? `${fmtDate(loc.dateFrom, locale, { weekday: 'short', day: 'numeric', month: 'short' })}${loc.dateTo && loc.dateTo !== loc.dateFrom ? ` – ${fmtDate(loc.dateTo, locale, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}`
    : null

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className={cn(sheetDialogClass, 'grid-cols-[minmax(0,1fr)] gap-0 p-0 sm:max-w-2xl')}>
          <DialogHeader className="relative overflow-hidden border-b border-border-soft px-5 py-4 text-left cover-travel">
            <DialogTitle className="flex items-center gap-2 pr-8 text-lg text-white">
              <CalendarDays className="size-4 shrink-0 text-sky" /><span className="truncate">{loc.name}</span>
            </DialogTitle>
            <DialogDescription className={cn('text-xs text-white/65', !range && 'sr-only')}>{range ?? t('planner.title')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-6 px-5 py-5">
            {/* logistics */}
            <section>
              <SectionTitle>{t('planner.logistics')}</SectionTitle>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><TrainFront className="size-3.5 text-conv" />{t('planner.transport')}</span>
                  <Input value={transport} disabled={!canEdit} onChange={(e) => setTransport(e.target.value)} onBlur={saveLogistics} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder={t('planner.transportPlaceholder')} className="h-10 max-sm:h-11" />
                </label>
                <label className="block">
                  <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><BedDouble className="size-3.5 text-sky" />{t('planner.accommodation')}</span>
                  <Input value={accommodation} disabled={!canEdit} onChange={(e) => setAccommodation(e.target.value)} onBlur={saveLogistics} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder={t('planner.accommodationPlaceholder')} className="h-10 max-sm:h-11" />
                </label>
              </div>
            </section>

            {/* budget */}
            {(plannedLabel || spentLabel) && (
              <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border-soft bg-surface-2 px-4 py-3">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-faint"><Wallet className="size-3.5" />{t('planner.budget')}</div>
                <div className="ml-auto flex items-center gap-5">
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-faint">{t('planner.planned')}</div>
                    <div className="mono text-sm font-semibold text-planned">{plannedLabel ?? '—'}</div>
                  </div>
                  <div className="h-7 w-px bg-border" />
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-faint">{t('planner.spent')}</div>
                    <div className="mono text-sm font-semibold text-bought">{spentLabel ?? '—'}</div>
                  </div>
                </div>
              </section>
            )}

            {/* itinerary */}
            <section>
              <SectionTitle action={canEdit && (
                <Button variant="ghost" size="sm" className="h-9 text-sky hover:text-sky" onClick={() => setDlg({ open: true, item: null, kind: 'activity' })}>
                  <Plus />{t('planner.addItem')}
                </Button>
              )}>
                {t('planner.itinerary')}
              </SectionTitle>
              {groups.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-xs text-faint">{t('planner.emptyItinerary')}</p>
              ) : (
                <div className="space-y-4">
                  {groups.map((g) => (
                    <div key={g.date || 'anytime'}>
                      <div className="mb-1.5 text-xs font-semibold text-sky">
                        {g.date ? fmtDate(g.date, locale, { weekday: 'short', day: 'numeric', month: 'short' }) : t('planner.anytime')}
                      </div>
                      <div className="divide-y divide-border-soft rounded-xl border border-border">
                        {g.items.map((it) => (
                          <PlannerRow key={it.id} it={it} locale={locale} t={t} canEdit={canEdit} onToggle={() => toggleDone(it)} actions={rowActions(it, true)}
                            onRemoveAttachment={canEdit ? async (a) => { try { await store.deleteItineraryAttachment(it.id, a.id) } catch (e) { toast.error(errorMessage(e)) } } : undefined}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* wishlist */}
            <section>
              <SectionTitle action={canEdit && (
                <Button variant="ghost" size="sm" className="h-9 text-bought hover:text-bought" onClick={() => setDlg({ open: true, item: null, kind: 'shopping' })}>
                  <Plus />{t('planner.addWish')}
                </Button>
              )}>
                {t('planner.wishlist')}
              </SectionTitle>
              {wishlist.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-xs text-faint">{t('planner.emptyWishlist')}</p>
              ) : (
                <div className="divide-y divide-border-soft rounded-xl border border-border">
                  {wishlist.map((w) => (
                    <div key={w.id} className="flex items-center gap-3 px-3 py-2.5">
                      <DoneCheck done={w.done} disabled={!canEdit} onToggle={() => toggleDone(w)} label={w.title} />
                      <ShoppingBag className="size-4 shrink-0 text-bought" />
                      <div className="min-w-0 flex-1">
                        <div className={cn('truncate text-sm', w.done && 'text-muted-foreground line-through')}>{w.title}</div>
                        {w.notes && <div className="truncate text-xs text-faint">{w.notes}</div>}
                      </div>
                      {w.url && (
                        <a href={w.url} target="_blank" rel="noopener noreferrer" aria-label={t('planner.openLink')} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-faint hover:text-sky">
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      {w.price != null && (
                        <span className={cn('mono shrink-0 text-xs font-semibold', w.done ? 'text-bought' : 'text-planned')}>{formatMoney(w.price, w.currency || 'EUR', locale)}</span>
                      )}
                      {rowActions(w, false)}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <input ref={attachRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={onAttach} />
        </DialogContent>
      </Dialog>

      <ItineraryItemDialog
        open={dlg.open}
        onOpenChange={(o) => setDlg((d) => ({ ...d, open: o }))}
        event={event}
        item={dlg.item}
        locationId={loc.id}
        defaultDate={loc.dateFrom}
        defaultKind={dlg.kind}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => { if (!o) setDeleting(null) }}
        title={t('itemModal.deleteTitle')}
        description={deleting?.title}
        onConfirm={async () => {
          if (!deleting) return
          try { await store.deleteItineraryItem(deleting.id) } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </>
  )
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn('flex size-9 items-center justify-center rounded-lg text-faint transition-colors max-sm:size-10 [&_svg]:size-4', danger ? 'hover:bg-must/10 hover:text-must' : 'hover:bg-sky/10 hover:text-sky')}
    >
      {children}
    </button>
  )
}

function PlannerRow({ it, locale, t, canEdit, onToggle, actions, onRemoveAttachment }: {
  it: ItineraryItem
  locale: Locale
  t: (k: string) => string
  canEdit: boolean
  onToggle: () => void
  actions: React.ReactNode
  onRemoveAttachment?: (a: { id: string }) => void
}) {
  const m = kindMeta(it.kind)
  const Icon = m.icon
  return (
    <div className="flex items-start gap-3 px-3 py-2.5">
      <div className="pt-0.5"><DoneCheck done={it.done} disabled={!canEdit} onToggle={onToggle} label={it.title} /></div>
      <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg', m.chip)}><Icon className={cn('size-3.5', m.text)} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {it.time && <span className="mono text-[11px] text-faint">{it.time}{it.kind === 'transport' && it.endTime && `–${it.endTime}`}</span>}
          <span className={cn('text-sm', it.done && 'text-muted-foreground line-through')}>{it.title}</span>
          {it.price != null && <span className="mono text-[11px] text-planned">{formatMoney(it.price, it.currency || 'EUR', locale)}</span>}
        </div>
        {it.kind === 'transport' && (it.fromLoc || it.toLoc) && (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-conv">{it.fromLoc || '?'}<ArrowRight className="size-3" />{it.toLoc || '?'}</div>
        )}
        {it.notes && <p className="mt-0.5 whitespace-pre-line text-xs text-faint">{it.notes}</p>}
        <AssigneeChips assignees={it.assignees} className="mt-1.5" />
        <AttachmentStrip item={it} openTicketLabel={t('planner.openTicket')} openLinkLabel={t('planner.openLink')} onRemove={onRemoveAttachment} className="mt-1.5" />
      </div>
      {actions}
    </div>
  )
}
