'use client'

import { useEffect, useRef, useState } from 'react'
import { ImageOff, Link2, Loader2, Map as MapIcon, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { useEventsStore, type Location } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { measureImage, parseLayout } from './layout'

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  location: Location
}

const isUrl = (s: string) => /^https?:\/\/.+/i.test(s.trim())

/**
 * Upload / link / replace / remove a hall's floor plan (`locations.floorPlanImage`).
 * When the floor plan is also a hall-plan page in `layoutData`, that page is
 * re-pointed at the new image (booth rectangles rescaled to the new pixel size)
 * or dropped on removal, in the same PUT so the server can free the old file.
 */
export function FloorPlanDialog({ open, onOpenChange, location }: Props) {
  const { t } = useT()
  const updateLocation = useEventsStore(s => s.updateLocation)
  const [source, setSource] = useState<'file' | 'url'>('file')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [url, setUrl] = useState('')
  const [urlBroken, setUrlBroken] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const current = location.floorPlanImage

  useEffect(() => {
    if (!open) return
    setFile(null); setPreview(null); setUrl(''); setUrlBroken(false); setSource('file')
  }, [open])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function pick(files: FileList | null) {
    const f = files?.[0]
    if (!f || !f.type.startsWith('image/')) return
    setFile(f)
    setPreview(URL.createObjectURL(f))
  }

  /** Re-point (or drop) the layout page that shows the current floor plan. */
  async function layoutFor(next: string | null): Promise<string | null | undefined> {
    const layout = parseLayout(location.layoutData)
    const idx = current ? layout?.images.findIndex(p => p.path === current) ?? -1 : -1
    if (!layout || idx < 0) return undefined
    if (!next) {
      layout.images.splice(idx, 1)
      return layout.images.length ? JSON.stringify(layout) : null
    }
    const pg = layout.images[idx]!
    const { w, h } = await measureImage(next)
    if (w && h && pg.naturalWidth && pg.naturalHeight && (w !== pg.naturalWidth || h !== pg.naturalHeight)) {
      const sx = w / pg.naturalWidth, sy = h / pg.naturalHeight
      pg.booths = pg.booths.map(b => ({ ...b, x: b.x * sx, y: b.y * sy, w: b.w * sx, h: b.h * sy }))
    }
    layout.images[idx] = { ...pg, path: next, naturalWidth: w || pg.naturalWidth, naturalHeight: h || pg.naturalHeight }
    return JSON.stringify(layout)
  }

  async function commit(next: string | null) {
    const layoutData = await layoutFor(next)
    await updateLocation(location.id, { floorPlanImage: next, ...(layoutData !== undefined ? { layoutData } : {}) })
  }

  async function save() {
    setBusy(true)
    try {
      if (source === 'file') {
        if (!file) return
        const fd = new FormData()
        fd.append('locationId', location.id)
        fd.append('image', file)
        fd.append('asPage', '1')
        const { path } = await api<{ path: string }>('/api/upload/floorplan', { method: 'POST', body: fd })
        await commit(path)
      } else {
        if (!isUrl(url)) return
        await commit(url.trim())
      }
      toast.success(t('hallplan.floorPlanSaved'))
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e, t('upload.uploadFailed')))
    } finally {
      setBusy(false)
    }
  }

  const canSave = source === 'file' ? !!file : isUrl(url) && !urlBroken

  return (
    <>
      <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{current ? t('hallplan.replaceFloorPlan') : t('upload.floorPlanTitle')} — {location.name}</DialogTitle>
            <DialogDescription>{t('upload.floorPlanDesc')}</DialogDescription>
          </DialogHeader>

          {current && (
            <div className="flex items-center gap-3 rounded-xl border border-border-soft bg-surface-2 p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={current} alt="" className="size-14 shrink-0 rounded-lg bg-muted object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-muted-foreground">{t('hallplan.currentFloorPlan')}</p>
                <p className="truncate text-xs text-faint">{current}</p>
              </div>
              <Button variant="ghost" size="sm" className="h-10 text-must hover:text-must" disabled={busy} onClick={() => setConfirmRemove(true)}>
                <Trash2 />{t('common.delete')}
              </Button>
            </div>
          )}

          <div className="flex rounded-xl border border-border-soft bg-card/60 p-1">
            {(['file', 'url'] as const).map(s => (
              <button
                key={s}
                type="button"
                onClick={() => setSource(s)}
                className={cn('flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-colors', source === s ? 'bg-conv/15 text-conv' : 'text-muted-foreground hover:text-foreground')}
              >
                {s === 'file' ? <Upload className="size-4" /> : <Link2 className="size-4" />}
                {s === 'file' ? t('upload.sourceFile') : t('upload.sourceUrl')}
              </button>
            ))}
          </div>

          {source === 'file' ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={e => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files) }}
                className={cn('flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors', dragOver ? 'border-conv bg-conv/10' : 'border-border hover:border-conv/50')}
              >
                <MapIcon className="mb-2 size-9 text-faint" />
                <span className="font-medium">{t('upload.dropFloorPlan')}</span>
                <span className="mt-1 text-sm text-muted-foreground">{t('upload.floorPlanFormats')}</span>
              </button>
              <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={e => { pick(e.target.files); e.target.value = '' }} />
              {preview && (
                <div className="overflow-hidden rounded-xl border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview} alt="" className="max-h-72 w-full bg-black object-contain" />
                  <div className="truncate bg-surface-2 px-3 py-2 text-xs text-muted-foreground">{file?.name}</div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="fp-url">{t('upload.imageUrl')}</Label>
                <Input
                  id="fp-url"
                  autoFocus
                  className="h-11"
                  value={url}
                  placeholder={t('upload.urlPlaceholder')}
                  onChange={e => { setUrl(e.target.value); setUrlBroken(false) }}
                  onKeyDown={e => { if (e.key === 'Enter' && canSave) { e.preventDefault(); void save() } }}
                />
                {url.trim() && !isUrl(url) && <p className="text-xs text-must">{t('upload.urlInvalid')}</p>}
              </div>
              {isUrl(url) && (
                <div className="overflow-hidden rounded-xl border border-border">
                  {urlBroken ? (
                    <div className="flex h-40 flex-col items-center justify-center gap-2 bg-surface-2 text-sm text-muted-foreground">
                      <ImageOff className="size-6" />{t('hallplan.urlLoadFailed')}
                    </div>
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={url.trim()} alt="" className="max-h-72 w-full bg-black object-contain" onError={() => setUrlBroken(true)} />
                  )}
                  <div className="truncate bg-surface-2 px-3 py-2 text-xs text-faint">{url.trim()}</div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" className="h-11" disabled={busy} onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button className="grad-conv h-11 font-semibold" disabled={busy || !canSave} onClick={() => void save()}>
              {busy ? <Loader2 className="animate-spin" /> : source === 'file' ? <Upload /> : <Link2 />}
              {source === 'file' ? t('upload.uploadFloorPlan') : t('upload.useUrl')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={t('hallplan.removeFloorPlanTitle')}
        description={t('hallplan.removeFloorPlanDesc')}
        onConfirm={async () => {
          try {
            await commit(null)
            onOpenChange(false)
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </>
  )
}
