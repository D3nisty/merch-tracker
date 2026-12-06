'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Booth } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export const SHOP_CATEGORIES = ['Figure', 'Artbook', 'Manga', 'CD / Music', 'Camera', 'Electronics', 'Clothes', 'Accessories', 'Stationery', 'Food', 'Restaurant', 'Toy', 'Game']

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  locationId: string
  eventType: 'convention' | 'travel'
  /** Hall-plan placement (percent coordinates) when creating from the map. */
  initialMapX?: number | null
  initialMapY?: number | null
  /** Pre-fill the booth number (e.g. picked from OCR-detected booths). */
  prefillBoothNr?: string
  onCreated?: (booth: Booth) => void
}

/** Add a booth (convention) or shop/stop (travel) to a location. */
export function AddBoothDialog({ open, onOpenChange, locationId, eventType, initialMapX, initialMapY, prefillBoothNr, onCreated }: Props) {
  const { t } = useT()
  const createBooth = useEventsStore((s) => s.createBooth)
  const conv = eventType === 'convention'

  const [name, setName] = useState('')
  const [boothNr, setBoothNr] = useState('')
  const [hallNr, setHallNr] = useState('')
  const [website, setWebsite] = useState('')
  const [notes, setNotes] = useState('')
  const [categories, setCategories] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && prefillBoothNr) setBoothNr(prefillBoothNr)
  }, [open, prefillBoothNr])

  function toggleCategory(cat: string) {
    setCategories((c) => (c.includes(cat) ? c.filter((x) => x !== cat) : [...c, cat]))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    try {
      const created = await createBooth({
        locationId,
        name: name.trim(),
        boothNr: boothNr || null,
        hallNr: hallNr || null,
        website: website || null,
        notes: notes || null,
        shopCategory: categories.length ? categories.join(',') : null,
        personId: usePersonsStore.getState().currentPersonId ?? null,
        mapX: initialMapX ?? null,
        mapY: initialMapY ?? null,
        mapW: 5,
        mapH: 4,
      })
      onOpenChange(false)
      setName(''); setBoothNr(''); setHallNr(''); setWebsite(''); setNotes(''); setCategories([])
      onCreated?.(created)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const title = conv ? t('addBooth.title') : t('addBooth.titleShop')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        <form id="add-booth-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="booth-name">{t('common.name')} *</Label>
            <Input
              id="booth-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={conv ? t('addBooth.namePlaceholder') : t('addBooth.namePlaceholderShop')}
              className="h-10"
            />
          </div>

          {conv && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="booth-hall">{t('booth.hallNrLabel')}</Label>
                <Input id="booth-hall" value={hallNr} onChange={(e) => setHallNr(e.target.value)} placeholder={t('addBooth.hallNrPlaceholder')} className="h-10" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="booth-nr">{t('booth.boothNrLabel')}</Label>
                <Input id="booth-nr" value={boothNr} onChange={(e) => setBoothNr(e.target.value)} placeholder={t('addBooth.boothNrPlaceholder')} className="h-10" />
              </div>
            </div>
          )}

          {!conv && (
            <div className="space-y-1.5">
              <Label>{t('booth.categoriesLabel')}</Label>
              <div className="flex flex-wrap gap-1.5">
                {SHOP_CATEGORIES.map((cat) => {
                  const on = categories.includes(cat)
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                        on ? 'border-sky bg-sky/15 text-sky' : 'border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {cat}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="booth-web">{t('common.website')}</Label>
            <Input id="booth-web" type="url" inputMode="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="booth-notes">{t('common.notes')}</Label>
            <Textarea id="booth-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="add-booth-form" disabled={submitting || !name.trim()} className={cn('font-semibold', conv ? 'grad-conv' : 'grad-primary')}>
            {submitting && <Loader2 className="animate-spin" />}
            {t('common.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
