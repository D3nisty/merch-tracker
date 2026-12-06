'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, CircleAlert, FileImage, Layers, Link2, Loader2, MapPin, ReceiptText, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type CatalogImage } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'

type ImgType = 'catalog' | 'article' | 'receipt'
type Status = 'ready' | 'uploading' | 'done' | 'error'
interface Entry {
  id: string
  file?: File
  url?: string
  name: string
  size?: number
  preview: string
  gps?: { lat: number; lng: number } | null // undefined = still reading
  status: Status
  error?: string
}

const fmtSize = (n?: number) => (n == null ? '' : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

export interface UploadImagesDialogProps {
  open: boolean
  onOpenChange: (o: boolean) => void
  boothId: string
  defaultType?: ImgType
  /** Called after a successful upload with the created (top-level) images. */
  onUploaded?: (images: CatalogImage[], type: ImgType) => void
}

export function UploadImagesDialog({ open, onOpenChange, boothId, defaultType = 'catalog', onUploaded }: UploadImagesDialogProps) {
  const { t } = useT()
  const createImageFromUrl = useEventsStore(s => s.createImageFromUrl)
  const uploadSubImage = useEventsStore(s => s.uploadSubImage)
  const fetchEvent = useEventsStore(s => s.fetchEvent)
  const eventSlug = useEventsStore(s => s.currentEvent?.slug ?? s.currentEvent?.id ?? null)
  const currentPersonId = usePersonsStore(s => s.currentPersonId)
  const viewerPersonId = useEventsStore(s => s.currentEvent?.viewerPersonId ?? null)

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [entries, setEntries] = useState<Entry[]>([])
  const [type, setType] = useState<ImgType>(defaultType)
  const [name, setName] = useState('')
  const [split, setSplit] = useState(0)
  const [saveGps, setSaveGps] = useState(true)
  const [url, setUrl] = useState('')
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<CatalogImage[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)

  // Reset whenever the dialog opens.
  useEffect(() => {
    if (!open) return
    setStep(1); setEntries([]); setType(defaultType); setName(''); setSplit(0); setSaveGps(true); setUrl(''); setCreated([])
  }, [open, defaultType])

  // Free object URLs.
  useEffect(() => () => { entries.forEach(e => { if (e.file) URL.revokeObjectURL(e.preview) }) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const addFiles = (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []).filter(f => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    if (!files.length) return
    const fresh: Entry[] = files.map(f => ({
      id: `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 7)}`,
      file: f, name: f.name, size: f.size, preview: URL.createObjectURL(f), status: 'ready',
    }))
    setEntries(e => [...e, ...fresh])
    // Read GPS for every file in the background (exifr is loaded lazily).
    void (async () => {
      try {
        const exifr = (await import('exifr')).default
        for (const en of fresh) {
          let gps: Entry['gps'] = null
          try {
            const r = await exifr.gps(en.file!)
            if (r && Number.isFinite(r.latitude) && Number.isFinite(r.longitude)) gps = { lat: r.latitude, lng: r.longitude }
          } catch { /* no EXIF */ }
          setEntries(e => e.map(x => (x.id === en.id ? { ...x, gps } : x)))
        }
      } catch {
        setEntries(e => e.map(x => (fresh.some(f => f.id === x.id) ? { ...x, gps: null } : x)))
      }
    })()
  }

  const addUrl = () => {
    const u = url.trim()
    if (!/^https?:\/\/.+/i.test(u)) { toast.error(t('upload.urlInvalid')); return }
    let label = u
    try { label = new URL(u).pathname.split('/').filter(Boolean).pop() || new URL(u).hostname } catch {}
    setEntries(e => [...e, { id: `url-${Date.now()}`, url: u, name: label, preview: u, gps: null, status: 'ready' }])
    setUrl('')
  }

  const remove = (id: string) => setEntries(e => {
    const x = e.find(y => y.id === id)
    if (x?.file) URL.revokeObjectURL(x.preview)
    return e.filter(y => y.id !== id)
  })

  const gpsCount = entries.filter(e => e.gps).length
  const personId = currentPersonId ?? viewerPersonId ?? undefined

  const upload = async () => {
    setBusy(true)
    setStep(3)
    const made: CatalogImage[] = []
    let parentId: string | null = null
    const multi = entries.length > 1
    for (let i = 0; i < entries.length; i++) {
      const en = entries[i]!
      setEntries(e => e.map(x => (x.id === en.id ? { ...x, status: 'uploading' } : x)))
      // Article: first photo is the article, the rest become its extra photos.
      const asSub = type === 'article' && parentId !== null
      const label = name.trim() ? (multi && type !== 'article' ? `${name.trim()} (${i + 1})` : name.trim()) : ''
      try {
        let img: CatalogImage
        if (en.url) {
          img = await createImageFromUrl({
            boothId, url: en.url, imageType: type, personId,
            ...(asSub ? { parentId: parentId! } : { customName: label || undefined }),
            ...(type === 'catalog' && split > 1 ? { displayMode: 'split', splitCount: split } : {}),
          })
        } else if (asSub) {
          img = await uploadSubImage(boothId, parentId!, en.file!, personId)
        } else {
          const fd = new FormData()
          fd.append('boothId', boothId)
          fd.append('image', en.file!)
          fd.append('imageType', type)
          if (label) fd.append('customName', label)
          if (personId) fd.append('personId', personId)
          if (type === 'catalog' && split > 1) { fd.append('displayMode', 'split'); fd.append('splitCount', String(split)) }
          if (type !== 'catalog' && saveGps && en.gps) { fd.append('latitude', String(en.gps.lat)); fd.append('longitude', String(en.gps.lng)) }
          img = await api<CatalogImage>('/api/upload/image', { method: 'POST', body: fd })
        }
        if (!asSub) made.push(img)
        if (type === 'article' && parentId === null) parentId = img.id
        setEntries(e => e.map(x => (x.id === en.id ? { ...x, status: 'done' } : x)))
      } catch (err) {
        setEntries(e => e.map(x => (x.id === en.id ? { ...x, status: 'error', error: errorMessage(err) } : x)))
      }
    }
    // Uploads through the raw endpoint don't touch the store — refresh once.
    if (eventSlug) await fetchEvent(eventSlug).catch(() => {})
    setCreated(made)
    setBusy(false)
    if (made.length) onUploaded?.(made, type)
    if (made.length) window.dispatchEvent(new CustomEvent('mt:images-uploaded', { detail: { boothId, type, ids: made.map(m => m.id) } }))
  }

  const failed = entries.filter(e => e.status === 'error').length
  const done = entries.filter(e => e.status === 'done').length

  const TYPES: Array<{ id: ImgType; icon: React.ReactNode; label: string; desc: string; tone: string }> = [
    { id: 'catalog', icon: <Layers className="size-5" />, label: t('picker.typeCatalog'), desc: t('picker.typeCatalogDesc'), tone: 'conv' },
    { id: 'article', icon: <FileImage className="size-5" />, label: t('picker.typeArticle'), desc: t('picker.typeArticleDesc'), tone: 'planned' },
    { id: 'receipt', icon: <ReceiptText className="size-5" />, label: t('picker.typeReceipt'), desc: t('picker.typeReceiptDesc'), tone: 'bought' },
  ]
  const toneCls: Record<string, { on: string; icon: string }> = {
    conv: { on: 'border-conv bg-conv/10 ring-1 ring-conv', icon: 'bg-conv/15 text-conv' },
    planned: { on: 'border-planned bg-planned/10 ring-1 ring-planned', icon: 'bg-planned/15 text-planned' },
    bought: { on: 'border-bought bg-bought/10 ring-1 ring-bought', icon: 'bg-bought/15 text-bought' },
  }

  const steps = [t('picker.stepFiles'), t('picker.stepType'), t('picker.stepDone')]

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o) }}>
      <DialogContent showCloseButton={!busy} className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[640px]">
        <div className="border-b border-border-soft px-6 pb-4 pt-5">
          <DialogTitle className="font-display text-lg">{t('picker.addImages')}</DialogTitle>
          <DialogDescription className="sr-only">{t('upload.imageFormats')}</DialogDescription>
          <ol className="mt-3.5 flex gap-2">
            {steps.map((s, i) => (
              <li key={s} className="flex flex-1 flex-col gap-1.5">
                <span className={cn('h-1 rounded-full', i + 1 <= step ? 'grad-primary' : 'bg-border')} />
                <span className={cn('text-[11px] font-bold', i + 1 <= step ? 'text-foreground' : 'text-muted-foreground')}>{s}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {step === 1 && (
            <div className="flex flex-col gap-3.5">
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click() } }}
                onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}
                className={cn(
                  'flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed p-7 text-center transition-colors',
                  drag ? 'border-sky bg-sky/10' : 'border-sky/30 bg-surface-2 hover:border-sky/60',
                )}
              >
                <span className="mb-1 flex size-12 items-center justify-center rounded-xl bg-sky/15 text-sky"><Upload className="size-5" /></span>
                <span className="text-[15px] font-bold">{t('picker.dropOr')} <span className="text-sky">{t('picker.browse')}</span></span>
                <span className="text-xs text-muted-foreground">{t('picker.formatsHint')}</span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button type="button" variant="outline" className="sm:hidden" onClick={() => camRef.current?.click()}><Camera /> {t('picker.takePhoto')}</Button>
                <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); addUrl() }}>
                  <Link2 className="size-4 shrink-0 text-faint" />
                  <Input value={url} onChange={e => setUrl(e.target.value)} placeholder={t('picker.pasteLink')} inputMode="url" />
                  <Button type="submit" variant="outline" disabled={!url.trim()}>{t('picker.add')}</Button>
                </form>
              </div>
              <input ref={fileRef} type="file" accept="image/*,.heic,.heif" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
              <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
              {entries.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {entries.map(en => (
                    <li key={en.id} className="flex items-center gap-3 rounded-xl border border-border-soft bg-surface-2 p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={en.preview} alt="" className="size-11 shrink-0 rounded-lg bg-muted object-cover" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold">{en.name}</span>
                        <span className="mono block text-[11px] text-muted-foreground">{en.url ? t('upload.sourceUrl') : fmtSize(en.size)}</span>
                      </span>
                      {!en.url && (
                        en.gps === undefined
                          ? <span className="inline-flex items-center gap-1 text-[11px] text-faint"><Loader2 className="size-3 animate-spin" /></span>
                          : <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold', en.gps ? 'bg-sky/15 text-sky' : 'bg-muted text-muted-foreground')}>
                              <MapPin className="size-3" />{en.gps ? t('upload.geotagDetected') : t('picker.noGps')}
                            </span>
                      )}
                      <Button variant="ghost" size="icon-sm" aria-label={t('upload.removeFile')} onClick={() => remove(en.id)}><X /></Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4">
              <p className="text-[13px] font-bold">{t('picker.whatAreThese', { n: entries.length })}</p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {TYPES.map(o => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setType(o.id)}
                    aria-pressed={type === o.id}
                    className={cn('flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors sm:flex-col sm:gap-0', type === o.id ? toneCls[o.tone]!.on : 'border-border-soft bg-surface-2 hover:border-border')}
                  >
                    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', toneCls[o.tone]!.icon)}>{o.icon}</span>
                    <span>
                      <span className="block text-sm font-bold sm:mt-2.5">{o.label}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{o.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground">{type === 'article' ? t('upload.articleName') : t('upload.imageLabel')}</span>
                <Input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={type === 'article' ? t('upload.articlePlaceholder') : type === 'receipt' ? t('upload.receiptPlaceholder') : t('upload.catalogPlaceholder')}
                />
              </label>
              {type === 'article' && entries.length > 1 && (
                <p className="-mt-2 text-xs text-muted-foreground">{t('picker.articleMultiHint', { n: entries.length })}</p>
              )}
              {type === 'catalog' ? (
                <div className="flex items-center gap-3 rounded-xl border border-border-soft bg-surface-2 px-3.5 py-3">
                  <span className="flex-1">
                    <span className="block text-[13px] font-semibold">{t('picker.splitTitle')}</span>
                    <span className="block text-[11px] text-muted-foreground">{t('picker.splitDesc')}</span>
                  </span>
                  <select value={split} onChange={e => setSplit(Number(e.target.value))} className="mono h-8 rounded-md border border-border bg-transparent px-2 text-xs outline-none focus:border-sky">
                    <option value={0} className="bg-popover">{t('picker.off')}</option>
                    {[2, 3, 4, 5, 6].map(n => <option key={n} value={n} className="bg-popover">{n}</option>)}
                  </select>
                </div>
              ) : (
                <label className="flex items-center gap-3 rounded-xl border border-border-soft bg-surface-2 px-3.5 py-3">
                  <span className="flex-1">
                    <span className="block text-[13px] font-semibold">{t('picker.saveLocation')}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {t('picker.gpsCount', { n: gpsCount, total: entries.filter(e => !e.url).length })}
                    </span>
                  </span>
                  <Switch checked={saveGps && gpsCount > 0} disabled={gpsCount === 0} onCheckedChange={setSaveGps} />
                </label>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-2.5">
              {entries.map(en => (
                <div key={en.id} className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={en.preview} alt="" className="size-10 shrink-0 rounded-lg bg-muted object-cover" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{en.name}</span>
                    {en.error && <span className="block truncate text-[11px] text-must">{en.error}</span>}
                  </span>
                  {en.status === 'uploading' && <Loader2 className="size-4 animate-spin text-sky" />}
                  {en.status === 'ready' && <span className="text-[11px] text-faint">{t('picker.waiting')}</span>}
                  {en.status === 'done' && <span className="inline-flex items-center gap-1 text-xs font-bold text-bought"><CheckCircle2 className="size-4" />{t('picker.uploaded')}</span>}
                  {en.status === 'error' && <CircleAlert className="size-4 text-must" />}
                </div>
              ))}
              {!busy && (
                <div className={cn('mt-2 rounded-xl border px-3.5 py-3 text-[13px]', failed ? 'border-must/40 bg-must/10' : 'border-bought/30 bg-bought/10')}>
                  {failed
                    ? t('picker.uploadSomeFailed', { done, failed })
                    : t(`picker.uploadDone_${type}`, { n: done })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-border-soft bg-surface-2 px-6 py-3.5">
          <span className="text-xs text-muted-foreground">
            {step === 1 && entries.length > 0 && t('picker.filesReady', { n: entries.length })}
            {step === 2 && entries.length > 1 && t('picker.appliesToAll', { n: entries.length })}
          </span>
          <div className="ml-auto flex gap-2">
            {step === 1 && <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>}
            {step === 1 && <Button disabled={!entries.length} onClick={() => setStep(2)} className="grad-primary text-on-accent">{t('picker.continue')}</Button>}
            {step === 2 && <Button variant="ghost" onClick={() => setStep(1)}>{t('picker.back')}</Button>}
            {step === 2 && (
              <Button onClick={upload} className="grad-primary text-on-accent">
                {t('picker.uploadN', { n: entries.length })}
              </Button>
            )}
            {step === 3 && !busy && (
              <>
                <Button variant="ghost" onClick={() => { setStep(1); setEntries([]); setCreated([]) }}>{t('picker.addMore')}</Button>
                <Button onClick={() => onOpenChange(false)} className="grad-primary text-on-accent">{created.length ? t('picker.openIt') : t('common.close')}</Button>
              </>
            )}
            {step === 3 && busy && <Button disabled><Loader2 className="animate-spin" />{t('picker.uploading')}</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
