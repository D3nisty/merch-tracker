'use client'

import { useEffect } from 'react'
import { CloudOff, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { flushQueue, useOfflineQueue, useOnline } from '@/lib/offline'
import { useEventsStore } from '@/stores/events'

/** Top-bar pill: offline / changes waiting / syncing. Also drives the sync of queued marks. */
export function OfflineStatus({ className }: { className?: string }) {
  const { t } = useT()
  const online = useOnline()
  const { pending, syncing } = useOfflineQueue()

  // Sync whenever we're back online, on load, and every 30 s while something is waiting.
  useEffect(() => {
    if (!online || pending === 0) return
    let alive = true
    const run = async () => {
      const sent = await flushQueue()
      if (!alive || sent === 0) return
      toast.success(t('offline.synced', { n: sent }))
      // Pull the real state back (other people's marks, server aggregates).
      const ev = useEventsStore.getState().currentEvent
      if (ev) void useEventsStore.getState().fetchEvent(ev.slug ?? ev.id).catch(() => {})
    }
    void run()
    const id = setInterval(run, 30_000)
    return () => { alive = false; clearInterval(id) }
  }, [online, pending, t])

  if (online && pending === 0) return null
  return (
    <span
      role="status"
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold',
        online ? 'border-sky/40 bg-sky/10 text-sky' : 'border-planned/40 bg-planned/10 text-planned',
        className,
      )}
      title={online ? t('offline.pendingHint') : t('offline.offlineHint')}
    >
      {syncing ? <Loader2 className="size-3.5 animate-spin" /> : online ? <RefreshCw className="size-3.5" /> : <CloudOff className="size-3.5" />}
      <span className="max-sm:hidden">{online ? t('offline.pending', { n: pending }) : pending ? t('offline.offlinePending', { n: pending }) : t('offline.offline')}</span>
      {/* Phone: icon + count only, the top bar is narrow. */}
      <span className="sm:hidden">{pending > 0 ? pending : t('offline.offline')}</span>
    </span>
  )
}
