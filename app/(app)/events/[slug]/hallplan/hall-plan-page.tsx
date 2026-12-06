'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronLeft, Compass, ImageUp, Plus, RotateCw, ScanText } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { useAuth } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { useEvents, useEventsStore, type Booth } from '@/stores/events'
import { useLoadEvent } from '@/hooks/use-load-event'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { HallPlan } from '@/components/hallplan/hall-plan'
import { BoothPanel } from '@/components/hallplan/booth-panel'
import { BoothDialog } from '@/components/hallplan/booth-dialog'
import { FloorPlanDialog } from '@/components/hallplan/floor-plan-dialog'
import { OcrSetupDialog } from '@/components/hallplan/ocr-setup-dialog'
import { hallFromBoothNr, planPages, type Rect } from '@/components/hallplan/layout'

export function HallPlanPage({ slug }: { slug: string }) {
  const { t } = useT()
  const { event, status } = useLoadEvent(slug)

  useEffect(() => {
    if (event?.name) document.title = `${t('hallplan.title')} — ${event.name}`
  }, [event?.name, t])

  if (status === 'loading' && !event) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
        <Skeleton className="mb-4 h-4 w-32" />
        <Skeleton className="mb-4 h-10 w-64" />
        <Skeleton className="h-[62vh] rounded-2xl" />
      </div>
    )
  }
  if (!event) {
    const error = status === 'error'
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
        <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent"><Compass className="size-7 text-conv" /></div>
        <h1 className="text-xl font-bold">{error ? t('event.loadFailed') : t('event.notFound')}</h1>
        {!error && <p className="mt-1 text-sm text-muted-foreground">{t('event.notFoundDesc')}</p>}
        <div className="mt-6 flex gap-2">
          {error && (
            <Button variant="outline" onClick={() => useEventsStore.getState().fetchEvent(slug).catch(e => toast.error(errorMessage(e)))}>
              <RotateCw />{t('event.retry')}
            </Button>
          )}
          <Button asChild className="grad-primary font-semibold"><Link href="/">{t('event.allEvents')}</Link></Button>
        </div>
      </div>
    )
  }
  return <HallPlanLoaded />
}

