'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, ChevronLeft, ChevronRight, ExternalLink, ImagePlus, Loader2, Maximize2, Pencil, Plus, Star, Trash2, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PriceConverted } from '@/components/common/price-converted'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useCurrencyStore } from '@/stores/currency'
import { useEventsStore, type Booth, type CatalogImage, type Product } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { ImageStage, type StageHandle } from './image-stage'
import { ImageActionsMenu } from './image-actions'
import { CURRENCIES, imageTitle, symbolFor } from './shared'
import type { CatalogTabProps } from './index'
import { useUploadedJump } from './use-media'

export function ArticlesView({ booth, canEdit, canMark, onAdd, focus }: CatalogTabProps & { onAdd?: () => void }) {
  const { t } = useT()
  const articles = useMemo(
    () => (booth.images ?? []).filter(i => i.imageType === 'article' && !i.parentId).sort((a, b) => a.sortOrder - b.sortOrder),
    [booth.images],
  )
  const [activeId, setActiveId] = useState<string | null>(focus?.imageId ?? null)
  useUploadedJump(booth.id, 'article', useCallback((ids: string[]) => setActiveId(ids[0]!), []))
  const active = articles.find(a => a.id === activeId) ?? articles[0] ?? null

  if (!active) {
    return (
      <EmptyState
        title={t('picker.noArticles')}
        hint={t('picker.noArticlesHint')}
        action={canEdit && onAdd ? <Button onClick={onAdd} className="grad-primary text-on-accent"><Plus /> {t('picker.newArticle')}</Button> : null}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
      {/* Article switcher: chips on mobile, list on desktop */}
      <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0" aria-label={t('picker.articles')}>
        {articles.map(a => (
          <ArticleNavItem key={a.id} article={a} booth={booth} active={a.id === active.id} onClick={() => setActiveId(a.id)} />
        ))}
        {canEdit && onAdd && (
          <button type="button" onClick={onAdd} className="flex h-12 shrink-0 items-center gap-2 rounded-xl border border-dashed border-border px-3 text-sm font-semibold text-muted-foreground hover:border-sky hover:text-foreground">
            <Plus className="size-4" /> {t('picker.newArticle')}
          </button>
        )}
      </nav>
      <ArticleDetail key={active.id} article={active} booth={booth} canEdit={canEdit} canMark={canMark} />
    </div>
  )
}

function ArticleNavItem({ article, booth, active, onClick }: { article: CatalogImage; booth: Booth; active: boolean; onClick: () => void }) {
  const { t, locale } = useT()
  const sources = (booth.products ?? []).filter(p => p.catalogImageId === article.id)
  const paid = sources.find(s => s.isPurchased)
  const planned = sources.find(s => s.isPlanned)
  const sub = paid?.price != null ? `✓ ${formatMoney(paid.price, paid.currency, locale)}`
    : planned?.price != null ? `★ ${formatMoney(planned.price, planned.currency, locale)}`
      : `${sources.length} ${t('catalog.sources')}`
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active}
      className={cn(
        'flex h-14 w-56 shrink-0 items-center gap-2.5 rounded-xl border p-1.5 pr-3 text-left transition-colors lg:w-auto',
        active ? 'border-sky/60 bg-sky/10' : 'border-border-soft bg-card hover:border-border',
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={article.path} alt="" className="size-10 shrink-0 rounded-lg bg-surface-2 object-cover" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{imageTitle(article)}</span>
        <span className={cn('mono block truncate text-[11px]', paid ? 'text-bought' : planned ? 'text-planned' : 'text-muted-foreground')}>{sub}</span>
      </span>
    </button>
  )
}

function ArticleDetail({ article, booth, canEdit, canMark }: { article: CatalogImage; booth: Booth; canEdit: boolean; canMark: boolean }) {
  const { t } = useT()
  const uploadSubImage = useEventsStore(s => s.uploadSubImage)
  const deleteImage = useEventsStore(s => s.deleteImage)
  const persons = usePersonsStore(s => s.persons)
  const currentPersonId = usePersonsStore(s => s.currentPersonId)
  const photos = useMemo(() => [
    article,
    ...(booth.images ?? []).filter(i => i.parentId === article.id).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)),
  ], [article, booth.images])
  const [idx, setIdx] = useState(0)
  const [lightbox, setLightbox] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [delPhoto, setDelPhoto] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const i = Math.min(idx, photos.length - 1)
  const photo = photos[i]!
  const go = (d: number) => setIdx(v => (v + d + photos.length) % photos.length)
  const owner = article.personId ? persons.find(p => p.id === article.personId) : null

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    try {
      for (const f of Array.from(files)) await uploadSubImage(booth.id, article.id, f, currentPersonId ?? undefined)
      setIdx(photos.length) // jump to the first new photo
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
      <section className="overflow-hidden rounded-2xl border border-border-soft bg-card">
        <header className="flex items-center gap-2 border-b border-border-soft px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-lg font-bold">{imageTitle(article)}</h2>
            {owner && <p className="text-xs text-muted-foreground">{t('picker.assignedTo')} <b className="text-foreground">{owner.name}</b></p>}
          </div>
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}<span className="hidden sm:inline">{t('picker.addPhotos')}</span>
            </Button>
          )}
          <ImageActionsMenu
            image={article}
            canEdit={canEdit}
            replaceId={photo.id}
            extra={canEdit && i > 0 ? (
              <DeletePhotoItem onSelect={() => setDelPhoto(true)} label={t('picker.deletePhoto')} />
            ) : undefined}
          />
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={e => addPhotos(e.target.files)} />
        </header>

        <div
          className="group relative flex aspect-[4/3] items-center justify-center bg-[#05080c] sm:aspect-[16/11]"
          onTouchStart={(e) => { const p = e.touches[0]!; touch.current = { x: p.clientX, y: p.clientY } }}
          onTouchEnd={(e) => {
            const s = touch.current; touch.current = null
            if (!s || photos.length < 2) return
            const p = e.changedTouches[0]!
            const dx = p.clientX - s.x, dy = p.clientY - s.y
            if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1)
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.path} alt={imageTitle(photo)} className="max-h-full max-w-full cursor-zoom-in object-contain" onClick={() => setLightbox(true)} draggable={false} />
          <Button variant="secondary" size="icon-sm" className="absolute right-3 top-3 bg-black/50 text-white backdrop-blur hover:bg-black/70" aria-label={t('picker.fullscreen')} onClick={() => setLightbox(true)}>
            <Maximize2 />
          </Button>
          {photos.length > 1 && (
            <>
              <CarouselArrow side="left" onClick={() => go(-1)} label={t('catalog.prevImage')} />
              <CarouselArrow side="right" onClick={() => go(1)} label={t('catalog.nextImage')} />
              <span className="mono absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white">{i + 1} / {photos.length}</span>
            </>
          )}
        </div>
        {photos.length > 1 && (
          <div className="flex gap-2 overflow-x-auto p-3">
            {photos.map((p, j) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setIdx(j)}
                aria-label={`${j + 1}`}
                aria-current={j === i}
                className={cn('size-14 shrink-0 overflow-hidden rounded-lg border-2', j === i ? 'border-sky' : 'border-transparent opacity-70 hover:opacity-100')}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.path} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </section>

      <SourcesPanel article={article} booth={booth} canEdit={canEdit} canMark={canMark} />

      {lightbox && <Lightbox photos={photos} index={i} onIndex={setIdx} onClose={() => setLightbox(false)} />}
      <ConfirmDialog
        open={delPhoto}
        onOpenChange={setDelPhoto}
        title={t('picker.deletePhoto')}
        confirmLabel={t('common.delete')}
        onConfirm={async () => {
          try {
            await deleteImage(photo.id, booth.id)
            setIdx(v => Math.max(0, v - 1))
            setDelPhoto(false)
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}

function DeletePhotoItem({ onSelect, label }: { onSelect: () => void; label: string }) {
  return <DropdownMenuItem variant="destructive" onSelect={onSelect}><Trash2 /> {label}</DropdownMenuItem>
}

function CarouselArrow({ side, onClick, label }: { side: 'left' | 'right'; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        'absolute top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-black/75',
        side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      {side === 'left' ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
    </button>
  )
}

function Lightbox({ photos, index, onIndex, onClose }: { photos: CatalogImage[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { t } = useT()
  const stage = useRef<StageHandle>(null)
  const photo = photos[index]!
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' && photos.length > 1) onIndex((index + 1) % photos.length)
      else if (e.key === 'ArrowLeft' && photos.length > 1) onIndex((index - 1 + photos.length) % photos.length)
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [index, photos.length, onIndex, onClose])
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95" role="dialog" aria-modal aria-label={imageTitle(photo)}>
      <div className="flex items-center gap-2 px-3 py-2 text-white">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{imageTitle(photo)}</span>
        {photos.length > 1 && <span className="mono text-xs text-white/70">{index + 1} / {photos.length}</span>}
        <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white" aria-label={t('common.close')} onClick={onClose}><X /></Button>
      </div>
      <div className="relative min-h-0 flex-1">
        <ImageStage key={photo.id} ref={stage} src={photo.path} alt={imageTitle(photo)} fill wheelZoom className="h-full" />
        {photos.length > 1 && (
          <>
            <CarouselArrow side="left" onClick={() => onIndex((index - 1 + photos.length) % photos.length)} label={t('catalog.prevImage')} />
            <CarouselArrow side="right" onClick={() => onIndex((index + 1) % photos.length)} label={t('catalog.nextImage')} />
          </>
        )}
      </div>
    </div>
  )
}

// ── Price sources ─────────────────────────────────────────────────────

function SourcesPanel({ article, booth, canEdit, canMark }: { article: CatalogImage; booth: Booth; canEdit: boolean; canMark: boolean }) {
  const { t, locale } = useT()
  const sources = useMemo(() => (booth.products ?? []).filter(p => p.catalogImageId === article.id), [booth.products, article.id])
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  useCurrencyStore(s => s.rates)
  const display = useCurrencyStore(s => s.displayCurrency)
  const convert = useCurrencyStore.getState().convert

  // Cheapest = lowest price in the display currency (only when every price can be compared).
  const cheapestId = useMemo(() => {
    const vals = sources.filter(s => s.price != null).map(s => ({
      id: s.id,
      v: s.currency === display ? s.price! : convert(s.price!, s.currency)?.value ?? null,
    }))
    if (vals.length < 2 || vals.some(v => v.v == null)) return null
    return vals.reduce((a, b) => (b.v! < a.v! ? b : a)).id
  }, [sources, display, convert])

  const planned = sources.find(s => s.isPlanned)
  const paid = sources.find(s => s.isPurchased)

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-border-soft bg-card">
      <header className="border-b border-border-soft px-4 py-3">
        <h3 className="font-display text-base font-bold">{t('picker.whereToBuy')}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{t('picker.whereToBuyHint')}</p>
      </header>
      <div className="flex flex-col gap-2 p-3">
        {sources.length === 0 && editing !== 'new' && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">{t('catalog.noPriceSources')}</p>
        )}
        {sources.map(s => editing === s.id ? (
          <SourceForm key={s.id} booth={booth} article={article} source={s} onDone={() => setEditing(null)} />
        ) : (
          <SourceRow
            key={s.id}
            source={s}
            sources={sources}
            cheapest={s.id === cheapestId}
            canEdit={canEdit}
            canMark={canMark}
            onEdit={() => setEditing(s.id)}
          />
        ))}
        {editing === 'new' && <SourceForm booth={booth} article={article} onDone={() => setEditing(null)} />}
        {canEdit && editing !== 'new' && (
          <button type="button" onClick={() => setEditing('new')} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm font-semibold text-muted-foreground hover:border-sky hover:text-foreground">
            <Plus className="size-4" /> {t('catalog.addSource')}
          </button>
        )}
      </div>
      {(canMark && sources.length > 0) && (
        <div className="grid grid-cols-2 gap-2 border-t border-border-soft p-3">
          <SummaryBox label={t('catalog.plannedFrom')} tone="planned" value={planned ? `${planned.name}${planned.price != null ? ` · ${formatMoney(planned.price, planned.currency, locale)}` : ''}` : '—'} />
          <SummaryBox label={t('picker.paidAt')} tone="bought" value={paid ? `${paid.name}${paid.price != null ? ` · ${formatMoney(paid.price, paid.currency, locale)}` : ''}` : '—'} />
        </div>
      )}
    </section>
  )
}

function SummaryBox({ label, value, tone }: { label: string; value: string; tone: 'planned' | 'bought' }) {
  const on = value !== '—'
  return (
    <div className={cn('rounded-xl border px-3 py-2', on ? (tone === 'planned' ? 'border-planned/40 bg-planned/10' : 'border-bought/40 bg-bought/10') : 'border-border-soft')}>
      <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn('truncate text-sm font-semibold', on ? (tone === 'planned' ? 'text-planned' : 'text-bought') : 'text-faint')}>{value}</div>
    </div>
  )
}

function SourceRow({ source, sources, cheapest, canEdit, canMark, onEdit }: {
  source: Product; sources: Product[]; cheapest: boolean; canEdit: boolean; canMark: boolean; onEdit: () => void
}) {
  const { t, locale } = useT()
  const setMark = useEventsStore(s => s.setMark)
  const deleteProduct = useEventsStore(s => s.deleteProduct)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  // Only one source per article can be planned / paid — per viewer.
  const toggle = async (flag: 'isPlanned' | 'isPurchased') => {
    if (busy) return
    setBusy(true)
    try {
      if (source[flag]) {
        await setMark(source.id, { [flag]: false })
      } else {
        const other = sources.find(p => p[flag] && p.id !== source.id)
        if (other) await setMark(other.id, { [flag]: false })
        await setMark(source.id, { [flag]: true })
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const tone = source.isPurchased ? 'border-bought/50' : source.isPlanned ? 'border-planned/50' : 'border-border-soft'
  return (
    <div className={cn('rounded-xl border bg-surface-2/50 p-3', tone)}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-bold">{source.name}</span>
            {cheapest && <span className="rounded-md bg-bought/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-bought">{t('picker.cheapest')}</span>}
          </div>
          {source.notes && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{source.notes}</p>}
          {source.website && (
            <a href={source.website} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-xs text-sky hover:underline">
              <ExternalLink className="size-3 shrink-0" /><span className="truncate">{source.website.replace(/^https?:\/\/(www\.)?/, '')}</span>
            </a>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div className="mono text-base font-semibold">{source.price != null ? formatMoney(source.price, source.currency, locale) : '—'}</div>
          <PriceConverted amount={source.price} currency={source.currency} variant="caption" />
        </div>
      </div>
      {(canMark || canEdit) && (
        <div className="mt-2.5 flex items-center gap-2">
          {canMark && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => toggle('isPlanned')}
                aria-pressed={source.isPlanned}
                className={cn('inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[13px] font-bold', source.isPlanned ? 'border-planned bg-planned/15 text-planned' : 'border-border hover:border-muted-foreground')}
              >
                <Star className={cn('size-3.5', source.isPlanned && 'fill-current')} />{source.isPlanned ? t('picker.planned') : t('catalog.planQ')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => toggle('isPurchased')}
                aria-pressed={source.isPurchased}
                className={cn('inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[13px] font-bold', source.isPurchased ? 'border-bought bg-bought/15 text-bought' : 'border-border hover:border-muted-foreground')}
              >
                <Check className="size-3.5" />{source.isPurchased ? t('catalog.paidDone').replace('✓ ', '') : t('catalog.paidQ')}
              </button>
            </>
          )}
          {canEdit && (
            <div className={cn('flex', !canMark && 'ml-auto')}>
              <Button variant="ghost" size="icon-sm" aria-label={t('common.edit')} onClick={onEdit}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={t('common.delete')} className="text-must hover:text-must" onClick={() => setConfirm(true)}><Trash2 /></Button>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('picker.deleteSource', { name: source.name })}
        confirmLabel={t('common.delete')}
        onConfirm={async () => {
          try { await deleteProduct(source.id); setConfirm(false) } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}

function SourceForm({ booth, article, source, onDone }: { booth: Booth; article: CatalogImage; source?: Product; onDone: () => void }) {
  const { t } = useT()
  const createProduct = useEventsStore(s => s.createProduct)
  const updateProduct = useEventsStore(s => s.updateProduct)
  const currentPersonId = usePersonsStore(s => s.currentPersonId)
  const lastCurrency = [...(booth.products ?? [])].reverse().find(p => p.currency)?.currency ?? 'EUR'
  const [name, setName] = useState(source?.name ?? '')
  const [price, setPrice] = useState(source?.price != null ? String(source.price) : '')
  const [currency, setCurrency] = useState(source?.currency ?? lastCurrency)
  const [website, setWebsite] = useState(source?.website ?? '')
  const [notes, setNotes] = useState(source?.notes ?? '')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const data = {
      name: name.trim(),
      price: price.trim() ? Number(price.replace(',', '.')) : null,
      currency,
      website: website.trim() || null,
      notes: notes.trim() || null,
    }
    try {
      if (source) await updateProduct(source.id, data)
      else await createProduct({ ...data, boothId: booth.id, catalogImageId: article.id, personId: currentPersonId ?? undefined } as Partial<Product>)
      onDone()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5 rounded-xl border border-sky/50 bg-surface-2 p-3" onKeyDown={(e) => { if (e.key === 'Escape') onDone() }}>
      <Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={t('picker.shopName')} required />
      <div className="grid grid-cols-[1fr_6.5rem] gap-2">
        <label className="flex h-9 items-center gap-1.5 rounded-md border border-input px-2.5 focus-within:border-sky">
          <span className="text-xs text-faint">{symbolFor(currency)}</span>
          <input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder={t('picker.price')} className="mono h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        <select value={currency} onChange={e => setCurrency(e.target.value)} className="h-9 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus:border-sky">
          {CURRENCIES.map(c => <option key={c} value={c} className="bg-popover">{c}</option>)}
        </select>
      </div>
      <Input value={website} onChange={e => setWebsite(e.target.value)} placeholder="https://…" inputMode="url" />
      <Input value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('picker.notesPlaceholder')} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>{busy && <Loader2 className="animate-spin" />}{t('common.save')}</Button>
      </div>
    </form>
  )
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-6 py-14 text-center">
      <p className="font-display text-base font-bold">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
