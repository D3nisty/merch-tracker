'use client'

import { useMemo, useState } from 'react'
import {
  Box, Check, Loader2, MapPin, Maximize2, Minimize2, Minus, MoreHorizontal, Pencil, Plus, ReceiptText,
  Search, Split, Trash2, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useAuth } from '@/stores/auth'
import { useCurrency } from '@/stores/currency'
import { personColorClass } from '@/lib/person-color'
import type { Person } from '@/stores/persons'
import {
  productReceiptId, useEvents, type Event, type Location, type LocationReceipt, type LocationReceiptItem, type Product,
} from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PriceConverted } from '@/components/common/price-converted'
import { CurrencySelect } from '@/components/booth/shared'
import { ImageStage } from '@/components/catalog/image-stage'
import { mapsUrl } from '@/components/catalog/shared'
import { useMedia } from '@/components/catalog/use-media'
import { formatCurrencyMap, PersonDot, useTripPeople } from './receipt-shared'

const NONE = '__none'

type Claim = { personId: string; quantity: number }
type Entry =
  | { kind: 'product'; id: string; name: string; price: number | null; currency: string; sub: string | null; article: string | null; group: string; split: boolean; claims: Claim[]; product: Product }
  | { kind: 'custom'; id: string; name: string; price: number | null; currency: string; sub: null; article: null; group: string; split: boolean; claims: Claim[]; item: LocationReceiptItem }

export const receiptTitle = (r: LocationReceipt, fallback: string) => r.customName || r.originalName || fallback

/** Flatten every booth product under the city + the receipt's own items, grouped by shop. */
function buildEntries(location: Location, receipt: LocationReceipt, customLabel: string): Entry[] {
  const out: Entry[] = []
  for (const booth of location.booths ?? []) {
    const articleName = new Map<string, string>()
    for (const img of booth.images ?? []) {
      if (img.imageType !== 'article') continue
      const label = img.customName?.trim() || img.originalName?.trim()
      if (label) articleName.set(img.id, label)
    }
    for (const p of booth.products ?? []) {
      out.push({
        kind: 'product', id: p.id, name: p.name, price: p.price, currency: p.currency,
        sub: [p.size, p.category].filter(Boolean).join(' · ') || null,
        article: p.catalogImageId ? articleName.get(p.catalogImageId) ?? null : null,
        group: booth.name, split: !!p.splitAmongMarked,
        claims: (p.marks ?? []).filter((m) => m.isPurchased).map((m) => ({ personId: m.personId, quantity: m.quantity ?? 1 })),
        product: p,
      })
    }
  }
  out.sort((a, b) => a.group.localeCompare(b.group) || (a.article ?? '￿').localeCompare(b.article ?? '￿') || a.name.localeCompare(b.name))
  for (const item of receipt.items ?? []) {
    out.push({
      kind: 'custom', id: item.id, name: item.name, price: item.price, currency: item.currency, sub: null, article: null,
      group: customLabel, split: !!item.splitAmongMarked, claims: item.marks.map((m) => ({ personId: m.personId, quantity: m.quantity })), item,
    })
  }
  return out
}

