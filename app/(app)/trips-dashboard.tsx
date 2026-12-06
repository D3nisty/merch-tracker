'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, LogIn, Compass } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { useEventsStore } from '@/stores/events'
import { useUiStore } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EventCard } from '@/components/events/event-card'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { daysUntil } from '@/lib/format'

type Tab = 'all' | 'travel' | 'convention'

export function TripsDashboard() {
  const { t } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const { isLoggedIn } = useAuth()
  const events = useEventsStore((s) => s.events)
  const fetchEvents = useEventsStore((s) => s.fetchEvents)
  const deleteEvent = useEventsStore((s) => s.deleteEvent)
  const search = useUiStore((s) => s.globalSearch)
  const [loaded, setLoaded] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)

  useEffect(() => {
    fetchEvents().catch((e) => toast.error(errorMessage(e))).finally(() => setLoaded(true))
  }, [fetchEvents, isLoggedIn])

  const typeParam = params.get('type')
  const tab: Tab = typeParam === 'travel' || typeParam === 'convention' ? typeParam : 'all'
  const setTab = (tb: Tab) => router.replace(tb === 'all' ? '/' : `/?type=${tb}`, { scroll: false })

  const counts = useMemo(() => ({
    all: events.length,
    travel: events.filter((e) => e.type === 'travel').length,
    convention: events.filter((e) => e.type === 'convention').length,
  }), [events])

  // Upcoming/ongoing first (soonest start), then undated, then past (most recent first).
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = events.filter((e) => {
      if (tab !== 'all' && e.type !== tab) return false
      if (q && !`${e.name} ${e.location ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
    const rank = (e: typeof list[number]) => {
      if (!e.date) return { g: 1, v: 0 }
      const end = daysUntil(e.dateTo && e.dateTo > e.date ? e.dateTo : e.date)
      return end >= 0 ? { g: 0, v: daysUntil(e.date) } : { g: 2, v: -end }
    }
    return [...list].sort((a, b) => { const ra = rank(a), rb = rank(b); return ra.g - rb.g || ra.v - rb.v })
  }, [events, tab, search])

  const totals = useMemo(() => events.reduce((acc, e) => ({
    bought: acc.bought + (e.purchasedProducts ?? 0),
    items: acc.items + (e.totalProducts ?? 0),
  }), { bought: 0, items: 0 }), [events])

  const tabs: { key: Tab; label: string }[] = [
    { key: 'all', label: t('events.all') },
    { key: 'travel', label: t('events.travel') },
    { key: 'convention', label: t('events.conventions') },
  ]

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold lg:text-3xl">{t('events.tripsTitle')}</h1>
          {events.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              {events.length === 1 ? t('events.tripCountOne') : t('events.tripCountOther', { n: events.length })} ·{' '}
              <span className="mono font-semibold text-bought">{totals.bought}/{totals.items}</span> {t('event.purchased')}
            </p>
          )}
        </div>
        <div className="flex rounded-xl border border-border-soft bg-card/60 p-1">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              onClick={() => setTab(tb.key)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors',
                tab === tb.key ? 'bg-accent text-accent-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tb.label}
              <span className="mono text-[11px] opacity-60">{counts[tb.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8">
        {!loaded && events.length === 0 ? (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-border py-20 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent"><Compass className="size-7 text-sky" /></div>
            <h2 className="text-lg font-semibold">{t('events.noEvents')}</h2>
            <p className="mb-6 mt-1 max-w-sm text-sm text-muted-foreground">{t('events.noEventsDesc')}</p>
            {isLoggedIn ? (
              <Button asChild className="grad-primary font-semibold"><Link href="/events/create"><Plus />{t('events.createEvent')}</Link></Button>
            ) : (
              <Button asChild variant="outline"><Link href="/login"><LogIn />{t('nav.login')}</Link></Button>
            )}
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((e) => <EventCard key={e.id} event={e} onDelete={setDeleteId} />)}
            {isLoggedIn && (
              <Link
                href="/events/create"
                className="flex min-h-56 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border text-muted-foreground transition-colors hover:border-sky/50 hover:bg-accent/30 hover:text-foreground"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-muted"><Plus className="size-5" /></span>
                <span className="text-sm font-semibold">{t('nav.newEvent')}</span>
              </Link>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => { if (!o) setDeleteId(null) }}
        title={t('events.deleteTitle')}
        description={t('events.deleteDesc')}
        onConfirm={async () => {
          if (!deleteId) return
          try { await deleteEvent(deleteId) } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}