function HallPlanLoaded() {
  const { t, locale } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const store = useEvents()
  const { isLoggedIn } = useAuth()
  const setFab = useUiStore(s => s.setFab)
  const event = store.currentEvent!
  const slug = event.slug ?? event.id
  const locations = useMemo(() => event.locations ?? [], [event.locations])
  const canEdit = !!event.canEdit
  const canMark = isLoggedIn && !!event.viewerPersonId

  const hallParam = params.get('hall')
  const location = locations.find(l => l.id === hallParam) ?? locations[0]
  const setHall = (id: string) => {
    setSelectedId(null)
    router.replace(`/events/${slug}/hallplan?hall=${id}`, { scroll: false })
  }

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [floorOpen, setFloorOpen] = useState(false)
  const [ocrOpen, setOcrOpen] = useState(false)
  const [boothDlg, setBoothDlg] = useState<{ booth?: Booth; prefill?: { boothNr?: string; hallNr?: string; rect?: Rect } } | null>(null)
  const [deleting, setDeleting] = useState<Booth | null>(null)

  const selected = location?.booths?.find(b => b.id === selectedId) ?? null
  const hasPlan = !!location && planPages(location).length > 0
  const boothHref = (b: Booth) => `/events/${slug}/booth/${b.slug ?? b.id}`

  // Mobile "+" → the hall's natural next step for editors.
  useEffect(() => {
    if (!canEdit || !location) { setFab(null); return }
    setFab(hasPlan
      ? { label: t('hallplan.addBooth'), run: () => setBoothDlg({}) }
      : { label: t('upload.uploadFloorPlan'), run: () => setFloorOpen(true) })
    return () => setFab(null)
  }, [canEdit, hasPlan, location, setFab, t])

  const stats = useMemo(() => {
    const booths = location?.booths ?? []
    const products = booths.flatMap(b => b.products ?? [])
    const budget = new Map<string, number>()
    const spent = new Map<string, number>()
    for (const p of products) {
      if (p.price == null) continue
      const line = p.price * (p.quantity || 1)
      budget.set(p.currency, (budget.get(p.currency) ?? 0) + line)
      if (p.isPurchased) spent.set(p.currency, (spent.get(p.currency) ?? 0) + line)
    }
    const fmt = (m: Map<string, number>) => (m.size ? [...m].map(([c, v]) => formatMoney(v, c, locale, 0)).join(' · ') : '—')
    return {
      booths: booths.length,
      products: products.length,
      purchased: products.filter(p => p.isPurchased).length,
      budget: fmt(budget),
      spent: fmt(spent),
    }
  }, [location, locale])

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
      <Link href={`/events/${slug}`} className="mb-3 inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" />{event.name}
      </Link>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold lg:text-3xl">{t('hallplan.title')}</h1>
          {location && <p className="mt-1 text-sm text-muted-foreground">{location.name}</p>}
        </div>
        {canEdit && location && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-10" onClick={() => setFloorOpen(true)}>
              <ImageUp />{location.floorPlanImage ? t('hallplan.replaceFloorPlan') : t('hallplan.floorPlan')}
            </Button>
            <Button variant="outline" className="h-10" onClick={() => setOcrOpen(true)}>
              <ScanText />{t('hallplan.setupHallPlan')}
            </Button>
            <Button className="grad-conv hidden h-10 font-semibold lg:inline-flex" onClick={() => setBoothDlg({})}>
              <Plus />{t('hallplan.addBooth')}
            </Button>
          </div>
        )}
      </div>

      {locations.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center text-sm text-muted-foreground">
          {t('hallplan.noHalls')}
        </div>
      ) : (
        <>
          {/* Hall switcher */}
          {locations.length > 1 && (
            <div className="mb-4 flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border-soft bg-card/60 p-1 scrollbar-none sm:w-fit">
              {locations.map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setHall(l.id)}
                  className={cn(
                    'flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors',
                    l.id === location?.id ? 'bg-conv/15 text-conv shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {l.name}
                  <span className="mono text-[11px] opacity-60">{l.booths?.length ?? 0}</span>
                </button>
              ))}
            </div>
          )}

          {/* Stats */}
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label={t('hallplan.booths')} value={String(stats.booths)} tone="text-conv" />
            <Stat label={t('hallplan.products')} value={String(stats.products)} />
            <Stat label={t('event.purchased')} value={`${stats.purchased}/${stats.products}`} tone="text-bought" />
            <Stat label={t('hallplan.budget')} value={stats.budget} tone="text-planned" />
            <Stat label={t('hallplan.spent')} value={stats.spent} tone="text-bought" className="col-span-2 sm:col-span-1" />
          </div>

          {location && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-4">
              <div className="min-w-0 xl:col-span-3">
                <HallPlan
                  key={location.id}
                  location={location}
                  canEdit={canEdit}
                  selectedBoothId={selectedId}
                  onSelectBooth={setSelectedId}
                  onOpenBooth={b => router.push(boothHref(b))}
                  onAddDetected={(boothNr, rect) => setBoothDlg({ prefill: { boothNr, hallNr: hallFromBoothNr(boothNr), rect } })}
                  onDeleteBooth={setDeleting}
                  onOpenFloorPlan={() => setFloorOpen(true)}
                  onOpenOcr={() => setOcrOpen(true)}
                />
              </div>
              <div className="xl:col-span-1">
                <div className="xl:sticky xl:top-24">
                  <BoothPanel
                    booth={selected}
                    href={selected ? boothHref(selected) : null}
                    canEditBooth={!!selected && (selected.canEdit ?? canEdit)}
                    canDeleteBooth={canEdit}
                    canMark={canMark}
                    onEdit={() => selected && setBoothDlg({ booth: selected })}
                    onDelete={() => selected && setDeleting(selected)}
                    onClose={() => setSelectedId(null)}
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {location && (
        <>
          <FloorPlanDialog open={floorOpen} onOpenChange={setFloorOpen} location={location} />
          <OcrSetupDialog open={ocrOpen} onOpenChange={setOcrOpen} location={location} />
          <BoothDialog
            open={!!boothDlg}
            onOpenChange={o => { if (!o) setBoothDlg(null) }}
            locationId={location.id}
            booth={boothDlg?.booth}
            prefill={boothDlg?.prefill}
            onSaved={b => setSelectedId(b.id)}
          />
        </>
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={o => { if (!o) setDeleting(null) }}
        title={t('hallplan.deleteBoothTitle')}
        description={deleting ? t('hallplan.deleteBooth', { name: deleting.name }) : undefined}
        onConfirm={async () => {
          if (!deleting) return
          try {
            await store.deleteBooth(deleting.id, deleting.locationId)
            if (selectedId === deleting.id) setSelectedId(null)
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}

function Stat({ label, value, tone, className }: { label: string; value: string; tone?: string; className?: string }) {
  return (
    <div className={cn('rounded-2xl border border-border-soft bg-card px-3 py-2.5', className)}>
      <div className={cn('mono truncate text-lg font-bold', tone)} title={value}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}
