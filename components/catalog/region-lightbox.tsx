'use client'

import { useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'

type Rect = { x: number; y: number; w: number; h: number }

/**
 * Big, sharp view of one catalog region (or a whole article photo). The crop is
 * cut out of the original upload with CSS, so it stays as sharp as the file is —
 * unlike zooming into the downscaled page in the catalog viewer.
 */
export function RegionLightbox({ open, onOpenChange, src, rect, aspect, title, subtitle, onShowInCatalog }: {
  open: boolean
  onOpenChange: (v: boolean) => void
  src: string
  rect: Rect | null
  aspect: number | null
  title: string
  subtitle?: string
  onShowInCatalog?: () => void
}) {
  const { t } = useT()
  // A little context around the box, clamped to the picture.
  const pad = 1.5
  const r = rect ? (() => {
    const x0 = Math.max(0, rect.x - pad), y0 = Math.max(0, rect.y - pad)
    const x1 = Math.min(100, rect.x + rect.w + pad), y1 = Math.min(100, rect.y + rect.h + pad)
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  })() : null
  // Never blow the crop up beyond 2× its real pixels: past that it only gets blockier.
  const [natW, setNatW] = useState(0)
  const cropPx = natW ? Math.round((natW * (r?.w ?? 100)) / 100) : 0
  const maxW = cropPx ? Math.max(320, cropPx * 2) : 1100
  const ratio = r && aspect ? (Math.max(r.w, 0.5) * aspect) / Math.max(r.h, 0.5) : aspect ?? 1

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="w-auto max-w-[calc(100vw-1rem)] gap-0 overflow-hidden border-border bg-card p-0 sm:max-w-[calc(100vw-2rem)]"
      >
        <div
          className="relative mx-auto overflow-hidden bg-[#05080c]"
          style={{
            aspectRatio: ratio,
            width: `min(calc(100vw - 1rem), calc((100dvh - 9rem) * ${ratio}), ${Math.min(1100, maxW)}px)`,
          }}
          onClick={() => onOpenChange(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={title}
            draggable={false}
            onLoad={e => setNatW(e.currentTarget.naturalWidth)}
            className={r && aspect ? 'pointer-events-none absolute max-w-none select-none' : 'size-full object-contain'}
            style={r && aspect ? {
              width: `${10000 / Math.max(r.w, 0.5)}%`,
              height: `${10000 / Math.max(r.h, 0.5)}%`,
              left: `${(-r.x / Math.max(r.w, 0.5)) * 100}%`,
              top: `${(-r.y / Math.max(r.h, 0.5)) * 100}%`,
            } : undefined}
          />
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onOpenChange(false) }}
            aria-label={t('common.close')}
            className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/75"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-sm font-semibold">{title}</DialogTitle>
            <DialogDescription className="truncate text-xs text-muted-foreground">
              {subtitle || ' '}
              {cropPx > 0 && <span className="mono ml-2 text-faint">{cropPx}×{Math.round(cropPx / ratio)} px</span>}
            </DialogDescription>
          </div>
          {onShowInCatalog && (
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => { onOpenChange(false); onShowInCatalog() }}>
              <ArrowUpRight className="size-4" />{t('shop.showInCatalog')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
