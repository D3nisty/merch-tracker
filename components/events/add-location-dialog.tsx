'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Location } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

type LocType = Location['type']

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  eventId: string
  eventType: 'convention' | 'travel'
}

/** Add a hall/area (convention) or country/city/district/area (travel). */
export function AddLocationDialog({ open, onOpenChange, eventId, eventType }: Props) {
  const { t } = useT()
  const createLocation = useEventsStore((s) => s.createLocation)
  const conv = eventType === 'convention'
  const defaultType: LocType = conv ? 'hall' : 'city'

  const [type, setType] = useState<LocType>(defaultType)
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const typeOptions: { value: LocType; label: string }[] = conv
    ? [
        { value: 'hall', label: t('event.hallType') },
        { value: 'area', label: t('event.areaType') },
      ]
    : [
        { value: 'country', label: t('event.countryType') },
        { value: 'city', label: t('event.cityType') },
        { value: 'district', label: t('event.districtType') },
        { value: 'area', label: t('event.areaType') },
      ]

  function reset() {
    setType(defaultType); setName(''); setNotes(''); setDateFrom(''); setDateTo('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    try {
      await createLocation({
        eventId,
        name: name.trim(),
        type,
        notes: notes || null,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
      })
      onOpenChange(false)
      reset()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{conv ? t('event.addHall') : t('event.addLocation')}</DialogTitle>
          <DialogDescription className="sr-only">{conv ? t('event.addHall') : t('event.addLocation')}</DialogDescription>
        </DialogHeader>
        <form id="add-location-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>{t('common.type')}</Label>
            <div className="flex flex-wrap gap-1.5">
              {typeOptions.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setType(o.value)}
                  className={cn(
                    'h-9 rounded-lg border px-3.5 text-sm font-medium transition-colors',
                    type === o.value
                      ? conv ? 'border-conv bg-conv/15 text-conv' : 'border-sky bg-sky/15 text-sky'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="loc-name">{t('common.name')} *</Label>
            <Input
              id="loc-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={conv ? t('addLocation.hallPlaceholder') : t('addLocation.travelPlaceholder')}
              className="h-10"
            />
          </div>
          {!conv && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="loc-from">{t('common.from')}</Label>
                <Input id="loc-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-10" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="loc-to">{t('common.to')}</Label>
                <Input id="loc-to" type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} className="h-10" />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="loc-notes">{t('common.notes')}</Label>
            <Textarea id="loc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="add-location-form" disabled={submitting || !name.trim()} className={cn('font-semibold', conv ? 'grad-conv' : 'grad-primary')}>
            {submitting && <Loader2 className="animate-spin" />}
            {t('common.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
