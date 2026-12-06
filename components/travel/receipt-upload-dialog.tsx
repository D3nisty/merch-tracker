'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, Loader2, MapPin, ReceiptText, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Event, type Location, type LocationReceipt } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FieldLabel, sheetDialogClass } from '@/components/booth/shared'
import { PersonDot, useTripPeople } from './receipt-shared'

type Geo = { latitude: number; longitude: number }
const NONE = '__none'

async function readGps(file: File): Promise<Geo | null> {
  try {
    const exifr = (await import('exifr')).default
    const r = await exifr.gps(file)
    if (!r || !Number.isFinite(r.latitude) || !Number.isFinite(r.longitude)) return null
    return { latitude: r.latitude, longitude: r.longitude }
  } catch {
    return null
  }
}

/** Upload a city receipt: photo (file or camera), optional name, who paid, optional EXIF GPS. */
export function ReceiptUploadDialog({ open, onOpenChange, event, location, onUploaded }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  event: Event
  location: Location
  onUploaded?: (r: LocationReceipt) => void
}) {
  const { t } = useT()
  const upload = useEventsStore((s) => s.uploadLocationReceipt)
  const updateReceipt = useEventsStore((s) => s.updateLocationReceipt)
  const { people } = useTripPeople(event)
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)

  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [payer, setPayer] = useState(NONE)
  const [useGeo, setUseGeo] = useState(false)
  // undefined = not read yet, null = no GPS in file
  const [geo, setGeo] = useState<Geo | null | undefined>(undefined)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)

  // Reset on open; default the payer to the viewer when they're on the trip.
  useEffect(() => {
    if (!open) return
    setFile(null); setName(''); setUseGeo(false); setGeo(undefined); setBusy(false)
    const me = event.viewerPersonId
    setPayer(me && people.some((p) => p.id === me) ? me : NONE)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!file) { setPreview(null); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  useEffect(() => {
    if (!useGeo || !file || geo !== undefined) return
    let alive = true
    void readGps(file).then((g) => { if (alive) setGeo(g) })
    return () => { alive = false }
  }, [useGeo, file, geo])

  function pick(files: FileList | null | undefined) {
    const f = files?.[0]
    if (!f) return
    setFile(f)
    setGeo(undefined)
  }

  async function submit() {
    if (!file || busy) return
    setBusy(true)
    try {
      let created = await upload({
        locationId: location.id,
        file,
        customName: name.trim() || undefined,
        latitude: useGeo && geo ? geo.latitude : null,
        longitude: useGeo && geo ? geo.longitude : null,
      })
      if (payer !== NONE) {
        try { created = { ...created, ...(await updateReceipt(created.id, { paidByPersonId: payer })) } } catch (e) { toast.error(errorMessage(e)) }
      }
      toast.success(t('receipts.uploaded'))
      onOpenChange(false)
      onUploaded?.(created)
    } catch (e) {
      toast.error(`${t('upload.uploadFailed')}: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o) }}>
      <DialogContent showCloseButton={!busy} className={sheetDialogClass}>
        <div className="flex items-start gap-3 pr-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-bought/15 text-bought"><ReceiptText className="size-5" /></span>
          <div className="min-w-0">
            <DialogTitle className="font-display text-lg">{t('upload.locationReceiptTitle')} · {location.name}</DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">{t('upload.locationReceiptDesc')}</DialogDescription>
          </div>
        </div>

        <input ref={fileRef} type="file" accept="image/*,.heic,.heif" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = '' }} />

        {preview ? (
          <div className="relative overflow-hidden rounded-2xl border border-border-soft bg-[#05080c]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="" className="mx-auto max-h-64 object-contain" />
            <Button
              type="button" size="sm" variant="secondary"
              className="absolute bottom-2 right-2 shadow-elevated"
              onClick={() => fileRef.current?.click()}
            >
              {t('receipts.changePhoto')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click() } }}
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files) }}
              className={cn(
                'flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed p-6 text-center transition-colors',
                drag ? 'border-bought bg-bought/10' : 'border-bought/30 bg-surface-2 hover:border-bought/60',
              )}
            >
              <span className="mb-1 flex size-11 items-center justify-center rounded-xl bg-bought/15 text-bought"><Upload className="size-5" /></span>
              <span className="text-sm font-bold">{t('receipts.dropHint')} <span className="text-bought">{t('picker.browse')}</span></span>
              <span className="text-xs text-muted-foreground">{t('picker.formatsHint')}</span>
            </div>
            <Button type="button" variant="outline" className="h-11 sm:hidden" onClick={() => camRef.current?.click()}>
              <Camera />{t('receipts.takePhoto')}
            </Button>
          </div>
        )}

        <label className="flex flex-col">
          <FieldLabel>{t('upload.receiptName')}</FieldLabel>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('upload.receiptNamePlaceholder')} className="h-11 sm:h-9" />
        </label>

        <div>
          <FieldLabel>{t('receipts.whoPaid')}</FieldLabel>
          <Select value={payer} onValueChange={setPayer}>
            <SelectTrigger className="h-11 w-full sm:h-9" aria-label={t('receipts.whoPaid')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}><span className="text-muted-foreground">— {t('upload.payerUnset')} —</span></SelectItem>
              {people.map((p) => (
                <SelectItem key={p.id} value={p.id}><PersonDot person={p} size="xs" />{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="flex items-center gap-3 rounded-xl border border-border-soft bg-surface-2 px-3.5 py-3">
          <MapPin className="size-4 shrink-0 text-sky" />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold">{t('upload.extractGeotag')}</span>
            <span className="block text-[11px] text-muted-foreground">
              {!useGeo || !file
                ? t('upload.extractGeotagHint')
                : geo === undefined
                  ? t('upload.geotagReading')
                  : geo ? `${t('upload.geotagDetected')} · ${geo.latitude.toFixed(4)}, ${geo.longitude.toFixed(4)}` : t('upload.geotagNone')}
            </span>
          </span>
          <Switch checked={useGeo} onCheckedChange={setUseGeo} />
        </label>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" className="h-11 sm:h-9" disabled={busy} onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button className="h-11 grad-primary font-semibold text-on-accent sm:h-9" disabled={!file || busy} onClick={submit}>
            {busy ? <Loader2 className="animate-spin" /> : <Upload />}{t('receipts.upload')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
