'use client'

import {
  createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle,
  useLayoutEffect, useRef, useState, type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import { clamp, type Rect } from './shared'

/**
 * Zoomable / pannable image with an overlay layer in IMAGE-PERCENT coordinates.
 * The image and the overlays live inside the same transformed box, so region
 * boxes stay glued to the picture at every zoom level.
 *
 * Gestures (pointer events — mouse, touch and pen share one code path):
 *  - wheel: zoom (fullscreen always; inline only with Ctrl/⌘ so the page still scrolls)
 *  - pinch: zoom around the fingers' midpoint, two-finger drag pans
 *  - one-finger / mouse drag: pans when zoomed, draws a rectangle in draw mode
 *  - double-click / double-tap: toggle 2.5× at that spot
 */

interface StageCtx {
  scale: number
  /** client coords → image percent (0..100, unclamped). */
  toPct: (clientX: number, clientY: number) => { x: number; y: number }
}
const Ctx = createContext<StageCtx>({ scale: 1, toPct: () => ({ x: 0, y: 0 }) })
export const useStage = () => useContext(Ctx)

export interface StageHandle {
  zoomBy: (factor: number) => void
  reset: () => void
  /** Zoom so the given image-percent rect fills the viewport. */
  focus: (r: Rect) => void
  scale: () => number
}

interface Props {
  src: string
  alt: string
  mode?: 'select' | 'draw'
  /** Fill the parent (fullscreen) instead of sizing to the image width. */
  fill?: boolean
  /** Plain wheel zooms (fullscreen). Otherwise only Ctrl/⌘+wheel zooms. */
  wheelZoom?: boolean
  /** Horizontal guide lines for split-mode pages. */
  splitCount?: number
  onDrawn?: (r: Rect) => void
  onBackgroundTap?: () => void
  onScaleChange?: (s: number) => void
  /** Natural width / height of the picture, once loaded. */
  onAspect?: (aspect: number) => void
  /** Horizontal touch swipe at 1× zoom (1 = next, -1 = previous). */
  onSwipe?: (dir: 1 | -1) => void
  children?: ReactNode
  className?: string
}

const MIN = 1
const MAX = 8

export const ImageStage = forwardRef<StageHandle, Props>(function ImageStage(
  { src, alt, mode = 'select', fill = false, wheelZoom = false, splitCount, onDrawn, onBackgroundTap, onScaleChange, onAspect, onSwipe, children, className },
  ref,
) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [aspect, setAspect] = useState<number | null>(null) // w / h
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [t, setT] = useState({ s: 1, x: 0, y: 0 })
  const tRef = useRef(t)
  tRef.current = t
  const [live, setLive] = useState<Rect | null>(null)
  const [failed, setFailed] = useState(false)

  // Base (unscaled) size of the picture inside the viewport.
  const baseW = aspect ? (fill ? Math.min(box.w, box.h * aspect) : box.w) : box.w
  const baseH = aspect ? baseW / aspect : 0
  const viewH = fill ? box.h : baseH

  useLayoutEffect(() => {
    const el = outer.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e!.contentRect.width, h: e!.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const constrain = useCallback((s: number, x: number, y: number) => {
    s = clamp(s, MIN, MAX)
    const cw = box.w, ch = viewH
    const w = baseW * s, h = baseH * s
    x = w <= cw ? (cw - w) / 2 : clamp(x, cw - w, 0)
    y = h <= ch ? (ch - h) / 2 : clamp(y, ch - h, 0)
    return { s, x, y }
  }, [box.w, viewH, baseW, baseH])

  // Re-centre whenever the viewport or the image changes size.
  useEffect(() => {
    setT(p => constrain(p.s, p.x, p.y))
  }, [constrain])

  useEffect(() => { onScaleChange?.(t.s) }, [t.s, onScaleChange])

  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    setT(p => {
      const ns = clamp(p.s * factor, MIN, MAX)
      const k = ns / p.s
      return constrain(ns, px - (px - p.x) * k, py - (py - p.y) * k)
    })
  }, [constrain])

  useImperativeHandle(ref, () => ({
    zoomBy: (f) => zoomAt(f, box.w / 2, viewH / 2),
    reset: () => setT(constrain(1, 0, 0)),
    focus: (r) => {
      const s = clamp(Math.min(box.w / (baseW * r.w / 100), viewH / (baseH * r.h / 100)) * 0.92, MIN, MAX)
      const cx = baseW * (r.x + r.w / 2) / 100 * s
      const cy = baseH * (r.y + r.h / 2) / 100 * s
      setT(constrain(s, box.w / 2 - cx, viewH / 2 - cy))
    },
    scale: () => tRef.current.s,
  }), [zoomAt, constrain, box.w, viewH, baseW, baseH])

  const toPct = useCallback((clientX: number, clientY: number) => {
    const r = inner.current?.getBoundingClientRect()
    if (!r || !r.width) return { x: 0, y: 0 }
    return { x: ((clientX - r.left) / r.width) * 100, y: ((clientY - r.top) / r.height) * 100 }
  }, [])

  // Wheel zoom — needs a non-passive native listener to preventDefault.
  useEffect(() => {
    const el = outer.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!wheelZoom && !e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [wheelZoom, zoomAt])

  // ── Pointer gestures ────────────────────────────────────────────────
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const g = useRef<{
    kind: 'none' | 'pan' | 'draw' | 'pinch'
    /** A single-finger touch pan that may turn into a page swipe. */
    swipe?: boolean
    startX: number; startY: number; moved: boolean
    t0: { s: number; x: number; y: number }
    drawFrom?: { x: number; y: number }
    pinch?: { d: number; mx: number; my: number }
  }>({ kind: 'none', startX: 0, startY: 0, moved: false, t0: { s: 1, x: 0, y: 0 } })
  const lastTap = useRef(0)
  const downTarget = useRef<Element | null>(null)

  const local = (e: { clientX: number; clientY: number }) => {
    const r = outer.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    pts.current.set(e.pointerId, local(e))
    downTarget.current = e.target as Element
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()] as [{ x: number; y: number }, { x: number; y: number }]
      setLive(null)
      g.current = {
        kind: 'pinch', startX: 0, startY: 0, moved: true, t0: tRef.current,
        pinch: { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 },
      }
      return
    }
    const p = local(e)
    if (mode === 'draw') {
      const from = toPct(e.clientX, e.clientY)
      g.current = { kind: 'draw', startX: p.x, startY: p.y, moved: false, t0: tRef.current, drawFrom: from }
    } else {
      g.current = { kind: 'pan', startX: p.x, startY: p.y, moved: false, t0: tRef.current, swipe: e.pointerType !== 'mouse' }
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return
    pts.current.set(e.pointerId, local(e))
    const cur = g.current
    if (cur.kind === 'pinch' && pts.current.size >= 2 && cur.pinch) {
      const [a, b] = [...pts.current.values()] as [{ x: number; y: number }, { x: number; y: number }]
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
      const ns = clamp(cur.t0.s * (d / cur.pinch.d), MIN, MAX)
      const k = ns / cur.t0.s
      setT(constrain(ns, mx - (cur.pinch.mx - cur.t0.x) * k, my - (cur.pinch.my - cur.t0.y) * k))
      return
    }
    const p = local(e)
    const dx = p.x - cur.startX, dy = p.y - cur.startY
    if (!cur.moved && Math.abs(dx) + Math.abs(dy) > 4) {
      cur.moved = true
      try { outer.current?.setPointerCapture(e.pointerId) } catch {}
    }
    if (cur.kind === 'pan' && cur.moved && cur.t0.s > 1.001) {
      setT(constrain(cur.t0.s, cur.t0.x + dx, cur.t0.y + dy))
    } else if (cur.kind === 'draw' && cur.drawFrom && cur.moved) {
      const to = toPct(e.clientX, e.clientY)
      const x1 = clamp(Math.min(cur.drawFrom.x, to.x), 0, 100), y1 = clamp(Math.min(cur.drawFrom.y, to.y), 0, 100)
      const x2 = clamp(Math.max(cur.drawFrom.x, to.x), 0, 100), y2 = clamp(Math.max(cur.drawFrom.y, to.y), 0, 100)
      setLive({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 })
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return
    pts.current.delete(e.pointerId)
    const cur = g.current
    if (cur.kind === 'pinch') {
      if (pts.current.size === 0) g.current = { ...cur, kind: 'none' }
      else {
        // One finger left: continue as a pan from here.
        const [rest] = [...pts.current.values()] as [{ x: number; y: number }]
        g.current = { kind: 'pan', startX: rest.x, startY: rest.y, moved: true, t0: tRef.current }
      }
      return
    }
    if (cur.kind === 'draw') {
      const r = live
      setLive(null)
      if (r && r.w > 1.2 && r.h > 1.2) onDrawn?.(r)
    } else if (cur.kind === 'pan' && cur.moved && cur.swipe && cur.t0.s <= 1.001 && onSwipe) {
      const p = local(e)
      const dx = p.x - cur.startX, dy = p.y - cur.startY
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx < 0 ? 1 : -1)
    } else if (cur.kind === 'pan' && !cur.moved) {
      const now = Date.now()
      const onRegion = !!downTarget.current?.closest('[data-region]')
      if (!onRegion && now - lastTap.current < 300) {
        const p = local(e)
        if (tRef.current.s > 1.01) setT(constrain(1, 0, 0))
        else zoomAt(2.5, p.x, p.y)
        lastTap.current = 0
      } else {
        lastTap.current = onRegion ? 0 : now
        if (!onRegion) onBackgroundTap?.()
      }
    }
    g.current = { ...cur, kind: 'none' }
  }

  const zoomed = t.s > 1.001
  const touchAction = mode === 'draw' || zoomed || fill ? 'none' : 'pan-y'

  return (
    <div
      ref={outer}
      className={cn(
        'relative select-none overflow-hidden',
        fill ? 'h-full w-full' : 'w-full',
        mode === 'draw' ? 'cursor-crosshair' : zoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
        className,
      )}
      style={{ touchAction, height: fill ? undefined : viewH || undefined, minHeight: aspect ? undefined : 240 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        ref={inner}
        className="absolute left-0 top-0 origin-top-left will-change-transform"
        style={{ width: baseW || '100%', height: baseH || undefined, transform: `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.s})` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="pointer-events-none block h-full w-full rounded-[3px] bg-white/5 object-contain shadow-elevated"
          onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth) { setAspect(i.naturalWidth / i.naturalHeight); onAspect?.(i.naturalWidth / i.naturalHeight) } }}
          onError={() => setFailed(true)}
        />
        {splitCount && splitCount > 1 && Array.from({ length: splitCount - 1 }, (_, i) => (
          <div key={i} className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-conv/70" style={{ top: `${((i + 1) / splitCount) * 100}%` }} />
        ))}
        <Ctx.Provider value={{ scale: t.s, toPct }}>
          {children}
        </Ctx.Provider>
        {live && (
          <div
            className="pointer-events-none absolute rounded-[4px] border-2 border-dashed border-sky bg-sky/15"
            style={{ left: `${live.x}%`, top: `${live.y}%`, width: `${live.w}%`, height: `${live.h}%` }}
          />
        )}
      </div>
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Image could not be loaded</div>
      )}
    </div>
  )
})

