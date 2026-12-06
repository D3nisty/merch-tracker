'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Loader2, QrCode, XCircle } from 'lucide-react'
import { useT } from '@/lib/i18n'
import type { Booth, Location } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

type QrScannerInst = InstanceType<typeof import('qr-scanner').default>

// ── URL matching (kept identical to the legacy QrScannerModal rules) ──────────
export function normUrl(s: string | null | undefined): string {
  if (!s) return ''
  return s.trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '')
}

function lastPathSegment(url: string): string {
  const norm = normUrl(url)
  if (!norm) return ''
  const afterHost = norm.split('?')[0]?.split('#')[0] ?? ''
  const parts = afterHost.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

/**
 * (1) exact normalised website match, (2) startsWith either direction,
 * (3) last path segment vs booth slug (exact), then booth name (substring).
 */
export function findBoothByUrl(rawUrl: string, locations: Location[]): Booth | null {
  const target = normUrl(rawUrl)
  if (!target) return null
  const all = locations.flatMap((l) => l.booths ?? [])
  for (const b of all) if (b.website && normUrl(b.website) === target) return b
  for (const b of all) {
    const w = normUrl(b.website)
    if (w && (target.startsWith(w) || w.startsWith(target))) return b
  }
  const seg = lastPathSegment(rawUrl)
  if (seg) {
    for (const b of all) if (b.slug && b.slug.toLowerCase() === seg) return b
    for (const b of all) if (b.name.toLowerCase().includes(seg)) return b
  }
  return null
}

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  eventSlug: string
  locations: Location[]
}

/** Camera QR scanner → jump to the matching booth. Browser-only (qr-scanner is imported lazily). */
export function QrScannerDialog({ open, onOpenChange, eventSlug, locations }: Props) {
  const { t } = useT()
  const router = useRouter()
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const scannerRef = useRef<QrScannerInst | null>(null)
  const lastHandled = useRef(0)
  const locationsRef = useRef(locations)
  locationsRef.current = locations
  const [state, setState] = useState<'idle' | 'starting' | 'scanning' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noMatchUrl, setNoMatchUrl] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const stop = useCallback(() => {
    const s = scannerRef.current
    if (s) {
      try { s.stop() } catch { /* noop */ }
      try { s.destroy() } catch { /* noop */ }
      scannerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!open || !video) return
    let cancelled = false
    setErrorMsg(null)
    setNoMatchUrl(null)
    setState('starting')

    const handleScan = (data: string) => {
      const now = Date.now()
      if (now - lastHandled.current < 800) return
      lastHandled.current = now
      const booth = findBoothByUrl(data, locationsRef.current)
      if (booth) {
        stop()
        setState('idle')
        onOpenChange(false)
        router.push(`/events/${eventSlug}/booth/${booth.slug || booth.id}`)
      } else {
        setNoMatchUrl(data)
      }
    }

    ;(async () => {
      try {
        const QrScanner = (await import('qr-scanner')).default
        if (cancelled) return
        if (!(await QrScanner.hasCamera())) {
          if (!cancelled) { setState('error'); setErrorMsg(t('qrscan.noCamera')) }
          return
        }
        if (cancelled) return
        const scanner = new QrScanner(video, (r) => handleScan(r.data), {
          highlightScanRegion: true,
          highlightCodeOutline: true,
          preferredCamera: 'environment',
          maxScansPerSecond: 5,
        })
        scannerRef.current = scanner
        await scanner.start()
        if (cancelled) { stop(); return }
        setState('scanning')
      } catch (e) {
        if (cancelled) return
        setState('error')
        setErrorMsg(e instanceof Error ? e.message : String(e))
      }
    })()

    return () => { cancelled = true; stop(); setState('idle') }
  }, [open, video, attempt, eventSlug, onOpenChange, router, stop, t])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="size-5 text-conv" />
            {t('qrscan.title')}
          </DialogTitle>
          <DialogDescription>{t('qrscan.hint')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative aspect-square overflow-hidden rounded-xl bg-black">
            <video ref={setVideo} className="size-full object-cover" playsInline muted />
            {state !== 'scanning' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-sm text-white/80">
                {state === 'starting' && <><Loader2 className="size-6 animate-spin" />{t('qrscan.starting')}</>}
                {state === 'error' && <><XCircle className="size-6 text-must" />{t('qrscan.errorTitle')}</>}
              </div>
            )}
          </div>

          {noMatchUrl && state === 'scanning' && (
            <div className="flex gap-2.5 rounded-xl border border-planned/30 bg-planned/10 p-3 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-planned" />
              <div className="min-w-0">
                <div className="font-semibold text-planned">{t('qrscan.noMatchTitle')}</div>
                <div className="mono mt-0.5 break-all text-xs text-muted-foreground">{noMatchUrl}</div>
              </div>
            </div>
          )}

          {state === 'error' && (
            <>
              {errorMsg && (
                <div className="flex gap-2.5 rounded-xl border border-must/30 bg-must/10 p-3 text-sm">
                  <XCircle className="mt-0.5 size-4 shrink-0 text-must" />
                  <div className="min-w-0">
                    <div className="font-semibold text-must">{t('qrscan.errorTitle')}</div>
                    <div className="mt-0.5 break-words text-xs text-muted-foreground">{errorMsg}</div>
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
                <Button className="grad-conv font-semibold" onClick={() => setAttempt((a) => a + 1)}>{t('qrscan.retry')}</Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
