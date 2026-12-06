'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Eraser, Eye, EyeOff, Flag, Hand, List, Loader2, Map as MapIcon,
  Maximize, Maximize2, Minimize2, MapPin, Minus, Move, PencilRuler, Plus, ScanText, Search, Trash2, Upload, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useEventsStore, type Booth, type Location } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  boothStatus, computeOffset, incrementBoothNr, matchPlanItems, norm, planPages, replicatePreview, STATUS_STYLE, toLayout,
  type PlanEntry, type PlanItem, type PlanPage, type Rect, type ReplicateDirection,
} from './layout'
import type { RouteMapState } from './route'
import { isUnavailable } from '@/components/intel/intel'

type Mode = 'view' | 'arrange' | 'draw' | 'remove'
type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'

type Item = PlanItem

type Gesture =
  | { type: 'pan'; sx: number; sy: number; ox: number; oy: number; moved: boolean; tapKey: string | null; pt?: { x: number; y: number } }
  | { type: 'pinch'; d0: number; cx: number; cy: number; z0: number; x0: number; y0: number }
  | { type: 'draw'; start: { x: number; y: number } }
  | { type: 'edit'; key: string; handle: Handle; start: { x: number; y: number }; orig: Rect; moved: boolean }

const MIN_Z = 0.02
const MAX_Z = 8
const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z))
const round1 = (n: number) => Math.round(n * 10) / 10
const roundRect = (r: Rect): Rect => ({ x: round1(r.x), y: round1(r.y), w: round1(r.w), h: round1(r.h) })
/** Label fills its box (in natural px) like the printed number underneath. */
const labelSize = (r: Rect, label: string) => Math.max(4, Math.min(r.h * 0.55, (r.w * 0.9) / (Math.max(3, label.length) * 0.62)))
const emptyForm = { name: '', boothNr: '', hallNr: '', website: '', notes: '' }
const DIRS: { d: ReplicateDirection; icon: React.ElementType; key: string }[] = [
  { d: 'left', icon: ArrowLeft, key: 'hallplan.directionLeft' },
  { d: 'right', icon: ArrowRight, key: 'hallplan.directionRight' },
  { d: 'up', icon: ArrowUp, key: 'hallplan.directionUp' },
  { d: 'down', icon: ArrowDown, key: 'hallplan.directionDown' },
]

interface Props {
  location: Location
  /** Layout editing (location PUT) needs event-level edit. */
  canEdit: boolean
  selectedBoothId: string | null
  onSelectBooth: (id: string | null) => void
  onOpenBooth: (booth: Booth) => void
  /** A detected (OCR) box without a booth was tapped by an editor. */
  onAddDetected: (boothNr: string, rect: Rect) => void
  onDeleteBooth: (booth: Booth) => void
  onOpenFloorPlan: () => void
  onOpenOcr: () => void
  /** Route mode overlay ("My route"): stop numbers / states for this hall. Editing is off while set. */
  route?: RouteMapState | null
  /** Bring a booth into view (switches plan page if needed). Bump `seq` to re-trigger. */
  focus?: { boothId: string; seq: number } | null
}

/**
 * Interactive hall plan: floor-plan page(s) with booth rectangles stored in
 * natural image pixels, rendered as percentage overlays INSIDE the same
 * transformed container as the image so they stay aligned at any zoom.
 * One pointer-event pipeline handles mouse, pen and touch (pan, pinch-zoom,
 * draw, move/resize, tap).
 */
