'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Booth } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Rect } from './layout'

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  locationId: string
  /** Edit this booth; omit to create. */
  booth?: Booth | null
  /** Create-mode prefill, e.g. from a tapped OCR box (its rect becomes the booth's map position). */
  prefill?: { boothNr?: string; hallNr?: string; rect?: Rect } | null
  onSaved?: (booth: Booth) => void
}

/** Compact add/edit booth form used by the hall plan (detected-box add, header "Add booth", side-panel edit). */
export function BoothDialog({ open, onOpenChange, locationId, booth, prefill, onSaved }: Props) {
  const { t } = useT()
  const createBooth = useEventsStore(s => s.createBooth)
  const updateBooth = useEventsStore(s => s.updateBooth)
  const [form, setForm] = useState({ name: '', boothNr: '', hallNr: '', website: '', notes: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setForm(booth
      ? { name: booth.name, boothNr: booth.boothNr ?? '', hallNr: booth.hallNr ?? '', website: booth.website ?? '', notes: booth.notes ?? '' }
      : { name: '', boothNr: prefill?.boothNr ?? '', hallNr: prefill?.hallNr ?? '', website: '', notes: '' })
  }, [open, booth, prefill])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) return
    setBusy(true)
    const data = {
      name: form.name.trim(),
      boothNr: form.boothNr.trim() || null,
      hallNr: form.hallNr.trim() || null,
      website: form.website.trim() || null,
      notes: form.notes.trim() || null,
    }
    try {
      const r = prefill?.rect
      const saved = booth
        ? await updateBooth(booth.id, data)
        : await createBooth({ ...data, locationId, ...(r ? { mapX: r.x, mapY: r.y, mapW: r.w, mapH: r.h } : {}) })
      onSaved?.(saved)
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{booth ? t('hallplan.editBooth') : t('hallplan.addBooth')}</DialogTitle>
          {!booth && prefill?.boothNr && (
            <DialogDescription>{t('hallplan.addDetectedDesc', { nr: prefill.boothNr })}</DialogDescription>
          )}
        </DialogHeader>
        <form id="hallplan-booth-form" onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="hp-name">{t('hallplan.boothName')} *</Label>
            <Input id="hp-name" autoFocus value={form.name} onChange={set('name')} placeholder={t('addBooth.namePlaceholder')} className="h-11" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="hp-nr">{t('hallplan.boothNumber')}</Label>
              <Input id="hp-nr" value={form.boothNr} onChange={set('boothNr')} placeholder={t('hallplan.boothNrPlaceholder')} className="mono h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hp-hall">{t('hallplan.hall')}</Label>
              <Input id="hp-hall" value={form.hallNr} onChange={set('hallNr')} placeholder={t('hallplan.hallNrPlaceholder')} className="h-11" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hp-web">{t('common.website')}</Label>
            <Input id="hp-web" value={form.website} onChange={set('website')} placeholder="https://…" className="h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hp-notes">{t('common.notes')}</Label>
            <Textarea id="hp-notes" rows={2} value={form.notes} onChange={set('notes')} placeholder={t('hallplan.notesPlaceholder')} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="ghost" className="h-11" disabled={busy} onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="hallplan-booth-form" className="grad-conv h-11 font-semibold" disabled={busy || !form.name.trim()}>
            {busy && <Loader2 className="animate-spin" />}
            {booth ? t('common.save') : t('hallplan.addBooth')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