/**
 * A rectangle on the stage. Select by click; when `editable` and selected it
 * shows a move body + four large corner handles (constant on-screen size
 * regardless of zoom). Changes are reported once on release via onCommit.
 */
export function RegionBox({
  rect, className, selected, editable, label, onSelect, onCommit, children,
}: {
  rect: Rect
  className?: string
  selected?: boolean
  editable?: boolean
  label?: string
  onSelect?: () => void
  onCommit?: (r: Rect) => Promise<unknown> | void
  children?: ReactNode
}) {
  const { scale, toPct } = useStage()
  const [draft, setDraft] = useState<Rect | null>(null)
  const drag = useRef<{ mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; from: { x: number; y: number }; r0: Rect; moved: boolean } | null>(null)
  const r = draft ?? rect
  // Keep the dragged position until the saved rect arrives (no snap-back flicker).
  const rectSig = `${rect.x},${rect.y},${rect.w},${rect.h}`
  useEffect(() => { setDraft(null) }, [rectSig])

  const start = (mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') => (e: React.PointerEvent) => {
    if (!selected || !editable) return // let the stage pan/draw; a plain tap selects via onClick
    e.stopPropagation()
    if (e.button !== 0 && e.pointerType === 'mouse') return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { mode, from: toPct(e.clientX, e.clientY), r0: rect, moved: false }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    e.stopPropagation()
    const p = toPct(e.clientX, e.clientY)
    const dx = p.x - d.from.x, dy = p.y - d.from.y
    if (Math.abs(dx) + Math.abs(dy) > 0.3) d.moved = true
    const MINS = 1.5
    let { x, y, w, h } = d.r0
    if (d.mode === 'move') {
      x = clamp(x + dx, 0, 100 - w); y = clamp(y + dy, 0, 100 - h)
    } else {
      let x1 = x, y1 = y, x2 = x + w, y2 = y + h
      if (d.mode.includes('w')) x1 = clamp(x1 + dx, 0, x2 - MINS)
      if (d.mode.includes('e')) x2 = clamp(x2 + dx, x1 + MINS, 100)
      if (d.mode.includes('n')) y1 = clamp(y1 + dy, 0, y2 - MINS)
      if (d.mode.includes('s')) y2 = clamp(y2 + dy, y1 + MINS, 100)
      x = x1; y = y1; w = x2 - x1; h = y2 - y1
    }
    setDraft({ x, y, w, h })
  }
  const end = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    e.stopPropagation()
    if (d.moved && draft) {
      Promise.resolve(onCommit?.(draft)).catch(() => setDraft(null))
    } else setDraft(null)
  }

  const inv = 1 / scale
  const handle = (pos: 'nw' | 'ne' | 'sw' | 'se') => (
    <span
      key={pos}
      onPointerDown={start(pos)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      className={cn(
        'absolute z-10 flex size-8 items-center justify-center',
        pos === 'nw' && 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
        pos === 'ne' && 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
        pos === 'sw' && 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
        pos === 'se' && 'bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
      )}
      style={{ scale: String(inv) }}
    >
      <span className="size-4 rounded-[5px] border-2 border-sky bg-white shadow" />
    </span>
  )

  return (
    <div
      role="button"
      tabIndex={-1}
      aria-label={label}
      aria-pressed={selected}
      data-region=""
      onClick={(e) => { e.stopPropagation(); if (!(selected && editable)) onSelect?.() }}
      onPointerDown={start('move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      className={cn(
        'absolute rounded-[4px] border-2 transition-[box-shadow,background-color] duration-150',
        selected ? 'z-20 shadow-[0_0_0_3px_rgba(255,255,255,0.9),0_0_0_7px_rgba(56,189,248,0.35)]' : 'hover:brightness-125',
        selected && editable ? 'cursor-move' : 'cursor-pointer',
        className,
      )}
      style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%`, borderWidth: 2 * inv }}
    >
      {children}
      {selected && editable && (['nw', 'ne', 'sw', 'se'] as const).map(handle)}
    </div>
  )
}
