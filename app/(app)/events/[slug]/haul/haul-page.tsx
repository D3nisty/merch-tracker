'use client'

import Link from 'next/link'
import { Compass, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { useEventsStore } from '@/stores/events'
import { useLoadEvent } from '@/hooks/use-load-event'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { HaulView } from '@/components/haul/haul-view'

export function HaulPage({ slug }: { slug: string }) {
  const { t } = useT()
  const { event, status } = useLoadEvent(slug)

  if (status === 'loading' && !event) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
        <Skeleton className="mb-3 h-4 w-32" />
        <Skeleton className="mb-5 h-9 w-56" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-xl" />)}
        </div>
      </div>
    )
  }
  if (!event) {
    const error = status === 'error'
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
        <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent"><Compass className="size-7 text-sky" /></div>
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
  return <HaulView />
}
