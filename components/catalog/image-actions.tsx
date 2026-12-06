'use client'

import { useRef, useState, type ReactNode } from 'react'
import { ArrowRightLeft, Columns3, ImageUp, Loader2, MapPin, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useEventsStore, type CatalogImage } from '@/stores/events'
import { imageTitle, mapsUrl } from './shared'

/**
 * The "⋯" menu every image view shares: rename, split sections (catalog),
 * replace file, move to another booth, open photo location, delete.
 */
export function ImageActionsMenu({
  image, canEdit, allowSplit, extra, className, triggerClassName, onDeleted, replaceId,
}: {
  image: CatalogImage
  canEdit: boolean
  allowSplit?: boolean
  extra?: ReactNode
  className?: string
  triggerClassName?: string
  onDeleted?: () => void
  /** Replace a different image than `image` (e.g. the visible article photo). */
  replaceId?: string
}) {
  const { t } = useT()
  const updateImage = useEventsStore(s => s.updateImage)
  const replaceImage = useEventsStore(s => s.replaceImage)
  const deleteImage = useEventsStore(s => s.deleteImage)
  const [renameOpen, setRenameOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const hasGps = image.latitude != null && image.longitude != null
  if (!canEdit && !hasGps && !extra) return null

  const onReplace = async (file: File | undefined) => {
    if (!file) return
    setReplacing(true)
    try {
      await replaceImage(replaceId ?? image.id, image.boothId, file)
      toast.success(t('picker.replaced'))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setReplacing(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t('picker.more')} className={cn('shrink-0', triggerClassName)} disabled={replacing}>
            {replacing ? <Loader2 className="size-4 animate-spin" /> : <MoreHorizontal className="size-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={cn('w-56', className)}>
          {extra}
          {hasGps && (
            <DropdownMenuItem asChild>
              <a href={mapsUrl(image.latitude!, image.longitude!)} target="_blank" rel="noopener noreferrer">
                <MapPin /> {t('upload.openInMaps')}
              </a>
            </DropdownMenuItem>
          )}
          {canEdit && (
            <>
              {(extra || hasGps) && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={() => setRenameOpen(true)}><Pencil /> {t('picker.rename')}</DropdownMenuItem>
              {allowSplit && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger><Columns3 className="mr-2 size-4 text-muted-foreground" /> {t('picker.splitSections')}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={image.displayMode === 'split' ? String(image.splitCount) : 'off'}
                      onValueChange={async (v) => {
                        try {
                          await updateImage(image.id, v === 'off' ? { displayMode: 'full' } : { displayMode: 'split', splitCount: Number(v) })
                        } catch (e) { toast.error(errorMessage(e)) }
                      }}
                    >
                      <DropdownMenuRadioItem value="off">{t('picker.off')}</DropdownMenuRadioItem>
                      {[2, 3, 4, 5, 6].map(n => <DropdownMenuRadioItem key={n} value={String(n)}>{n} {t('upload.sections')}</DropdownMenuRadioItem>)}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuItem onSelect={() => fileRef.current?.click()}><ImageUp /> {t('catalog.replace')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setMoveOpen(true)}><ArrowRightLeft /> {t('catalog.moveTitle')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDelOpen(true)}><Trash2 /> {t('common.delete')}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => onReplace(e.target.files?.[0])} />
      {renameOpen && <RenameDialog image={image} onClose={() => setRenameOpen(false)} />}
      {moveOpen && <MoveDialog image={image} onClose={() => setMoveOpen(false)} />}
      <ConfirmDialog
        open={delOpen}
        onOpenChange={setDelOpen}
        title={t('catalog.deleteTitle')}
        description={t('catalog.deleteDesc')}
        confirmLabel={t('common.delete')}
        onConfirm={async () => {
          try {
            await deleteImage(image.id, image.boothId)
            setDelOpen(false)
            onDeleted?.()
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </>
  )
}

function RenameDialog({ image, onClose }: { image: CatalogImage; onClose: () => void }) {
  const { t } = useT()
  const updateImage = useEventsStore(s => s.updateImage)
  const [name, setName] = useState(image.customName ?? '')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('picker.rename')}</DialogTitle>
          <DialogDescription className="truncate">{image.originalName}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              await updateImage(image.id, { customName: name.trim() || null })
              onClose()
            } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
          }}
        >
          <Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={imageTitle(image)} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}{t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MoveDialog({ image, onClose }: { image: CatalogImage; onClose: () => void }) {
  const { t } = useT()
  const moveImage = useEventsStore(s => s.moveImage)
  const locations = useEventsStore(s => s.currentEvent?.locations ?? [])
  const [target, setTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const groups = locations
    .map(l => ({ loc: l, booths: (l.booths ?? []).filter(b => b.id !== image.boothId && b.canEdit !== false) }))
    .filter(g => g.booths.length)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('catalog.moveTitle')}</DialogTitle>
          <DialogDescription>{t('catalog.moveDesc')}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 max-h-[50vh] overflow-y-auto px-1">
          {groups.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{t('catalog.noOtherBooths')}</p>}
          {groups.map(({ loc, booths }) => (
            <div key={loc.id} className="mb-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">{loc.name}</div>
              <div className="flex flex-col gap-1">
                {booths.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setTarget(b.id)}
                    className={cn(
                      'flex h-11 items-center gap-2 rounded-lg border px-3 text-left text-sm',
                      target === b.id ? 'border-sky bg-sky/10' : 'border-border-soft hover:border-border',
                    )}
                  >
                    <span className="flex-1 truncate font-medium">{b.name}</span>
                    {b.boothNr && <span className="mono text-xs text-muted-foreground">{b.boothNr}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            disabled={!target || busy}
            onClick={async () => {
              if (!target) return
              setBusy(true)
              try {
                await moveImage(image.id, image.boothId, target)
                onClose()
              } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
            }}
          >
            {busy && <Loader2 className="size-4 animate-spin" />}{t('picker.move')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