export function HallPlan({
  location, canEdit: canEditProp, selectedBoothId, onSelectBooth, onOpenBooth, onAddDetected, onDeleteBooth, onOpenFloorPlan, onOpenOcr,
  route = null, focus = null,
}: Props) {
  const canEdit = canEditProp && !route
  const { t } = useT()
  const updateLocation = useEventsStore(s => s.updateLocation)
  const createBooth = useEventsStore(s => s.createBooth)
  const updateBooth = useEventsStore(s => s.updateBooth)

  const pages = useMemo(() => planPages(location), [location])
  const booths = useMemo(() => location.booths ?? [], [location.booths])
  const [pageIdx, setPageIdx] = useState(0)
  const page: PlanPage | undefined = pages[Math.min(pageIdx, pages.length - 1)]
  const curIdx = Math.min(pageIdx, Math.max(0, pages.length - 1))

  const [viewMode, setViewMode] = useState<'map' | 'list'>('map')
  const [search, setSearch] = useState('')
  const [showImage, setShowImage] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [dims, setDims] = useState<Record<string, { w: number; h: number }>>({})
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const viewRef = useRef(view)
  viewRef.current = view

  const [mode, setMode] = useState<Mode>('view')
  const [placing, setPlacing] = useState<Booth | null>(null)
  const [live, setLive] = useState<Rect | null>(null)
  const [pendingDraw, setPendingDraw] = useState<Rect | null>(null)
  const [pendingPlace, setPendingPlace] = useState<Rect | null>(null)
  const [liveEdit, setLiveEdit] = useState<{ key: string; rect: Rect } | null>(null)
  const [arrangeSel, setArrangeSel] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [repCount, setRepCount] = useState(1)
  const [repDir, setRepDir] = useState<ReplicateDirection>('right')
  const [busy, setBusy] = useState(false)

  const viewportRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef({ w: 0, h: 0 })
  const fittedFor = useRef<string | null>(null)
  /** Rect to centre once the (new) page has been measured and fitted. */
  const focusRef = useRef<Rect | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture | null>(null)

  const W = page ? (page.naturalWidth || dims[page.path]?.w || 0) : 0
  const H = page ? (page.naturalHeight || dims[page.path]?.h || 0) : 0
  const drawing = canEdit && (mode === 'draw' || !!placing)

  // ── Booth ↔ entry matching ──────────────────────────────────────────
  const { itemsByPage, shownIds } = useMemo(() => matchPlanItems(pages, booths), [pages, booths])

  const items = useMemo(() => itemsByPage[curIdx] ?? [], [itemsByPage, curIdx])
  const unplaced = useMemo(() => {
    const onPage = new Set(items.filter(i => i.booth).map(i => i.booth!.id))
    return booths.filter(b => !onPage.has(b.id))
  }, [items, booths])

  const q = norm(search)
  const isMatch = useCallback((it: Item) => !!q && (norm(it.boothNr).includes(q) || norm(it.booth?.name).includes(q)), [q])

  // ── Viewport sizing / fit ──────────────────────────────────────────
  const fit = useCallback(() => {
    const { w: vw, h: vh } = sizeRef.current
    if (!W || !H || !vw || !vh) return
    const zoom = clampZ(Math.min(vw / W, vh / H) * 0.96)
    setView({ zoom, x: (vw - W * zoom) / 2, y: (vh - H * zoom) / 2 })
  }, [W, H])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect
      sizeRef.current = { w: r.width, h: r.height }
      if (page && W && H && fittedFor.current !== `${page.path}|${r.width}|${r.height}`) {
        fittedFor.current = `${page.path}|${r.width}|${r.height}`
        fit()
      }
      if (W && H && focusRef.current) { panTo(focusRef.current); focusRef.current = null }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [page, W, H, fit, viewMode])

  // Native, non-passive wheel listener so the page doesn't scroll while zooming.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const cx = e.clientX - r.left, cy = e.clientY - r.top
      const v = viewRef.current
      const zoom = clampZ(v.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))
      setView({ zoom, x: cx - (cx - v.x) * (zoom / v.zoom), y: cy - (cy - v.y) * (zoom / v.zoom) })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [viewMode, page])

  function zoomBy(f: number) {
    const { w: vw, h: vh } = sizeRef.current
    const v = viewRef.current
    const zoom = clampZ(v.zoom * f)
    setView({ zoom, x: vw / 2 - (vw / 2 - v.x) * (zoom / v.zoom), y: vh / 2 - (vh / 2 - v.y) * (zoom / v.zoom) })
  }

  function panTo(r: Rect) {
    const { w: vw, h: vh } = sizeRef.current
    const zoom = clampZ(Math.max(viewRef.current.zoom, Math.min(1.5, (vw * 0.18) / Math.max(r.w, 1))))
    setView({ zoom, x: vw / 2 - (r.x + r.w / 2) * zoom, y: vh / 2 - (r.y + r.h / 2) * zoom })
  }

  // ── Mode switching ─────────────────────────────────────────────────
  const resetTransient = useCallback(() => {
    setLive(null); setPendingDraw(null); setPendingPlace(null); setLiveEdit(null); setArrangeSel(null)
    gesture.current = null
  }, [])

  function switchMode(m: Mode) {
    resetTransient()
    setPlacing(null)
    setForm(emptyForm)
    setRepCount(1)
    setMode(prev => (prev === m ? 'view' : m))
  }

  function startPlacing(b: Booth) {
    resetTransient()
    setMode('view')
    setPlacing(prev => (prev?.id === b.id ? null : b))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (placing || pendingDraw || live || mode !== 'view') { resetTransient(); setPlacing(null); setMode('view') }
      else if (fullscreen) setFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [placing, pendingDraw, live, mode, fullscreen, resetTransient])

  // Lock page scroll while fullscreen.
  useEffect(() => {
    if (!fullscreen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [fullscreen])

  // ── Persistence ────────────────────────────────────────────────────
  async function saveLayout(mutate: (pages: PlanPage[]) => void) {
    const next = pages.map(p => ({ ...p, booths: p.booths.map(b => ({ ...b })) }))
    mutate(next)
    await updateLocation(location.id, { layoutData: JSON.stringify(toLayout(next, dims)) })
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    try { await fn() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  function commitEdit(it: Item, rect: Rect) {
    const r = roundRect(rect)
    void run(async () => {
      await Promise.all([
        saveLayout(ps => {
          const entries = ps[curIdx]!.booths
          if (it.entryIdx != null) entries[it.entryIdx] = { ...entries[it.entryIdx]!, ...r }
          else if (it.booth) entries.push({ boothNr: it.booth.boothNr ?? '', boothId: it.booth.id, ...r })
        }),
        it.booth ? updateBooth(it.booth.id, { mapX: r.x, mapY: r.y, mapW: r.w, mapH: r.h }) : Promise.resolve(),
      ])
    }).finally(() => setLiveEdit(null))
  }

  function removeFromMap(it: Item) {
    void run(async () => {
      await Promise.all([
        it.entryIdx != null ? saveLayout(ps => { ps[curIdx]!.booths.splice(it.entryIdx!, 1) }) : Promise.resolve(),
        it.booth ? updateBooth(it.booth.id, { mapX: null, mapY: null, mapW: null, mapH: null }) : Promise.resolve(),
      ])
      setArrangeSel(null)
    })
  }

  function saveManualBooth() {
    if (!form.name.trim() || !pendingDraw) return
    const seedRect = roundRect(pendingDraw)
    const seed = { ...form, name: form.name.trim(), boothNr: form.boothNr.trim(), hallNr: form.hallNr.trim() }
    void run(async () => {
      const specs: Array<{ name: string; boothNr: string; hallNr: string; website: string; notes: string; rect: Rect }> = [
        { ...seed, rect: seedRect },
      ]
      // Replicas: same position offset along the chosen direction, booth number
      // auto-incremented. Name defaults to the new boothNr (or "<seed name> 2", "3"
      // if no booth number is provided). Website and notes are NOT copied.
      for (let i = 1; i < repCount; i++) {
        const off = computeOffset(repDir, i, seedRect.w, seedRect.h)
        const nextNr = seed.boothNr ? incrementBoothNr(seed.boothNr, repDir, i) : null
        if (seed.boothNr && !nextNr) break // sequence ran out (e.g. past 'Z')
        specs.push({
          name: nextNr || `${seed.name} ${i + 1}`, boothNr: nextNr ?? '', hallNr: seed.hallNr, website: '', notes: '',
          rect: roundRect({ x: seedRect.x + off.dx, y: seedRect.y + off.dy, w: seedRect.w, h: seedRect.h }),
        })
      }
      // Sequential creates, then ONE layout write (legacy fired a layout PUT per
      // booth from stale data, so replicas could vanish from the map).
      const entries: PlanEntry[] = []
      for (const s of specs) {
        const b = await createBooth({
          locationId: location.id, name: s.name, boothNr: s.boothNr || null, hallNr: s.hallNr || null,
          website: s.website || null, notes: s.notes || null, mapX: s.rect.x, mapY: s.rect.y, mapW: s.rect.w, mapH: s.rect.h,
        })
        entries.push({ boothNr: s.boothNr, boothId: b.id, ...s.rect })
      }
      await saveLayout(ps => { ps[curIdx]!.booths.push(...entries) })
      toast.success(entries.length > 1 ? t('hallplan.boothsCreated', { n: entries.length }) : t('hallplan.boothCreated'))
      setPendingDraw(null); setForm(emptyForm); setRepCount(1); setMode('view')
    })
  }

  function confirmPlace() {
    if (!pendingPlace || !placing) return
    const b = placing
    const r = roundRect(pendingPlace)
    void run(async () => {
      await Promise.all([
        updateBooth(b.id, { mapX: r.x, mapY: r.y, mapW: r.w, mapH: r.h }),
        saveLayout(ps => { ps[curIdx]!.booths.push({ boothNr: b.boothNr ?? '', boothId: b.id, ...r }) }),
      ])
      setPendingPlace(null); setPlacing(null)
    })
  }

  // ── Pointer pipeline ───────────────────────────────────────────────
  function toContent(clientX: number, clientY: number) {
    const r = viewportRef.current!.getBoundingClientRect()
    const v = viewRef.current
    return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom }
  }

  function startPinch() {
    const [a, b] = [...pointers.current.values()]
    const r = viewportRef.current!.getBoundingClientRect()
    const v = viewRef.current
    gesture.current = {
      type: 'pinch', d0: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1,
      cx: (a!.x + b!.x) / 2 - r.left, cy: (a!.y + b!.y) / 2 - r.top, z0: v.zoom, x0: v.x, y0: v.y,
    }
    setLive(null); setLiveEdit(null)
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if (target.closest('[data-ui]')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* synthetic / already released pointer */ }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) { startPinch(); return }
    if (pointers.current.size > 2) return

    const key = (target.closest('[data-item]') as HTMLElement | null)?.dataset.item ?? null
    const handle = ((target.closest('[data-handle]') as HTMLElement | null)?.dataset.handle ?? 'move') as Handle
    const pt = toContent(e.clientX, e.clientY)

    if (drawing && W) {
      e.preventDefault()
      gesture.current = { type: 'draw', start: pt }
      setLive({ x: pt.x, y: pt.y, w: 0, h: 0 })
      if (mode === 'draw') setPendingDraw(null)
      else setPendingPlace(null)
      return
    }
    if (canEdit && mode === 'arrange' && key) {
      const it = items.find(i => i.key === key)
      if (it) {
        setArrangeSel(key)
        gesture.current = { type: 'edit', key, handle, start: pt, orig: it.rect, moved: false }
        return
      }
    }
    const v = viewRef.current
    gesture.current = { type: 'pan', sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y, moved: false, tapKey: key, pt }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
    if (!g) return
    if (g.type === 'pinch') {
      if (pointers.current.size < 2) return
      const [a, b] = [...pointers.current.values()]
      const r = viewportRef.current!.getBoundingClientRect()
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      const cx = (a!.x + b!.x) / 2 - r.left, cy = (a!.y + b!.y) / 2 - r.top
      const zoom = clampZ(g.z0 * (d / g.d0))
      // Keep the content point under the initial midpoint under the current midpoint.
      const px = (g.cx - g.x0) / g.z0, py = (g.cy - g.y0) / g.z0
      setView({ zoom, x: cx - px * zoom, y: cy - py * zoom })
      return
    }
    if (g.type === 'draw') {
      const c = toContent(e.clientX, e.clientY)
      setLive({ x: Math.min(g.start.x, c.x), y: Math.min(g.start.y, c.y), w: Math.abs(c.x - g.start.x), h: Math.abs(c.y - g.start.y) })
      return
    }
    if (g.type === 'edit') {
      const c = toContent(e.clientX, e.clientY)
      const dx = c.x - g.start.x, dy = c.y - g.start.y
      if (!g.moved && Math.hypot(dx, dy) * viewRef.current.zoom < 3) return
      g.moved = true
      const o = g.orig
      let { x, y, w, h } = o
      if (g.handle === 'move') { x += dx; y += dy }
      if (g.handle === 'nw' || g.handle === 'sw') { x = Math.min(o.x + dx, o.x + o.w - 6); w = o.x + o.w - x }
      if (g.handle === 'ne' || g.handle === 'se') { w = Math.max(6, o.w + dx) }
      if (g.handle === 'nw' || g.handle === 'ne') { y = Math.min(o.y + dy, o.y + o.h - 6); h = o.y + o.h - y }
      if (g.handle === 'sw' || g.handle === 'se') { h = Math.max(6, o.h + dy) }
      setLiveEdit({ key: g.key, rect: { x, y, w, h } })
      return
    }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy
    if (!g.moved && Math.hypot(dx, dy) < 5) return
    g.moved = true
    setView(v => ({ ...v, x: g.ox + dx, y: g.oy + dy }))
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    const cancelled = e.type === 'pointercancel'
    if (g?.type === 'pinch') {
      // Hand over to a pan with the remaining finger (never a tap).
      const rest = [...pointers.current.values()][0]
      const v = viewRef.current
      gesture.current = rest ? { type: 'pan', sx: rest.x, sy: rest.y, ox: v.x, oy: v.y, moved: true, tapKey: null } : null
      return
    }
    if (pointers.current.size > 0) return
    gesture.current = null
    if (!g || cancelled) { setLive(null); setLiveEdit(null); return }

    if (g.type === 'draw') {
      if (live && live.w > 8 && live.h > 8) {
        if (mode === 'draw') { setPendingDraw({ ...live }); setForm(emptyForm); setRepCount(1) }
        else setPendingPlace({ ...live })
      }
      setLive(null)
      return
    }
    if (g.type === 'edit') {
      const it = items.find(i => i.key === g.key)
      if (g.moved && it && liveEdit?.key === g.key) commitEdit(it, liveEdit.rect)
      else setLiveEdit(null)
      return
    }
    if (!g.moved) tap(g.tapKey, g.pt)
  }

  function tap(key: string | null, pt?: { x: number; y: number }) {
    if (route?.picking) {
      if (pt && W && H) route.onPickStart(curIdx, { x: Math.max(0, Math.min(W, pt.x)), y: Math.max(0, Math.min(H, pt.y)) })
      return
    }
    if (!key) { if (mode === 'view' && !placing) onSelectBooth(null); setArrangeSel(null); return }
    const it = items.find(i => i.key === key)
    if (!it) return
    if (mode === 'remove') {
      if (!it.booth && it.entryIdx != null) {
        const idx = it.entryIdx
        void run(() => saveLayout(ps => { ps[curIdx]!.booths.splice(idx, 1) }))
      }
      return
    }
    if (mode !== 'view' || placing) return
    if (it.booth) {
      if (selectedBoothId === it.booth.id) onOpenBooth(it.booth)
      else onSelectBooth(it.booth.id)
    } else if (canEdit && it.boothNr) {
      onAddDetected(it.boothNr, it.rect)
    }
  }

  // Route list → focus a specific booth (by id, never by an empty booth number).
  useEffect(() => {
    if (!focus) return
    for (let i = 0; i < itemsByPage.length; i++) {
      const it = itemsByPage[i]!.find(x => x.booth?.id === focus.boothId)
      if (!it) continue
      if (i === curIdx && viewMode === 'map' && W && H && sizeRef.current.w) panTo(it.rect)
      else focusRef.current = it.rect
      setViewMode('map')
      setPageIdx(i)
      return
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq, focus?.boothId])

  function focusItem(boothNr: string, boothId?: string) {
    for (let i = 0; i < itemsByPage.length; i++) {
      const it = itemsByPage[i]!.find(x => (boothId && x.booth?.id === boothId) || norm(x.boothNr) === norm(boothNr))
      if (it) {
        if (i === curIdx && viewMode === 'map' && W) panTo(it.rect)
        else focusRef.current = it.rect
        setViewMode('map')
        setPageIdx(i)
        return it
      }
    }
    return null
  }

  // External selection (side panel / list) → bring the booth into view on its page.
  useEffect(() => {
    if (!selectedBoothId) return
    const onPage = items.find(i => i.booth?.id === selectedBoothId)
    if (onPage) return
    for (let i = 0; i < itemsByPage.length; i++) {
      if (itemsByPage[i]!.some(x => x.booth?.id === selectedBoothId)) { setPageIdx(i); return }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBoothId])

  function onSearchEnter() {
    if (!q) return
    for (const list of itemsByPage) {
      const it = list.find(isMatch)
      if (it) { focusItem(it.boothNr, it.booth?.id); return }
    }
  }

  // ── Derived for list view ──────────────────────────────────────────
  const listEntries = useMemo(() => {
    const seen = new Set<string>()
    const out: Item[] = []
    for (const list of itemsByPage) for (const it of list) {
      const k = it.booth ? `b:${it.booth.id}` : `n:${norm(it.boothNr)}`
      if (seen.has(k)) continue
      seen.add(k)
      out.push(it)
    }
    return out
      .filter(it => !q || norm(it.boothNr).includes(q) || norm(it.booth?.name).includes(q))
      .sort((a, b) => (a.boothNr || a.booth?.name || '').localeCompare(b.boothNr || b.booth?.name || '', undefined, { numeric: true }))
  }, [itemsByPage, q])

  // ── Empty state ────────────────────────────────────────────────────
  if (!pages.length) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-border px-6 py-16 text-center">
        <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-conv/15"><MapIcon className="size-7 text-conv" /></div>
        <h2 className="text-lg font-semibold">{t('hallplan.noPlanTitle')}</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">{canEdit ? t('hallplan.noPlanEditor') : t('hallplan.noPlanViewer')}</p>
        {canEdit && (
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button className="grad-conv h-11 font-semibold" onClick={onOpenFloorPlan}><Upload />{t('upload.uploadFloorPlan')}</Button>
            <Button variant="outline" className="h-11" onClick={onOpenOcr}><ScanText />{t('hallplan.detectBooths')}</Button>
          </div>
        )}
        {booths.length > 0 && (
          <p className="mt-6 text-xs text-faint">{t('hallplan.boothsWithoutPlan', { n: booths.length })}</p>
        )}
      </div>
    )
  }

  const selItem = arrangeSel ? items.find(i => i.key === arrangeSel) : undefined
  const anySelected = !!selectedBoothId && items.some(i => i.booth?.id === selectedBoothId)
  const pct = (v: number, of: number) => `${(v / of) * 100}%`
  const modeBtn = (m: Mode, icon: React.ElementType, label: string, tone = 'conv') => {
    const Icon = icon
    const active = mode === m
    return (
      <button
        type="button"
        onClick={() => switchMode(m)}
        aria-pressed={active}
        className={cn(
          'flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors',
          active ? (tone === 'must' ? 'bg-must/15 text-must' : 'bg-conv/15 text-conv') : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Icon className="size-4" /><span className="hidden sm:inline">{label}</span>
      </button>
    )
  }

  const hint = placing
    ? null
    : mode === 'draw' ? t('hallplan.drawHint')
    : mode === 'arrange' ? t('hallplan.arrangeHint')
    : mode === 'remove' ? t('hallplan.removeDetectedHint')
    : null

  return (
    <div className={cn(fullscreen ? 'fixed inset-0 z-[60] flex flex-col gap-2 bg-background p-2 sm:p-4' : 'space-y-3')}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-48">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') onSearchEnter() }}
            placeholder={t('hallplan.searchPlaceholder')}
            className="h-10 pl-9 pr-9"
          />
          {search && (
            <button type="button" aria-label={t('common.close')} onClick={() => setSearch('')} className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-faint hover:text-foreground">
              <X className="size-4" />
            </button>
          )}
        </div>
        {viewMode === 'map' && (
          <Button variant="outline" size="icon" className="size-10" title={showImage ? t('hallplan.hideImage') : t('hallplan.showImage')} aria-label={showImage ? t('hallplan.hideImage') : t('hallplan.showImage')} onClick={() => setShowImage(s => !s)}>
            {showImage ? <EyeOff /> : <Eye />}
          </Button>
        )}
        <div className="flex rounded-xl border border-border-soft bg-card/60 p-1">
          {(['map', 'list'] as const).map(vm => (
            <button
              key={vm}
              type="button"
              onClick={() => setViewMode(vm)}
              className={cn('flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors', viewMode === vm ? 'bg-conv/15 text-conv' : 'text-muted-foreground hover:text-foreground')}
            >
              {vm === 'map' ? <MapIcon className="size-4" /> : <List className="size-4" />}
              {vm === 'map' ? t('hallplan.mapView') : t('hallplan.listView')}
            </button>
          ))}
        </div>
        {fullscreen && (
          <Button variant="outline" size="icon" className="size-10" aria-label={t('hallplan.exitFullscreen')} onClick={() => setFullscreen(false)}><X /></Button>
        )}
      </div>

      {viewMode === 'map' ? (
        <>
          {/* Pages + edit modes */}
          <div className="flex flex-wrap items-center gap-2">
            {pages.length > 1 && (
              <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border-soft bg-card/60 p-1 scrollbar-none">
                {pages.map((p, i) => (
                  <button
                    key={p.id + i}
                    type="button"
                    onClick={() => { resetTransient(); setPageIdx(i) }}
                    className={cn('flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors', i === curIdx ? 'bg-conv/15 text-conv' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {t('hallplan.mapLabel')} {i + 1}
                    <span className="mono opacity-60">
                      {route
                        ? (itemsByPage[i] ?? []).filter(it => it.booth && route.byBooth.has(it.booth.id)).length
                        : itemsByPage[i]?.length ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {canEdit && (
              <div className="ml-auto flex rounded-xl border border-border-soft bg-card/60 p-1">
                {modeBtn('view', Hand, t('hallplan.modeView'))}
                {modeBtn('arrange', Move, t('hallplan.arrange'))}
                {modeBtn('draw', PencilRuler, t('hallplan.drawBooth'))}
                {modeBtn('remove', Eraser, t('hallplan.removeDetected'), 'must')}
              </div>
            )}
          </div>

          {hint && (
            <div className={cn('flex items-center gap-2 rounded-xl border px-3 py-2 text-xs', mode === 'remove' ? 'border-must/30 bg-must/10 text-must' : 'border-conv/30 bg-conv/10 text-conv')}>
              <span className="flex-1">{hint}</span>
              <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => switchMode(mode)}>{t('common.cancel')}</button>
            </div>
          )}
          {placing && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-planned/30 bg-planned/10 px-3 py-2 text-xs text-planned">
              <MapPin className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1">
                {t('hallplan.placeHintA')} <b>{placing.name}</b>
                {placing.boothNr && <span className="mono ml-1 rounded bg-planned/15 px-1">{placing.boothNr}</span>}{t('hallplan.placeHintB')}
              </span>
              <button type="button" className="font-semibold hover:underline" onClick={() => { setPlacing(null); setPendingPlace(null) }}>{t('common.cancel')}</button>
              {canEdit && (
                <button type="button" className="flex items-center gap-1 font-semibold text-must hover:underline" title={t('hallplan.deleteThisBooth')} onClick={() => { const b = placing; setPlacing(null); setPendingPlace(null); onDeleteBooth(b) }}>
                  <Trash2 className="size-3.5" />{t('common.delete')}
                </button>
              )}
            </div>
          )}

          {/* Viewport */}
          <div
            ref={viewportRef}
            className={cn(
              'relative touch-none select-none overflow-hidden rounded-2xl border border-border bg-surface-2',
              fullscreen ? 'min-h-0 flex-1' : 'h-[62vh] min-h-[340px] max-h-[780px]',
              drawing || route?.picking ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing',
              route?.picking && 'ring-2 ring-conv',
            )}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {page && (
              <div
                className="absolute left-0 top-0 origin-top-left"
                style={{
                  transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
                  width: W || undefined,
                  height: H || undefined,
                  ['--inv' as string]: String(1 / view.zoom),
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={page.path}
                  src={page.path}
                  alt=""
                  draggable={false}
                  decoding="async"
                  className={cn('block', !showImage && 'opacity-0')}
                  style={{ width: W || undefined, height: H || undefined, maxWidth: 'none' }}
                  onLoad={e => {
                    const img = e.currentTarget
                    if (!dims[page.path]) setDims(d => ({ ...d, [page.path]: { w: img.naturalWidth, h: img.naturalHeight } }))
                  }}
                />
                {!showImage && <div className="absolute inset-0 rounded bg-card" />}

                {W > 0 && H > 0 && items.map(it => {
                  const r = liveEdit?.key === it.key ? liveEdit.rect : it.rect
                  const match = isMatch(it)
                  const sel = !!it.booth && it.booth.id === selectedBoothId
                  const arranged = arrangeSel === it.key
                  if (route) {
                    const rs = it.booth ? route.byBooth.get(it.booth.id) : undefined
                    const label = it.boothNr || it.booth?.name || ''
                    return (
                      <div
                        key={it.key}
                        data-item={it.key}
                        role={it.booth ? 'button' : undefined}
                        tabIndex={it.booth ? 0 : -1}
                        aria-label={it.booth ? `${rs ? `${rs.n}. ` : ''}${it.booth.name}${it.boothNr ? ` · ${it.boothNr}` : ''}` : undefined}
                        title={it.booth ? it.booth.name : undefined}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(it.key) } }}
                        className={cn(
                          'absolute flex items-center justify-center overflow-hidden rounded-[3px] border-solid outline-none transition-[opacity,background-color] focus-visible:ring-2 focus-visible:ring-conv',
                          !rs && it.booth && 'border-muted-foreground/40 bg-muted-foreground/10 opacity-50',
                          !rs && !it.booth && 'border-muted-foreground/25 opacity-40',
                          rs?.state === 'next' && 'z-[2] border-foreground bg-sky',
                          rs?.state === 'must' && 'z-[1] border-must bg-must/85',
                          rs?.state === 'stop' && 'z-[1] border-planned bg-planned/85',
                          rs?.state === 'visited' && 'border-muted-foreground/60 bg-muted-foreground/25 opacity-75',
                          rs?.state === 'done' && 'border-bought bg-bought/55 opacity-80',
                          // Reported sold out / closed: still a stop, but visibly skipped.
                          rs && rs.state !== 'done' && isUnavailable(it.booth?.status) && 'opacity-40 grayscale',
                          match && 'border-conv',
                          sel && 'border-foreground',
                        )}
                        style={{
                          left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H),
                          borderWidth: `calc(${sel || match || rs?.state === 'next' ? 2.5 : 1.5}px * var(--inv))`,
                        }}
                      >
                        {it.booth && !rs && (!showImage || match) && (
                          <span className="mono pointer-events-none truncate px-0.5 font-bold leading-none text-muted-foreground" style={{ fontSize: labelSize(r, label) }}>{label}</span>
                        )}
                      </div>
                    )
                  }
                  const showLabel = !!it.booth || !showImage || match
                  let bg: string, border: string, color = '#fff', opacity = 1
                  if (it.booth) {
                    const st = STATUS_STYLE[boothStatus(it.booth)]
                    bg = st.fill; border = sel ? '#ffffff' : st.stroke; color = '#04121c'
                    if (anySelected && !sel) opacity = 0.45
                  } else if (mode === 'remove') {
                    bg = 'rgba(244,63,94,0.18)'; border = '#f43f5e'; color = '#f43f5e'
                  } else if (match) {
                    bg = 'rgba(129,140,248,0.28)'; border = '#818cf8'; color = '#818cf8'
                  } else if (showImage) {
                    bg = 'rgba(148,163,184,0.08)'; border = 'rgba(148,163,184,0.55)'
                  } else {
                    bg = 'rgba(148,163,184,0.18)'; border = 'rgba(148,163,184,0.75)'; color = 'var(--muted-foreground)'
                  }
                  if (match && it.booth) border = '#818cf8'
                  return (
                    <div
                      key={it.key}
                      data-item={it.key}
                      role="button"
                      tabIndex={mode === 'view' ? 0 : -1}
                      aria-label={it.booth ? `${it.booth.name}${it.boothNr ? ` · ${it.boothNr}` : ''}` : it.boothNr}
                      title={it.booth ? it.booth.name : it.boothNr}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(it.key) } }}
                      className={cn(
                        'absolute flex items-center justify-center overflow-hidden rounded-[3px] outline-none transition-[opacity,background-color] focus-visible:ring-2 focus-visible:ring-conv',
                        mode === 'arrange' && 'cursor-move',
                        arranged && 'ring-2 ring-conv',
                      )}
                      style={{
                        left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H),
                        background: bg, borderStyle: 'solid', borderColor: border, opacity,
                        borderWidth: `calc(${sel || match || mode === 'remove' ? 2.5 : 1.5}px * var(--inv))`,
                      }}
                    >
                      {showLabel && (
                        <span className="mono pointer-events-none truncate px-0.5 font-bold leading-none" style={{ color, fontSize: labelSize(r, it.boothNr || it.booth?.name || '') }}>
                          {it.boothNr || it.booth?.name}
                        </span>
                      )}
                      {arranged && canEdit && mode === 'arrange' && (['nw', 'ne', 'sw', 'se'] as const).map(hd => (
                        <span
                          key={hd}
                          data-handle={hd}
                          className={cn(
                            'absolute flex items-center justify-center',
                            hd === 'nw' && 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
                            hd === 'ne' && 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
                            hd === 'sw' && 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
                            hd === 'se' && 'bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
                          )}
                          style={{ width: 'calc(44px * var(--inv))', height: 'calc(44px * var(--inv))' }}
                        >
                          <span className="rounded-full border-conv bg-white shadow" style={{ width: 'calc(14px * var(--inv))', height: 'calc(14px * var(--inv))', borderWidth: 'calc(2px * var(--inv))', borderStyle: 'solid' }} />
                        </span>
                      ))}
                    </div>
                  )
                })}

                {/* Route: stop-number badges (constant on-screen size, centred on the booth) */}
                {route && W > 0 && H > 0 && items.map(it => {
                  const rs = it.booth ? route.byBooth.get(it.booth.id) : undefined
                  if (!rs) return null
                  const next = rs.state === 'next'
                  const size = next ? 34 : 24
                  return (
                    <div
                      key={`n${it.key}`}
                      data-item={it.key}
                      aria-hidden
                      className={cn(
                        'mono absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-solid font-bold leading-none shadow-elevated',
                        next && 'z-[4] border-foreground bg-sky text-on-accent',
                        rs.state === 'must' && 'z-[3] border-card bg-must text-white',
                        rs.state === 'stop' && 'z-[3] border-card bg-planned text-on-accent',
                        rs.state === 'visited' && 'z-[2] border-card bg-muted text-muted-foreground',
                        rs.state === 'done' && 'z-[2] border-card bg-bought text-on-accent',
                        rs.state !== 'done' && isUnavailable(it.booth?.status) && 'opacity-50 grayscale line-through',
                      )}
                      style={{
                        left: pct(it.rect.x + it.rect.w / 2, W), top: pct(it.rect.y + it.rect.h / 2, H),
                        width: `calc(${size}px * var(--inv))`, height: `calc(${size}px * var(--inv))`,
                        fontSize: `calc(${next ? 15 : 11}px * var(--inv))`, borderWidth: `calc(2px * var(--inv))`,
                      }}
                    >
                      {next && <span className="absolute inset-0 animate-ping rounded-full bg-sky/50 motion-reduce:hidden" />}
                      {rs.state === 'done' ? <Check style={{ width: 'calc(13px * var(--inv))', height: 'calc(13px * var(--inv))' }} strokeWidth={3} /> : <span className="relative">{rs.n}</span>}
                    </div>
                  )
                })}
                {route?.start && route.start.page === curIdx && W > 0 && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute z-[5] -translate-x-1/2 -translate-y-full text-conv drop-shadow"
                    style={{ left: pct(route.start.x, W), top: pct(route.start.y, H) }}
                  >
                    <Flag style={{ width: 'calc(28px * var(--inv))', height: 'calc(28px * var(--inv))' }} fill="currentColor" strokeWidth={1.5} />
                  </div>
                )}

                {[
                  live && { r: live, c: placing ? '#f59e0b' : '#818cf8', dash: true },
                  pendingDraw && { r: pendingDraw, c: '#818cf8', dash: false },
                  pendingPlace && { r: pendingPlace, c: '#f59e0b', dash: false },
                ].filter(Boolean).map((x, i) => {
                  const { r, c, dash } = x as { r: Rect; c: string; dash: boolean }
                  return (
                    <div
                      key={i}
                      className="pointer-events-none absolute rounded-[3px]"
                      style={{
                        left: r.x, top: r.y, width: r.w, height: r.h, background: `${c}33`, borderColor: c,
                        borderStyle: dash ? 'dashed' : 'solid', borderWidth: 'calc(2px * var(--inv))',
                      }}
                    />
                  )
                })}
                {pendingDraw && replicatePreview(form.boothNr, repCount, repDir).slice(1).map((_, i) => {
                  const off = computeOffset(repDir, i + 1, pendingDraw.w, pendingDraw.h)
                  return (
                    <div
                      key={`rep${i}`}
                      className="pointer-events-none absolute rounded-[3px]"
                      style={{ left: pendingDraw.x + off.dx, top: pendingDraw.y + off.dy, width: pendingDraw.w, height: pendingDraw.h, background: '#818cf81f', borderColor: '#818cf8', borderStyle: 'dashed', borderWidth: 'calc(1.5px * var(--inv))' }}
                    />
                  )
                })}
              </div>
            )}

            {/* Floating zoom controls */}
            <div data-ui className="absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-xl border border-border bg-card/90 shadow-elevated backdrop-blur">
              <button type="button" aria-label={t('hallplan.zoomIn')} className="flex size-11 items-center justify-center hover:bg-muted" onClick={() => zoomBy(1.3)}><Plus className="size-4" /></button>
              <button type="button" aria-label={t('hallplan.zoomOut')} className="flex size-11 items-center justify-center border-t border-border-soft hover:bg-muted" onClick={() => zoomBy(1 / 1.3)}><Minus className="size-4" /></button>
              <button type="button" aria-label={t('hallplan.fit')} title={t('hallplan.fit')} className="flex size-11 items-center justify-center border-t border-border-soft hover:bg-muted" onClick={fit}><Maximize className="size-4" /></button>
              <button type="button" aria-label={fullscreen ? t('hallplan.exitFullscreen') : t('hallplan.fullscreen')} title={fullscreen ? t('hallplan.exitFullscreen') : t('hallplan.fullscreen')} className="flex size-11 items-center justify-center border-t border-border-soft hover:bg-muted" onClick={() => setFullscreen(f => !f)}>
                {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </button>
            </div>
            <div className="mono pointer-events-none absolute bottom-3 left-3 rounded-md bg-card/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur">
              {Math.round(view.zoom * 100)}%
            </div>
            {busy && (
              <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-card/90 px-2 py-1 text-xs text-muted-foreground shadow-elevated">
                <Loader2 className="size-3.5 animate-spin" />{t('common.loading')}
              </div>
            )}

            {/* Arrange: selected item actions */}
            {canEdit && mode === 'arrange' && selItem && (
              <div data-ui className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-card/95 p-1 shadow-pop backdrop-blur">
                <span className="mono max-w-40 truncate px-2 text-xs font-semibold">{selItem.boothNr || selItem.booth?.name}</span>
                <Button size="sm" variant="ghost" className="h-9 text-must hover:text-must" disabled={busy} onClick={() => removeFromMap(selItem)}>
                  <Trash2 />{t('hallplan.removeFromMap')}
                </Button>
                <Button size="icon" variant="ghost" className="size-9" aria-label={t('common.close')} onClick={() => setArrangeSel(null)}><X /></Button>
              </div>
            )}

            {/* New booth form (draw) */}
            {pendingDraw && (
              <FloatingCard left={view.x + (pendingDraw.x + pendingDraw.w / 2) * view.zoom > sizeRef.current.w / 2}>
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-conv"><PencilRuler className="size-4" />{t('hallplan.newBooth')}</p>
                  <Button size="icon" variant="ghost" className="size-9" aria-label={t('common.cancel')} onClick={() => { setPendingDraw(null); setForm(emptyForm) }}><X /></Button>
                </div>
                <form
                  className="space-y-3"
                  onSubmit={e => { e.preventDefault(); saveManualBooth() }}
                >
                  <Field label={`${t('hallplan.boothName')} *`}>
                    <Input autoFocus value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder={t('addBooth.namePlaceholder')} />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={t('hallplan.boothNumber')}>
                      <Input className="mono" value={form.boothNr} onChange={e => setForm(f => ({ ...f, boothNr: e.target.value }))} placeholder={t('hallplan.boothNrPlaceholder')} />
                    </Field>
                    <Field label={t('hallplan.hall')}>
                      <Input value={form.hallNr} onChange={e => setForm(f => ({ ...f, hallNr: e.target.value }))} placeholder={t('hallplan.hallNrPlaceholder')} />
                    </Field>
                  </div>
                  <Field label={t('common.website')}>
                    <Input value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} placeholder="https://…" />
                  </Field>
                  <Field label={t('common.notes')}>
                    <Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder={t('hallplan.notesPlaceholder')} />
                  </Field>

                  {/* Pattern replication: draw one booth, fill a whole row/column. */}
                  <div className="space-y-2 border-t border-border-soft pt-3">
                    <p className="text-xs font-semibold text-muted-foreground">{t('hallplan.replicate')}</p>
                    <div className={cn('flex items-center gap-2', !form.boothNr.trim() && 'pointer-events-none opacity-40')}>
                      <Label className="shrink-0 text-xs text-faint">{t('hallplan.replicateCount')}</Label>
                      <Input
                        type="number" min={1} max={50} inputMode="numeric"
                        className="mono h-10 w-16"
                        disabled={!form.boothNr.trim()}
                        value={repCount}
                        onChange={e => setRepCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                      />
                      <div className="ml-auto flex gap-1">
                        {DIRS.map(({ d, icon: Icon, key }) => (
                          <button
                            key={d}
                            type="button"
                            title={t(key)}
                            aria-label={t(key)}
                            aria-pressed={repDir === d}
                            onClick={() => setRepDir(d)}
                            className={cn('flex size-10 items-center justify-center rounded-lg border transition-colors', repDir === d ? 'border-conv bg-conv/15 text-conv' : 'border-border text-muted-foreground hover:text-foreground')}
                          >
                            <Icon className="size-4" />
                          </button>
                        ))}
                      </div>
                    </div>
                    {(() => {
                      const prev = replicatePreview(form.boothNr, repCount, repDir)
                      return prev.length > 1 && (
                        <p className="text-xs leading-relaxed text-faint">
                          {t('hallplan.replicatePreview')}: <span className="mono text-muted-foreground">{prev.join(', ')}</span>
                        </p>
                      )
                    })()}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <Button type="submit" className="grad-conv h-11 flex-1 font-semibold" disabled={!form.name.trim() || busy}>
                      {busy && <Loader2 className="animate-spin" />}
                      {(() => {
                        const n = replicatePreview(form.boothNr, repCount, repDir).length
                        return n > 1 ? t('hallplan.addNBooths', { n }) : t('hallplan.addBooth')
                      })()}
                    </Button>
                    <Button type="button" variant="ghost" className="h-11" onClick={() => { setPendingDraw(null); setForm(emptyForm) }}>{t('common.cancel')}</Button>
                  </div>
                </form>
              </FloatingCard>
            )}

            {/* Place existing booth confirmation */}
            {pendingPlace && placing && (
              <FloatingCard narrow left={!!pendingPlace && view.x + (pendingPlace.x + pendingPlace.w / 2) * view.zoom > sizeRef.current.w / 2}>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-planned"><MapPin className="size-4" />{t('hallplan.placeHere')}</p>
                <div>
                  <div className="text-sm font-medium">{placing.name}</div>
                  <div className="mt-1 flex gap-1.5 text-xs text-muted-foreground">
                    {placing.hallNr && <span>{t('hallplan.hall')} {placing.hallNr}</span>}
                    {placing.boothNr && <span className="mono rounded bg-muted px-1.5 text-conv">{placing.boothNr}</span>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button className="h-11 flex-1 bg-planned font-semibold text-on-accent hover:bg-planned/90" disabled={busy} onClick={confirmPlace}>
                    {busy && <Loader2 className="animate-spin" />}{t('common.confirm')}
                  </Button>
                  <Button variant="ghost" className="h-11" onClick={() => setPendingPlace(null)}>{t('common.cancel')}</Button>
                </div>
              </FloatingCard>
            )}
          </div>

          {/* Legend */}
          {!fullscreen && route && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <LegendDot className="bg-sky" label={t('route.legendNext')} />
              <LegendDot className="bg-must" label={t('route.legendMust')} />
              <LegendDot className="bg-planned" label={t('route.legendStop')} />
              <LegendDot className="bg-muted-foreground/40" label={t('route.legendVisited')} />
              <LegendDot className="bg-bought" label={t('route.legendDone')} />
              <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-muted-foreground/40 bg-muted-foreground/10" />{t('route.legendOther')}</span>
            </div>
          )}
          {!fullscreen && !route && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <LegendDot className="bg-bought" label={t('hallplan.legendAllBought')} />
              <LegendDot className="bg-planned" label={t('hallplan.legendPlanned')} />
              <LegendDot className="bg-sky" label={t('hallplan.legendWanted')} />
              <LegendDot className="bg-conv" label={t('hallplan.legendEmpty')} />
              <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-faint" />{canEdit ? t('hallplan.legendDetected') : t('hallplan.legendDetectedViewer')}</span>
              <span className="ml-auto hidden text-faint sm:inline">{t('hallplan.gestureHint')}</span>
            </div>
          )}

          {/* Booths not on this page */}
          {!fullscreen && !route && unplaced.length > 0 && (
            <div className="rounded-2xl border border-border-soft bg-card p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground">{t('hallplan.notOnMap')}</p>
                {canEdit && <p className="text-xs text-planned">{t('hallplan.tapToPlace')}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {unplaced.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => (canEdit ? startPlacing(b) : onSelectBooth(b.id === selectedBoothId ? null : b.id))}
                    className={cn(
                      'flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                      placing?.id === b.id ? 'border-planned bg-planned/15 text-planned'
                        : selectedBoothId === b.id ? 'border-conv bg-conv/15 text-conv'
                        : 'border-border text-muted-foreground hover:border-conv/50 hover:text-foreground',
                    )}
                  >
                    {canEdit && <MapPin className="size-3.5 opacity-70" />}
                    <span className={cn('size-2 rounded-full', STATUS_STYLE[boothStatus(b)].chip)} />
                    {b.name}{b.boothNr && <span className="mono opacity-70">{b.boothNr}</span>}
                    {shownIds.has(b.id) && <span className="text-faint">· {t('hallplan.otherPage')}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-2xl border border-border-soft bg-card p-4">
          <p className="mb-3 text-xs text-muted-foreground">{t('hallplan.listSummary', { n: listEntries.length, p: pages.length })}</p>
          {listEntries.length ? (
            <div className="flex max-h-[60vh] flex-wrap gap-1.5 overflow-y-auto">
              {listEntries.map(it => {
                const sel = it.booth && it.booth.id === selectedBoothId
                return (
                  <button
                    key={it.booth ? it.booth.id : `n${it.boothNr}`}
                    type="button"
                    title={it.booth?.name}
                    onClick={() => {
                      if (it.booth) { focusItem(it.boothNr, it.booth.id); onSelectBooth(it.booth.id) }
                      else if (canEdit) onAddDetected(it.boothNr, it.rect)
                      else focusItem(it.boothNr)
                    }}
                    className={cn(
                      'mono min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-all',
                      it.booth ? cn('border-transparent text-white', sel && 'ring-2 ring-foreground') : 'border-border text-muted-foreground hover:border-conv/50 hover:text-foreground',
                    )}
                    style={it.booth ? { background: STATUS_STYLE[boothStatus(it.booth)].stroke } : undefined}
                  >
                    {it.boothNr || it.booth?.name}
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('hallplan.noBoothsMatch')} “{search}”</p>
          )}
        </div>
      )}
    </div>
  )
}

/** Form card over the map; sits opposite the drawn rectangle on wide screens, bottom sheet on phones. */
function FloatingCard({ children, narrow, left }: { children: React.ReactNode; narrow?: boolean; left?: boolean }) {
  return (
    <div
      data-ui
      className={cn(
        'absolute inset-x-2 bottom-2 z-10 max-h-[calc(100%-1rem)] cursor-auto space-y-3 overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-pop',
        'sm:inset-x-auto sm:bottom-auto sm:top-3', left ? 'sm:left-3' : 'sm:right-3',
        narrow ? 'sm:w-72' : 'sm:w-80',
      )}
    >
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  )
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return <span className="flex items-center gap-1.5"><span className={cn('inline-block size-3 rounded-sm', className)} />{label}</span>
}
