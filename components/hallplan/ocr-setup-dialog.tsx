'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Cpu, Info, Loader2, Map as MapIcon, RotateCw, ScanText, X, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import type { Worker as TesseractWorker } from 'tesseract.js'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { useEventsStore, type DetectedBooth, type Location } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { measureImage, planPages, type PlanEntry } from './layout'

type Status = 'existing' | 'pending' | 'uploading' | 'analyzing' | 'done' | 'error'

interface PageRow {
  id: string
  path: string
  naturalWidth: number
  naturalHeight: number
  booths: PlanEntry[]
  status: Status
  /** Saved page queued for (re-)analysis — keeps its manual entries, falls back to its old boxes on error. */
  rerun?: boolean
  original?: PlanEntry[]
  file?: File
  preview: string
  errorMsg?: string
}

// ── Booth number pattern (unchanged from legacy) ─────────────────────────
// Matches: "10L13", "L13", "K24", "10N02", "10M21" etc.
const BOOTH_PATTERN = /^(\d{1,2})?([A-Z]{1,2})(\d{2,3})$/i

function parseBoothText(text: string): string | null {
  const s = text.trim().replace(/\s+/g, '')
  if (BOOTH_PATTERN.test(s)) return s.toUpperCase()
  return null
}

type OcrWord = { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }

/**
 * Vanilla Tesseract output → booth boxes. Deliberately the legacy pipeline:
 * no preprocessing, default PSM, no whitelist, confidence ≥ 28, plus merging
 * adjacent same-line word pairs ("10N" + "18" → "10N18"). Preprocessing and
 * PSM tweaks were tried and regressed accuracy on real floor plans.
 */
function extractBooths(words: OcrWord[]): DetectedBooth[] {
  const detected: DetectedBooth[] = []
  const seen = new Set<string>()
  const goodWords = words.filter(w => w.confidence >= 28)
  const candidates = goodWords.map(w => ({ text: w.text, bbox: w.bbox }))

  for (let i = 0; i < goodWords.length - 1; i++) {
    const w1 = goodWords[i]!
    const w2 = goodWords[i + 1]!
    const midY1 = (w1.bbox.y0 + w1.bbox.y1) / 2
    const midY2 = (w2.bbox.y0 + w2.bbox.y1) / 2
    const lineHeight = w1.bbox.y1 - w1.bbox.y0
    const sameLine = Math.abs(midY1 - midY2) < lineHeight * 0.9
    const closeH = w2.bbox.x0 - w1.bbox.x1 < 24
    if (sameLine && closeH) {
      candidates.push({
        text: w1.text + w2.text,
        bbox: {
          x0: Math.min(w1.bbox.x0, w2.bbox.x0),
          y0: Math.min(w1.bbox.y0, w2.bbox.y0),
          x1: Math.max(w1.bbox.x1, w2.bbox.x1),
          y1: Math.max(w1.bbox.y1, w2.bbox.y1),
        },
      })
    }
  }

  for (const { text, bbox } of candidates) {
    const boothNr = parseBoothText(text)
    if (!boothNr || seen.has(boothNr)) continue
    seen.add(boothNr)
    const { x0, y0, x1, y1 } = bbox
    const padX = Math.round((x1 - x0) * 0.2)
    const padY = Math.round((y1 - y0) * 0.6)
    detected.push({ boothNr, x: Math.max(0, x0 - padX), y: Math.max(0, y0 - padY), w: (x1 - x0) + padX * 2, h: (y1 - y0) + padY * 2 })
  }
  return detected
}

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  location: Location
}

