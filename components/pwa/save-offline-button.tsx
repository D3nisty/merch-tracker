'use client'

import { useEffect, useState } from 'react'
import { CloudDownload, CloudCheck, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { saveEventOffline, savedInfo, useOnline, type SavedInfo } from '@/lib/offline'
import { useCurrencyStore } from '@/stores/currency'
import type { Event } from '@/stores/events'

const mb = (b: number) => (b / 1024 / 1024).toFixed(b > 100 * 1024 * 1024 ? 0 : 1)

/** "Save offline": downloads the event's pages, data and pictures for the con hall. */
export function SaveOfflineButton({ event, className }: { event: Event; className?: string }) {
  const { t, locale } = useT()
  const online = useOnline()
  const displayCurrency = useCurrencyStore((s) => s.displayCurrency)
  const [info, setInfo] = useState<SavedInfo | null>(null)
  const [progress, setProgress] = useState<null | { done: number; total: number }>(null)
  useEffect(() => { setInfo(savedInfo(event.id)) }, [event.id])

  const run = async () => {
    if (progress || !online) return
    setProgress({ done: 0, total: 1 })
    try {
      const res = await saveEventOffline(event, displayCurrency ?? null, (done, total) => setProgress({ done, total }))
      setInfo(res)
      toast.success(t('offline.saved'), { description: t('offline.savedDetail', { files: res.files, mb: mb(res.bytes) }) })
    } catch (e) {
      toast.error((e as Error)?.message || t('offline.saveFailed'))
    } finally {
      setProgress(null)
    }
  }

  const when = info ? new Date(info.at).toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : ''
  const title = progress
    ? t('offline.saving')
    : info ? t('offline.savedAt', { when, files: info.files, mb: mb(info.bytes) }) : t('offline.saveHint')
  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0

  return (
    <Button
      variant="outline"
      className={cn(className, 'max-sm:w-10 max-sm:px-0')}
      onClick={run}
      disabled={!!progress || (!online && !info)}
      aria-label={title}
      title={title}
    >
      {progress ? <Loader2 className="animate-spin" /> : info ? <CloudCheck /> : <CloudDownload />}
      <span className="max-sm:sr-only">{progress ? `${pct}%` : info ? t('offline.savedShort') : t('offline.save')}</span>
    </Button>
  )
}
