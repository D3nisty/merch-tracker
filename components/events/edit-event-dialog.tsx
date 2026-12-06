'use client'

import { useEffect, useState } from 'react'
import { Globe, Loader2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Event } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'

export function EditEventDialog({ open, onOpenChange, event }: { open: boolean; onOpenChange: (o: boolean) => void; event: Event }) {
  const { t } = useT()
  const updateEvent = useEventsStore((s) => s.updateEvent)
  const conv = event.type === 'convention'

  const [name, setName] = useState(event.name)
  const [date, setDate] = useState(event.date ?? '')
  const [dateTo, setDateTo] = useState(event.dateTo ?? '')
  const [location, setLocation] = useState(event.location ?? '')
  const [description, setDescription] = useState(event.description ?? '')
  const [isPublic, setIsPublic] = useState(!!event.isPublic)
  const [submitting, setSubmitting] = useState(false)

  // Re-seed the form every time the dialog opens so it reflects the latest event.
  useEffect(() => {
    if (!open) return
    setName(event.name)
    setDate(event.date ?? '')
    setDateTo(event.dateTo ?? '')
    setLocation(event.location ?? '')
    setDescription(event.description ?? '')
    setIsPublic(!!event.isPublic)
    // Only on open: the store replaces `event` on every nested change, which
    // would otherwise wipe in-progress edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    try {
      // Only keep an end date strictly after the start (server normalises too).
      const normalisedDateTo = dateTo && date && dateTo > date ? dateTo : null
      await updateEvent(event.id, {
        name: name.trim(),
        date: date || null,
        dateTo: normalisedDateTo,
        location: location || null,
        description: description || null,
        isPublic,
      })
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('event.editTitle')}</DialogTitle>
          <DialogDescription className="sr-only">{t('event.editTitle')}</DialogDescription>
        </DialogHeader>
        <form id="edit-event-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ev-name">{t('common.name')} *</Label>
            <Input id="ev-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ev-loc">{conv ? t('createEvent.venueCity') : t('createEvent.countryRegion')}</Label>
            <Input id="ev-loc" value={location} onChange={(e) => setLocation(e.target.value)} className="h-10" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ev-from">{t('common.from')}</Label>
              <Input id="ev-from" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev-to">{t('common.to')}</Label>
              <Input id="ev-to" type="date" value={dateTo} min={date || undefined} disabled={!date} onChange={(e) => setDateTo(e.target.value)} className="h-10" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ev-desc">{t('common.description')}</Label>
            <Textarea id="ev-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <label
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors',
              isPublic ? 'border-bought/40 bg-bought/5' : 'border-border-soft bg-surface-2',
            )}
          >
            <Switch checked={isPublic} onCheckedChange={setIsPublic} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-semibold">
                {isPublic ? <Globe className="size-4 text-bought" /> : <Lock className="size-4 text-muted-foreground" />}
                {isPublic ? t('sharing.publicEvent') : t('sharing.private')}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{t('sharing.publicDesc')}</span>
            </span>
          </label>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="edit-event-form" disabled={submitting || !name.trim()} className={cn('font-semibold', conv ? 'grad-conv' : 'grad-primary')}>
            {submitting && <Loader2 className="animate-spin" />}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