/** Port of HallPlanSetupModal: add/remove plan pages and OCR them for booth numbers + positions. */
export function OcrSetupDialog({ open, onOpenChange, location }: Props) {
  const { t } = useT()
  const updateLocation = useEventsStore(s => s.updateLocation)
  const [rows, setRows] = useState<PageRow[]>([])
  const [saving, setSaving] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const objectUrls = useRef<string[]>([])

  useEffect(() => {
    if (!open) return
    setRows(planPages(location).map(p => ({
      id: p.virtual ? crypto.randomUUID() : p.id,
      path: p.path, naturalWidth: p.naturalWidth, naturalHeight: p.naturalHeight,
      booths: p.booths, status: 'existing', preview: p.path,
    })))
    // Only re-seed when the dialog opens, not on every store update while it's open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  useEffect(() => () => { objectUrls.current.forEach(u => URL.revokeObjectURL(u)) }, [])

  const patch = (id: string, p: Partial<PageRow>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...p } : r)))

  function addFiles(files: FileList | null) {
    if (!files?.length) return
    const add: PageRow[] = []
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue
      const preview = URL.createObjectURL(file)
      objectUrls.current.push(preview)
      add.push({ id: crypto.randomUUID(), file, path: '', naturalWidth: 0, naturalHeight: 0, booths: [], status: 'pending', preview })
    }
    setRows(rs => [...rs, ...add])
  }

  async function processRow(row: PageRow, worker: TesseractWorker) {
    let { path, naturalWidth, naturalHeight } = row
    try {
      if (row.file) {
        patch(row.id, { status: 'uploading', errorMsg: undefined })
        const fd = new FormData()
        fd.append('locationId', location.id)
        fd.append('image', row.file)
        fd.append('asPage', '1') // a layout page — leave the hall's floorPlanImage alone
        path = (await api<{ path: string }>('/api/upload/floorplan', { method: 'POST', body: fd })).path
      }
      if (!naturalWidth || !naturalHeight) {
        const d = await measureImage(path)
        naturalWidth = d.w || 800
        naturalHeight = d.h || 1000
      }
      patch(row.id, { status: 'analyzing', path, naturalWidth, naturalHeight })
      const { data } = await worker.recognize(path)
      const detected = extractBooths((data.words ?? []) as OcrWord[])
      // Re-analysis keeps manually placed entries (they carry a boothId).
      const manual = (row.original ?? []).filter(b => b.boothId)
      const manualNrs = new Set(manual.map(b => b.boothNr.toUpperCase()))
      const booths = [...manual, ...detected.filter(d => !manualNrs.has(d.boothNr))]
      const done: PageRow = { ...row, path, naturalWidth, naturalHeight, booths, status: 'done', file: undefined }
      patch(row.id, done)
      return done
    } catch (e) {
      const msg = errorMessage(e, String(e))
      const failed: PageRow = row.rerun
        ? { ...row, status: 'existing', booths: row.original ?? row.booths, rerun: false, errorMsg: msg }
        : { ...row, path, status: 'error', errorMsg: msg }
      patch(row.id, failed)
      return failed
    }
  }

  async function analyzeAndSave() {
    setSaving(true)
    try {
      const final = new Map(rows.map(r => [r.id, r]))
      const pending = rows.filter(r => r.status === 'pending')
      if (pending.length) {
        const { createWorker } = await import('tesseract.js')
        const worker = await createWorker('eng', 1, { logger: () => {} })
        try {
          for (const r of pending) final.set(r.id, await processRow(r, worker))
        } finally {
          await worker.terminate()
        }
      }
      const pages = rows.map(r => final.get(r.id)!).filter(r => r.status === 'existing' || r.status === 'done')
      const layoutData = pages.length
        ? JSON.stringify({ images: pages.map(r => ({ id: r.id, path: r.path, naturalWidth: r.naturalWidth, naturalHeight: r.naturalHeight, booths: r.booths })) })
        : null
      await updateLocation(location.id, { layoutData })
      const failed = rows.map(r => final.get(r.id)!).filter(r => r.errorMsg)
      if (failed.length) toast.error(t('hallSetup.someFailed', { n: failed.length }))
      else {
        toast.success(t('hallSetup.saved'))
        onOpenChange(false)
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const processing = rows.some(r => r.status === 'uploading' || r.status === 'analyzing')
  const locked = processing || saving
  const anyPending = rows.some(r => r.status === 'pending')
  const totalDetected = rows.reduce((s, r) => s + (r.status === 'existing' || r.status === 'done' ? r.booths.length : 0), 0)
  const savedCount = rows.filter(r => r.status === 'existing' || r.status === 'done').length

  return (
    <Dialog open={open} onOpenChange={o => { if (!locked) onOpenChange(o) }}>
      <DialogContent
        className="max-h-[92dvh] overflow-y-auto rounded-2xl sm:max-w-2xl"
        showCloseButton={!locked}
        onInteractOutside={e => { if (locked) e.preventDefault() }}
        onEscapeKeyDown={e => { if (locked) e.preventDefault() }}
      >
        <DialogHeader>
          <DialogTitle>{t('hallSetup.title')} — {location.name}</DialogTitle>
          <DialogDescription>{t('hallSetup.description')}</DialogDescription>
        </DialogHeader>

        <button
          type="button"
          disabled={locked}
          onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); if (!locked) addFiles(e.dataTransfer.files) }}
          className={cn('flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors disabled:opacity-50', dragOver ? 'border-conv bg-conv/10' : 'border-border hover:border-conv/50')}
        >
          <MapIcon className="mb-2 size-8 text-faint" />
          <span className="text-sm font-medium">{t('hallSetup.dropHere')}</span>
          <span className="mt-1 text-xs text-muted-foreground">{t('hallSetup.dropHint')}</span>
        </button>
        <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />

        {rows.length > 0 && (
          <ul className="space-y-2">
            {rows.map(r => {
              const isFloorPlan = r.status === 'existing' && r.path === location.floorPlanImage
              return (
                <li key={r.id} className="flex items-start gap-3 rounded-xl border border-border-soft bg-surface-2 p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.preview} alt="" className="size-16 shrink-0 rounded-lg bg-muted object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.file?.name ?? r.path.split('/').pop()}</p>
                    <div className="mt-0.5 text-xs">
                      {r.status === 'existing' && (
                        <span className="text-muted-foreground">
                          {r.booths.length} {t('hallSetup.detected')} · {t('hallSetup.alreadySaved')}
                          {r.naturalWidth > 0 && <span className="mono ml-1 text-faint">({r.naturalWidth}×{r.naturalHeight})</span>}
                        </span>
                      )}
                      {r.status === 'pending' && <span className="text-conv">{r.rerun ? t('hallSetup.queuedRerun') : t('hallSetup.readyToAnalyze')}</span>}
                      {r.status === 'uploading' && <span className="text-sky">{t('hallSetup.uploading')}</span>}
                      {r.status === 'analyzing' && <span className="flex items-center gap-1 text-planned"><Cpu className="size-3 animate-pulse" />{t('hallSetup.runningOcr')}</span>}
                      {r.status === 'done' && (
                        <span className="text-bought">
                          {r.booths.length} {t('hallSetup.detected')}
                          {r.naturalWidth > 0 && <span className="mono ml-1 text-faint">({r.naturalWidth}×{r.naturalHeight})</span>}
                        </span>
                      )}
                      {r.errorMsg && <p className="mt-0.5 text-must">{t('hallSetup.error')}: {r.errorMsg}</p>}
                    </div>
                    {(r.status === 'done' || r.status === 'existing') && r.booths.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {r.booths.slice(0, 20).map((b, i) => (
                          <span key={`${b.boothNr}-${i}`} className="mono rounded bg-conv/15 px-1.5 py-0.5 text-[11px] text-conv">{b.boothNr || '·'}</span>
                        ))}
                        {r.booths.length > 20 && <span className="text-[11px] text-faint">{t('hallSetup.more', { n: r.booths.length - 20 })}</span>}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {(r.status === 'uploading' || r.status === 'analyzing') && <Loader2 className="size-5 animate-spin text-planned" />}
                    {r.status === 'done' && <CheckCircle2 className="size-5 text-bought" />}
                    {r.status === 'error' && <XCircle className="size-5 text-must" />}
                    {r.status === 'existing' && !locked && (
                      <Button
                        size="icon" variant="ghost" className="size-10"
                        title={t('hallSetup.rerun')} aria-label={t('hallSetup.rerun')}
                        onClick={() => patch(r.id, { status: 'pending', rerun: true, original: r.booths, errorMsg: undefined })}
                      >
                        {r.booths.length ? <RotateCw /> : <ScanText />}
                      </Button>
                    )}
                    {!locked && !isFloorPlan && (
                      <Button
                        size="icon" variant="ghost" className="size-10 text-must hover:text-must"
                        aria-label={t('upload.removeFile')}
                        onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {totalDetected > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-conv/30 bg-conv/10 p-3 text-sm text-conv">
            <CheckCircle2 className="size-4 shrink-0" />
            {totalDetected} {t('hallSetup.detected')} ({savedCount})
          </div>
        )}

        <div className="flex gap-2 rounded-xl border border-sky/25 bg-sky/10 p-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-sky" />
          <div><p className="font-semibold text-foreground">{t('hallSetup.howItWorks')}</p><p className="mt-0.5">{t('hallSetup.howItWorksDesc')}</p></div>
        </div>

        <DialogFooter>
          <Button variant="ghost" className="h-11" disabled={locked} onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button className={cn('h-11 font-semibold', anyPending ? 'grad-conv' : '')} disabled={locked} onClick={() => void analyzeAndSave()}>
            {locked ? <Loader2 className="animate-spin" /> : anyPending ? <Cpu /> : <CheckCircle2 />}
            {anyPending ? t('hallSetup.analyzeAndSave') : t('hallSetup.saveLayout')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
