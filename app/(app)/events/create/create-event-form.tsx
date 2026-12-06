'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Ticket, Plane, Loader2, Globe, Lock, Check, FileSpreadsheet } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { useEventsStore } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { ImportTravelDialog } from '@/components/travel/import-travel-dialog'

type EventType = 'convention' | 'travel'

export function CreateEventForm() {
  const { t } = useT()
  const router = useRouter()
  const createEvent = useEventsStore((s) => s.createEvent)

  const [type, setType] = useState<EventType>('convention')
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')
  const [isPublic, setIsPublic] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [showImport, setShowImport] = useState(false)

  // Visibility default comes from the admin-configurable instance setting.
  useEffect(() => {
    api<{ defaultPublic?: boolean }>('/api/settings/public').then((s) => setIsPublic(!!s.defaultPublic)).catch(() => {})
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError(t('createEvent.nameRequired')); return }
    setSubmitting(true)
    setError('')
    try {
      const created = await createEvent({
        name: name.trim(),
        type,
        date: date || null,
        // Server also normalises, but only send an end date strictly after the start.
        dateTo: dateTo && date && dateTo > date ? dateTo : null,
        location: location || null,
        description: description || null,
        isPublic,
      })
      router.push(`/events/${created.slug ?? created.id}`)
    } catch (err) {
      setError(errorMessage(err, t('createEvent.failedCreate')))
      setSubmitting(false)
    }
  }

  const types: { value: EventType; label: string; desc: string; icon: React.ElementType; accent: string }[] = [
    { value: 'convention', label: t('createEvent.conventionLabel'), desc: t('createEvent.conventionDesc'), icon: Ticket, accent: 'conv' },
    { value: 'travel', label: t('createEvent.travelLabel'), desc: t('createEvent.travelDesc'), icon: Plane, accent: 'sky' },
  ]
  const conv = type === 'convention'

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 lg:py-10">
      <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />{t('common.back')}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold lg:text-3xl">{t('createEvent.title')}</h1>
        <Button type="button" variant="outline" className="h-10 border-sky/40 text-sky hover:bg-sky/10 hover:text-sky" onClick={() => setShowImport(true)}>
          <FileSpreadsheet />{t('import.button')}
        </Button>
      </div>
      <ImportTravelDialog open={showImport} onOpenChange={setShowImport} />

      <form onSubmit={submit} className="mt-8 space-y-8">
        <fieldset>
          <legend className="mb-3 text-sm font-semibold">{t('createEvent.eventType')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {types.map((o) => {
              const active = type === o.value
              const Icon = o.icon
              return (
                <button
                  type="button"
                  key={o.value}
                  onClick={() => setType(o.value)}
                  className={cn(
                    'relative flex items-start gap-3 rounded-xl border p-4 text-left transition-all',
                    active
                      ? o.accent === 'conv' ? 'border-conv bg-conv/10 ring-1 ring-conv' : 'border-sky bg-sky/10 ring-1 ring-sky'
                      : 'border-border hover:border-border hover:bg-muted/40',
                  )}
                >
                  <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', active ? (o.accent === 'conv' ? 'grad-conv' : 'grad-primary') : 'bg-muted text-muted-foreground')}>
                    <Icon className="size-5" />
                  </span>
                  <span>
                    <span className="block font-semibold">{o.label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{o.desc}</span>
                  </span>
                  {active && <Check className={cn('absolute right-3 top-3 size-4', o.accent === 'conv' ? 'text-conv' : 'text-sky')} />}
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="space-y-5 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
          <div className="space-y-1.5">
            <Label htmlFor="name">{t('createEvent.eventName')} *</Label>
            <Input id="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('createEvent.namePlaceholder')} className="h-10" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="from">{t('common.from')}</Label>
              <Input id="from" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="to">{t('common.to')}</Label>
              <Input id="to" type="date" value={dateTo} min={date || undefined} onChange={(e) => setDateTo(e.target.value)} className="h-10" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="loc">{conv ? t('createEvent.venueCity') : t('createEvent.countryRegion')}</Label>
            <Input id="loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={conv ? t('createEvent.venuePlaceholder') : t('createEvent.countryPlaceholder')} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="desc">{t('common.description')}</Label>
            <Textarea id="desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('createEvent.descriptionPlaceholder')} />
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border-soft bg-surface-2 px-4 py-3">
            <span className="flex items-center gap-2.5 text-sm">
              {isPublic ? <Globe className="size-4 text-sky" /> : <Lock className="size-4 text-muted-foreground" />}
              {t('sharing.publicEvent')}
            </span>
            <Switch checked={isPublic} onCheckedChange={setIsPublic} />
          </label>
        </div>

        {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => router.back()}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={submitting} className={cn('min-w-32 font-semibold', conv ? 'grad-conv' : 'grad-primary')}>
            {submitting && <Loader2 className="animate-spin" />}
            {t('createEvent.title')}
          </Button>
        </div>
      </form>
    </div>
  )
}
