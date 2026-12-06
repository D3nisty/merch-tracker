'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Upload, X, ShoppingBag } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { uniqueOrdered } from '@/lib/merch-constants'
import { useEventsStore, type Booth } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FieldLabel, Pill, sheetDialogClass } from './shared'
import { TagInput } from '@/components/intel/tag-input'
import { DayPicker } from '@/components/intel/day-picker'
import { boothTags, eventDays, tagCounts } from '@/components/intel/intel'

// Booth-level tags (shop categories) — includes "Restaurant" for travel shops.
const DEFAULT_BOOTH_CATS = ['Print', 'Keychain', 'Sticker', 'Acrylic Figure', 'Figure', 'Mousepad', 'Shirt', 'Pin', 'Plush', 'Bag', 'Restaurant', 'Other']

const parseCats = (raw: string | null | undefined) => (raw ?? '').split(',').map((c) => c.trim()).filter(Boolean)

export function EditBoothDialog({ open, onOpenChange, booth, conv }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  booth: Booth
  conv: boolean
}) {
  const { t } = useT()
  const updateBooth = useEventsStore((s) => s.updateBooth)
  const uploadBoothIcon = useEventsStore((s) => s.uploadBoothIcon)
  const event = useEventsStore((s) => s.currentEvent)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [name, setName] = useState('')
  const [hallNr, setHallNr] = useState('')
  const [boothNr, setBoothNr] = useState('')
  const [website, setWebsite] = useState('')
  const [notes, setNotes] = useState('')
  const [cats, setCats] = useState<string[]>([])
  const [customCats, setCustomCats] = useState<string[]>([])
  const [iconPath, setIconPath] = useState('')
  const [draft, setDraft] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [visitDay, setVisitDay] = useState<string | null>(null)

  // Day chips limited to the event's date range; tag suggestions = tags used anywhere in this event.
  const days = useMemo(() => (event ? eventDays(event) : []), [event])
  const tagSuggestions = useMemo(
    () => tagCounts((event?.locations ?? []).flatMap((l) => l.booths ?? [])).map((x) => x.tag),
    [event],
  )

  useEffect(() => {
    if (!open) return
    setName(booth.name)
    setHallNr(booth.hallNr ?? '')
    setBoothNr(booth.boothNr ?? '')
    setWebsite(booth.website ?? '')
    setNotes(booth.notes ?? '')
    setCats(parseCats(booth.shopCategory))
    setIconPath(booth.iconPath ?? '')
    setDraft('')
    setTags(boothTags(booth))
    setVisitDay(booth.visitDay ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, booth.id])

  const pills = useMemo(() => uniqueOrdered(DEFAULT_BOOTH_CATS, cats, customCats), [cats, customCats])
  const toggleCat = (c: string) => setCats((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]))

  function addCustom() {
    const v = draft.trim()
    setDraft('')
    if (!v) return
    if (!pills.includes(v)) setCustomCats((c) => [...c, v])
    if (!cats.includes(v)) setCats((c) => [...c, v])
  }

  async function onIconFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const res = await uploadBoothIcon(booth.id, file)
      setIconPath(res.iconPath)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await updateBooth(booth.id, {
        name: name.trim(),
        hallNr: hallNr.trim() || null,
        boothNr: boothNr.trim() || null,
        website: website.trim() || null,
        notes: notes.trim() || null,
        // Comma-separated string, the format the rest of the app reads.
        shopCategory: cats.length ? cats.join(', ') : null,
        iconPath: iconPath.trim() || null,
        tags,
        visitDay,
      })
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o) }}>
      <DialogContent className={sheetDialogClass}>
        <DialogHeader>
          <DialogTitle>{t('editBooth.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('editBooth.title')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div>
            <FieldLabel>{t('editBooth.icon')}</FieldLabel>
            <div className="flex items-center gap-3">
              <div className={cn('flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl', conv ? 'cover-conv' : 'cover-travel')}>
                {iconPath
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={iconPath} alt="" className="size-full object-cover" />
                  : <ShoppingBag className={cn('size-6', conv ? 'text-conv' : 'text-sky')} />}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <Input value={iconPath} onChange={(e) => setIconPath(e.target.value)} placeholder={t('editBooth.iconUrlPlaceholder')} className="text-xs" />
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? <Loader2 className="animate-spin" /> : <Upload />}{t('editBooth.uploadIcon')}
                  </Button>
                  {iconPath && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setIconPath('')}>
                      <X />{t('editBooth.clearIcon')}
                    </Button>
                  )}
                </div>
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onIconFile} />
            </div>
          </div>

          <div>
            <FieldLabel>{t('common.name')} *</FieldLabel>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>{t('booth.hallNrLabel')}</FieldLabel>
              <Input value={hallNr} onChange={(e) => setHallNr(e.target.value)} />
            </div>
            <div>
              <FieldLabel>{t('booth.boothNrLabel')}</FieldLabel>
              <Input value={boothNr} onChange={(e) => setBoothNr(e.target.value)} />
            </div>
          </div>
          <div>
            <FieldLabel>{t('common.website')}</FieldLabel>
            <Input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
          </div>
          <div>
            <FieldLabel>{t('editBooth.categories')}</FieldLabel>
            <div className="flex flex-wrap items-center gap-1.5">
              {pills.map((c) => <Pill key={c} active={cats.includes(c)} onClick={() => toggleCat(c)} tone={conv ? 'conv' : 'sky'}>{c}</Pill>)}
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }}
                onBlur={addCustom}
                placeholder={`+ ${t('booth.addCustom')}`}
                className="h-8 w-32 text-xs"
              />
            </div>
          </div>
          <div>
            <FieldLabel>{t('intel.tags')}</FieldLabel>
            <TagInput value={tags} onChange={setTags} suggestions={tagSuggestions} tone={conv ? 'conv' : 'sky'} />
          </div>
          {days.length > 1 && (
            <div>
              <FieldLabel>{t('intel.visitDay')}</FieldLabel>
              <DayPicker days={days} value={visitDay} onChange={setVisitDay} anyLabel={t('intel.anyDay')} tone={conv ? 'conv' : 'sky'} />
            </div>
          )}
          <div>
            <FieldLabel>{t('common.notes')}</FieldLabel>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>{t('common.cancel')}</Button>
            <Button type="submit" className={cn('font-bold', conv ? 'grad-conv' : 'grad-primary')} disabled={busy || !name.trim()}>
              {busy && <Loader2 className="animate-spin" />}{t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