export function ReceiptViewerDialog({ open, onOpenChange, event, location, receipt, canEdit }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  event: Event
  location: Location
  receipt: LocationReceipt
  canEdit: boolean
}) {
  const { t, locale } = useT()
  const store = useEvents()
  const { isLoggedIn } = useAuth()
  const { people, byId } = useTripPeople(event)
  const isDesktop = useMedia('(min-width: 1024px)')
  const [full, setFull] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [q, setQ] = useState('')

  const viewer = event.viewerPersonId ?? null
  const canMark = isLoggedIn && !!viewer
  const title = receiptTitle(receipt, t('catalog.receipt'))
  const date = receipt.createdAt.slice(0, 10)
  const hasGps = receipt.latitude != null && receipt.longitude != null

  const entries = useMemo(() => buildEntries(location, receipt, t('upload.customGroupLabel')), [location, receipt, t])
  const claimedCount = entries.filter((e) => e.claims.length).length
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((e) => `${e.name} ${e.sub ?? ''} ${e.article ?? ''} ${e.group}`.toLowerCase().includes(needle))
  }, [entries, q])

  const debts = store.perReceiptDebts(receipt, location)
  const primaryId = productReceiptId(location)
  const primary = location.receipts?.find((r) => r.id === primaryId)
  const productsElsewhere = !!receipt.paidByPersonId && !!primary && primary.id !== receipt.id && entries.some((e) => e.kind === 'product')

  async function saveName() {
    try {
      await store.updateLocationReceipt(receipt.id, { customName: nameDraft.trim() || null })
      setRenaming(false)
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function setPayer(v: string) {
    try { await store.updateLocationReceipt(receipt.id, { paidByPersonId: v === NONE ? null : v }) } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => { if (!o) { setFull(false); setRenaming(false) } onOpenChange(o) }}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          className={cn(
            'flex flex-col gap-0 overflow-hidden border-border bg-card p-0',
            // Phones: full screen. Desktop: large two-pane dialog.
            'max-sm:inset-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
            'sm:h-[min(88dvh,900px)] sm:max-w-6xl sm:rounded-2xl',
            full && 'inset-0 h-dvh max-w-none translate-x-0 translate-y-0 rounded-none border-0 sm:h-dvh sm:max-w-none sm:rounded-none',
          )}
        >
          {/* Header */}
          <header className="flex shrink-0 items-center gap-2 border-b border-border-soft px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4">
            <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-bought/15 text-bought sm:flex"><ReceiptText className="size-[18px]" /></span>
            <div className="min-w-0 flex-1">
              {renaming ? (
                <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void saveName() }}>
                  <Input autoFocus value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder={t('upload.receiptNamePlaceholder')} className="h-9" aria-label={t('receipts.rename')} />
                  <Button type="submit" size="icon" className="size-9 shrink-0 bg-bought text-on-accent hover:bg-bought/90" aria-label={t('common.save')}><Check /></Button>
                  <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0" aria-label={t('common.cancel')} onClick={() => setRenaming(false)}><X /></Button>
                </form>
              ) : (
                <>
                  <DialogTitle className="truncate font-display text-[15px] font-bold">{title}</DialogTitle>
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                    <span>{location.name}</span>
                    <span aria-hidden>·</span>
                    <span>{new Date(receipt.createdAt).toLocaleDateString(locale === 'de' ? 'de-DE' : 'en-GB')}</span>
                    <span className="mono rounded-md bg-bought/12 px-1.5 font-bold text-bought">{t('receipts.claimed', { n: claimedCount, total: entries.length })}</span>
                  </div>
                </>
              )}
            </div>
            {!renaming && (
              <div className="flex shrink-0 items-center">
                {hasGps && (
                  <Button asChild variant="ghost" size="icon" className="size-10 text-sky" title={t('upload.openInMaps')}>
                    <a href={mapsUrl(receipt.latitude!, receipt.longitude!)} target="_blank" rel="noopener noreferrer" aria-label={t('upload.openInMaps')}><MapPin /></a>
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="size-10" aria-label={full ? t('picker.exitFullscreen') : t('picker.fullscreen')} onClick={() => setFull((f) => !f)}>
                  {full ? <Minimize2 /> : <Maximize2 />}
                </Button>
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-10" aria-label={t('picker.more')}><MoreHorizontal /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => { setNameDraft(receipt.customName ?? ''); setRenaming(true) }}><Pencil />{t('receipts.rename')}</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}><Trash2 />{t('common.delete')}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Button variant="ghost" size="icon" className="size-10" aria-label={t('common.close')} onClick={() => onOpenChange(false)}><X /></Button>
              </div>
            )}
          </header>

          {/* Body: image | checklist */}
          <div className={cn('flex min-h-0 flex-1 flex-col', !full && 'lg:grid lg:grid-cols-[minmax(0,1fr)_420px]')}>
            <div className={cn('shrink-0 bg-[#05080c]', full ? 'min-h-0 flex-1' : 'h-[34dvh] lg:h-auto lg:min-h-0')}>
              <ImageStage key={receipt.id} src={receipt.path} alt={title} fill wheelZoom={full || isDesktop} className="h-full" />
            </div>

            {!full && (
              <aside className="flex min-h-0 flex-1 flex-col border-t border-border-soft lg:border-l lg:border-t-0">
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {/* Paid by */}
                  <div className="flex flex-wrap items-center gap-2 border-b border-border-soft px-4 py-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-faint">{t('upload.paidBy')}</span>
                    {canEdit ? (
                      <Select value={receipt.paidByPersonId ?? NONE} onValueChange={setPayer}>
                        <SelectTrigger className="h-10 min-w-44 flex-1 sm:h-9 sm:flex-none" aria-label={t('upload.paidBy')}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}><span className="text-muted-foreground">— {t('upload.payerUnset')} —</span></SelectItem>
                          {/* Keep a payer who has since left the participant list selectable. */}
                          {[...people, ...(receipt.paidByPersonId && !people.some((p) => p.id === receipt.paidByPersonId) && byId(receipt.paidByPersonId) ? [byId(receipt.paidByPersonId)!] : [])].map((p) => (
                            <SelectItem key={p.id} value={p.id}><PersonDot person={p} size="xs" />{p.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : receipt.paidByPersonId ? (
                      <span className="flex items-center gap-1.5 text-sm font-semibold"><PersonDot person={byId(receipt.paidByPersonId)} />{byId(receipt.paidByPersonId)?.name ?? '?'}</span>
                    ) : (
                      <span className="text-sm text-muted-foreground">{t('upload.payerUnset')}</span>
                    )}
                  </div>

                  {/* Checklist */}
                  <div className="px-2 pb-3 pt-2">
                    <div className="flex items-center gap-2 px-2 pb-2">
                      <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                        {!canMark ? t('receipts.readOnly') : canEdit ? t('receipts.claimHint') : t('receipts.claimHintSelf')}
                      </p>
                    </div>
                    {entries.length > 8 && (
                      <label className="mx-2 mb-2 flex h-10 items-center gap-2 rounded-lg border border-border px-2.5 focus-within:border-sky">
                        <Search className="size-3.5 text-faint" />
                        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('receipts.searchItems')} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
                      </label>
                    )}
                    {entries.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t('upload.noShopsYet')}</p>}
                    <ul>
                      {visible.map((e, i) => (
                        <li key={e.id}>
                          {(i === 0 || visible[i - 1]!.group !== e.group) && (
                            <div className={cn(
                              'sticky top-0 z-[1] bg-card/95 px-2 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider backdrop-blur',
                              e.kind === 'custom' ? 'text-planned' : 'text-sky',
                            )}>
                              {e.group}
                            </div>
                          )}
                          <EntryRow entry={e} people={people} viewer={viewer} canMark={canMark} canEdit={canEdit} date={date} />
                        </li>
                      ))}
                    </ul>
                    {canEdit && <AddCustomItem receiptId={receipt.id} />}
                  </div>

                  {/* Owe summary */}
                  <OweSummary receipt={receipt} debts={debts} byId={byId} productsElsewhere={productsElsewhere ? receiptTitle(primary!, t('catalog.receipt')) : null} />
                </div>
              </aside>
            )}
          </div>
          <DialogDescription className="sr-only">{t('upload.receiptsCheckAcrossShops')}</DialogDescription>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('receipts.deleteTitle')}
        description={t('receipts.deleteDesc')}
        onConfirm={async () => {
          try {
            await store.deleteLocationReceipt(receipt.id, location.id)
            onOpenChange(false)
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </>
  )
}

// ── One checklist row ──────────────────────────────────────────────────────
function EntryRow({ entry, people, viewer, canMark, canEdit, date }: {
  entry: Entry
  people: Person[]
  viewer: string | null
  canMark: boolean
  canEdit: boolean
  date: string
}) {
  const { t, locale } = useT()
  const store = useEvents()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const claimed = entry.claims.length > 0
  const splitting = entry.split && entry.claims.length > 1

  async function guard(fn: () => Promise<unknown>) {
    setBusy(true)
    try { await fn() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  async function setClaim(personId: string, qty: number) {
    if (entry.kind === 'product') {
      await store.setMark(entry.product.id, qty <= 0 ? { isPurchased: false, personId } : { isPurchased: true, quantity: qty, personId })
    } else {
      await store.setReceiptItemMark(entry.item.id, personId, Math.max(0, qty))
    }
  }

  function toggleSplit() {
    void guard(() => entry.kind === 'product'
      ? store.updateProduct(entry.product.id, { splitAmongMarked: !entry.split })
      : store.updateReceiptItem(entry.item.id, { splitAmongMarked: !entry.split }))
  }

  if (editing && entry.kind === 'custom') {
    return <CustomItemForm item={entry.item} onDone={() => setEditing(false)} />
  }

  return (
    <div className={cn('group/row relative rounded-xl px-2 py-2 transition-colors hover:bg-surface-2', busy && 'opacity-70')}>
      {claimed && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-bought" />}
      <div className="flex items-start gap-2 pl-1">
        <div className="min-w-0 flex-1">
          <div className={cn('text-sm font-medium leading-snug', claimed && 'text-foreground')}>{entry.name}</div>
          {entry.article && (
            <div className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground"><Box className="size-3 shrink-0 text-planned/80" />{entry.article}</div>
          )}
          {entry.sub && <div className="mt-0.5 truncate text-xs text-faint">{entry.sub}</div>}
        </div>
        <div className="shrink-0 text-right">
          {entry.price != null
            ? <div className="mono text-sm">{formatMoney(entry.price, entry.currency, locale)}</div>
            : <div className="text-xs text-faint">{t('receipts.noPrice')}</div>}
          <PriceConverted amount={entry.price} currency={entry.currency} date={date} variant="caption" />
          {splitting && entry.price != null && (
            <div className="mono mt-0.5 text-[11px] text-sky">{t('receipts.splitShare', { n: entry.claims.length })} = {formatMoney(entry.price / entry.claims.length, entry.currency, locale)}</div>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-1 pl-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {people.map((p) => (
            <ClaimChip
              key={p.id}
              person={p}
              claim={entry.claims.find((c) => c.personId === p.id)}
              isViewer={p.id === viewer}
              enabled={canMark && (p.id === viewer || canEdit) && !busy}
              showQty={!splitting}
              onSet={(qty) => guard(() => setClaim(p.id, qty))}
            />
          ))}
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={toggleSplit}
            disabled={busy}
            aria-pressed={entry.split}
            title={entry.split ? t('upload.splitOff') : t('upload.splitOn')}
            aria-label={entry.split ? t('upload.splitOff') : t('upload.splitOn')}
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors',
              entry.split ? 'bg-sky/15 text-sky' : 'text-faint hover:bg-muted hover:text-foreground',
            )}
          >
            <Split className="size-4" />
          </button>
        )}
        {canEdit && entry.kind === 'custom' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t('picker.more')} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-faint hover:bg-muted hover:text-foreground">
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />{t('receipts.editItem')}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => void guard(() => store.deleteReceiptItem(entry.item.id))}><Trash2 />{t('common.delete')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}

/** Person chip: tap to claim (qty 1); tap a claimed chip to change quantity or remove. */
function ClaimChip({ person, claim, isViewer, enabled, showQty, onSet }: {
  person: Person
  claim: Claim | undefined
  isViewer: boolean
  enabled: boolean
  showQty: boolean
  onSet: (qty: number) => void
}) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const qty = claim?.quantity ?? 0
  const base = cn(
    'relative flex size-9 items-center justify-center rounded-full text-[11px] font-bold transition-all sm:size-8',
    claim ? 'text-white shadow-sm' : 'border border-border bg-surface-2 text-muted-foreground',
    claim && personColorClass(person.color),
    isViewer && 'ring-2 ring-sky/70 ring-offset-2 ring-offset-card',
    enabled ? (claim ? 'hover:brightness-110' : 'hover:border-sky/60 hover:text-foreground') : 'cursor-not-allowed opacity-45',
  )
  const label = `${person.name}${claim ? ` · ×${qty}` : ''}`
  const face = (
    <>
      {person.name.trim()[0]?.toUpperCase() ?? '?'}
      {claim && showQty && qty > 1 && (
        <span className="mono absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[9px] text-background">{qty}</span>
      )}
    </>
  )

  if (!claim) {
    return (
      <button type="button" disabled={!enabled} onClick={() => onSet(1)} title={person.name} aria-label={label} aria-pressed={false} className={base}>
        {face}
      </button>
    )
  }
  return (
    <Popover open={open && enabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" disabled={!enabled} title={label} aria-label={label} aria-pressed className={base}>
          {face}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 rounded-xl border-border bg-popover p-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><PersonDot person={person} />{person.name}</div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{t('receipts.qty')}</span>
          <div className="flex items-center gap-1">
            <Button size="icon" variant="outline" className="size-9" aria-label="−" onClick={() => { onSet(qty - 1); if (qty <= 1) setOpen(false) }}><Minus /></Button>
            <span className="mono w-7 text-center text-sm font-bold">{qty}</span>
            <Button size="icon" variant="outline" className="size-9" aria-label="+" onClick={() => onSet(qty + 1)}><Plus /></Button>
          </div>
        </div>
        <Button variant="ghost" size="sm" className="mt-2 w-full justify-start text-must hover:bg-must/10 hover:text-must" onClick={() => { onSet(0); setOpen(false) }}>
          <X />{t('receipts.unclaim')}
        </Button>
      </PopoverContent>
    </Popover>
  )
}

// ── Custom (receipt-only) items ───────────────────────────────────────────
function AddCustomItem({ receiptId }: { receiptId: string }) {
  const { t } = useT()
  const store = useEvents()
  const currency = useCurrency()
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [cur, setCur] = useState(currency.displayCurrency || 'EUR')
  const [busy, setBusy] = useState(false)

  async function submit() {
    const n = name.trim()
    if (!n || busy) return
    setBusy(true)
    try {
      const p = price.trim() === '' ? null : Number(price.replace(',', '.'))
      await store.addReceiptItem(receiptId, { name: n, price: p != null && Number.isFinite(p) ? p : null, currency: cur })
      setName(''); setPrice('')
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <form className="mx-2 mt-3 rounded-xl border border-dashed border-border p-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-faint">{t('upload.addCustomItem')}</div>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('upload.customItemPlaceholder')} className="h-10" aria-label={t('receipts.itemName')} />
      <div className="mt-2 flex gap-2">
        <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0.00" className="mono h-10 min-w-0 flex-1" aria-label={t('receipts.price')} />
        <CurrencySelect value={cur} onChange={setCur} className="h-10 w-28" ariaLabel={t('picker.currency')} />
        <Button type="submit" size="icon" className="size-10 shrink-0 grad-primary text-on-accent" disabled={!name.trim() || busy} aria-label={t('common.add')}>
          {busy ? <Loader2 className="animate-spin" /> : <Plus />}
        </Button>
      </div>
    </form>
  )
}

function CustomItemForm({ item, onDone }: { item: LocationReceiptItem; onDone: () => void }) {
  const { t } = useT()
  const store = useEvents()
  const [name, setName] = useState(item.name)
  const [price, setPrice] = useState(item.price != null ? String(item.price) : '')
  const [cur, setCur] = useState(item.currency)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      const p = price.trim() === '' ? null : Number(price.replace(',', '.'))
      await store.updateReceiptItem(item.id, { name: name.trim(), price: p != null && Number.isFinite(p) ? p : null, currency: cur })
      onDone()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <form className="rounded-xl border border-sky/40 bg-surface-2 p-2.5" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-10" aria-label={t('receipts.itemName')}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } }} />
      <div className="mt-2 flex gap-2">
        <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0.00" className="mono h-10 min-w-0 flex-1" aria-label={t('receipts.price')} />
        <CurrencySelect value={cur} onChange={setCur} className="h-10 w-28" ariaLabel={t('picker.currency')} />
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" className="h-9" onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" size="sm" className="h-9 grad-primary font-semibold text-on-accent" disabled={!name.trim() || busy}>
          {busy && <Loader2 className="animate-spin" />}{t('common.save')}
        </Button>
      </div>
    </form>
  )
}

// ── "Who owes whom" for this receipt ─────────────────────────────────────
function OweSummary({ receipt, debts, byId, productsElsewhere }: {
  receipt: LocationReceipt
  debts: ReturnType<ReturnType<typeof useEvents>['perReceiptDebts']>
  byId: (id: string | null | undefined) => Person | undefined
  productsElsewhere: string | null
}) {
  const { t, locale } = useT()
  const currency = useCurrency()
  return (
    <section className="border-t border-border-soft bg-surface-2/60 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-faint">{t('upload.settlementForReceipt')}</h3>
      {!receipt.paidByPersonId ? (
        <p className="text-xs text-muted-foreground">{t('receipts.noPayerHint')}</p>
      ) : debts.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('upload.settlementNoDebts')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {debts.map((d) => {
            const debtor = byId(d.debtorPersonId)
            const creditor = byId(d.creditorPersonId)
            const conv = currency.convertTotals(d.byCurrency, receipt.createdAt)
            const ok = conv && !conv.partial
            const foreign = conv ? Object.keys(d.byCurrency).some((c) => c.toUpperCase() !== conv.target) : false
            return (
              <li key={d.debtorPersonId} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
                <PersonDot person={debtor} size="xs" />
                <b>{debtor?.name ?? '?'}</b>
                <span className="text-muted-foreground">{t('upload.owes')}</span>
                <PersonDot person={creditor} size="xs" />
                <b>{creditor?.name ?? '?'}</b>
                <span className="ml-auto text-right">
                  <span className="mono font-bold text-planned">{ok ? formatMoney(conv.value, conv.target, locale) : formatCurrencyMap(d.byCurrency, locale)}</span>
                  {ok && foreign && <span className="mono ml-1.5 text-[11px] text-faint">({formatCurrencyMap(d.byCurrency, locale)})</span>}
                  {conv?.partial && <span className="ml-1.5 text-[11px] text-faint">{t('receipts.ratesLoading')}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {productsElsewhere && <p className="mt-2.5 text-[11px] leading-snug text-faint">{t('receipts.productsElsewhere', { name: productsElsewhere })}</p>}
    </section>
  )
}
