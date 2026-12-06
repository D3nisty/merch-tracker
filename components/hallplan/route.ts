import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Booth, Location, Product } from '@/stores/events'
import { matchPlanItems, planPages } from './layout'
import { isUnavailable } from '@/components/intel/intel'

/**
 * "My route" — a visiting order through the booths the viewer has marked.
 *
 * Membership is based on the viewer's own marks (`isPlanned` / `isPurchased`
 * are substituted per viewer by the API), so a booth stays on the route (and
 * keeps its stop number) while items get bought; it just turns "done".
 *
 * Order: must-have booths first, then the rest. Within each group hall by
 * hall (event sort order), then plan page by plan page, then a short walking
 * path over the booth centres (nearest neighbour + 2-opt). Booths without a
 * position on any plan page go to an "unmapped" tail.
 *
 * Day planning: with a `day`, only booths planned for that day (`booth.visitDay`)
 * or with no day at all are on the route. Booths the group reported sold out /
 * closed keep their stop number but are never picked as "next".
 */

export interface Point { x: number; y: number }
/** User-chosen start point, in natural pixels of one plan page. */
export interface RouteStart extends Point { locationId: string; page: number }

export type StopState = 'next' | 'must' | 'stop' | 'visited' | 'done'

export interface RouteStop {
  n: number
  booth: Booth
  location: Location
  /** Plan page index within the hall, null when the booth isn't on any plan. */
  page: number | null
  pt: Point | null
  must: boolean
  /** Every marked item is bought. */
  done: boolean
  /** Planned and not yet bought. */
  open: Product[]
}

export interface Route {
  stops: RouteStop[]
  mappedCount: number
}

/** What the hall plan needs to draw route mode for ONE hall. */
export interface RouteMapState {
  byBooth: Map<string, { n: number; state: StopState }>
  start: (Point & { page: number }) | null
  picking: boolean
  onPickStart: (page: number, pt: Point) => void
}

const marked = (p: Product) => p.isPlanned || p.isPurchased

export function buildRoute(locations: Location[], start: RouteStart | null, day: string | null = null): Route {
  type Cand = Omit<RouteStop, 'n'> & { hallIdx: number }
  const cands: Cand[] = []
  locations.forEach((location, hallIdx) => {
    const booths = location.booths ?? []
    const { itemsByPage } = matchPlanItems(planPages(location), booths)
    for (const booth of booths) {
      if (day && booth.visitDay && booth.visitDay !== day) continue
      const mine = (booth.products ?? []).filter(marked)
      if (!mine.length) continue
      let page: number | null = null
      let pt: Point | null = null
      for (let i = 0; i < itemsByPage.length && !pt; i++) {
        const it = itemsByPage[i]!.find(x => x.booth?.id === booth.id)
        if (it) { page = i; pt = { x: it.rect.x + it.rect.w / 2, y: it.rect.y + it.rect.h / 2 } }
      }
      const open = mine.filter(p => !p.isPurchased)
      cands.push({
        booth, location, hallIdx, page, pt, open,
        must: mine.some(p => p.priority === 2),
        done: open.length === 0,
      })
    }
  })

  const ordered: Cand[] = []
  for (const must of [true, false]) {
    const group = cands.filter(c => c.must === must && c.pt)
    // Cells = (hall, page) in display order.
    const cells = new Map<string, Cand[]>()
    for (const c of [...group].sort((a, b) => a.hallIdx - b.hallIdx || a.page! - b.page!)) {
      const k = `${c.hallIdx}:${c.page}`
      if (!cells.has(k)) cells.set(k, [])
      cells.get(k)!.push(c)
    }
    let prev: { hallIdx: number; page: number; pt: Point } | null = null
    for (const cell of cells.values()) {
      const { hallIdx, page, location } = cell[0]!
      let origin: Point | null = null
      if (prev && prev.hallIdx === hallIdx && prev.page === page) origin = prev.pt
      else if (start && start.locationId === location.id && start.page === page) origin = start
      const order = shortPath(cell.map(c => c.pt!), origin)
      for (const i of order) ordered.push(cell[i]!)
      const last = ordered[ordered.length - 1]!
      prev = { hallIdx, page: page!, pt: last.pt! }
    }
  }
  const mappedCount = ordered.length
  const byNr = (a: Cand, b: Cand) => (a.booth.boothNr || a.booth.name).localeCompare(b.booth.boothNr || b.booth.name, undefined, { numeric: true })
  const unmapped = cands.filter(c => !c.pt).sort((a, b) => Number(b.must) - Number(a.must) || a.hallIdx - b.hallIdx || byNr(a, b))
  return {
    stops: [...ordered, ...unmapped].map(({ hallIdx: _h, ...c }, i) => ({ ...c, n: i + 1 })),
    mappedCount,
  }
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

function nearestNeighbour(pts: Point[], first: number | null, origin: Point | null): number[] {
  const left = new Set(pts.map((_, i) => i))
  const order: number[] = []
  let cur: Point | null = origin
  if (first != null) { order.push(first); left.delete(first); cur = pts[first]! }
  while (left.size) {
    let best = -1, bd = Infinity
    for (const i of left) {
      const d = cur ? dist(cur, pts[i]!) : 0
      if (d < bd) { bd = d; best = i }
    }
    order.push(best); left.delete(best); cur = pts[best]!
  }
  return order
}

function pathLength(pts: Point[], order: number[], origin: Point | null): number {
  let len = origin && order.length ? dist(origin, pts[order[0]!]!) : 0
  for (let i = 1; i < order.length; i++) len += dist(pts[order[i - 1]!]!, pts[order[i]!]!)
  return len
}

/** 2-opt on an open path; the origin (if any) is a fixed, uncounted predecessor of the first stop. */
function twoOpt(pts: Point[], order: number[], origin: Point | null): number[] {
  const a = [...order]
  const n = a.length
  const P = (i: number) => pts[a[i]!]!
  for (let pass = 0; pass < 60; pass++) {
    let improved = false
    for (let i = 0; i < n - 1; i++) {
      const before = i > 0 ? P(i - 1) : origin
      for (let j = i + 1; j < n; j++) {
        const after = j < n - 1 ? P(j + 1) : null
        const cur = (before ? dist(before, P(i)) : 0) + (after ? dist(P(j), after) : 0)
        const next = (before ? dist(before, P(j)) : 0) + (after ? dist(P(i), after) : 0)
        if (next < cur - 1e-6) {
          for (let l = i, r = j; l < r; l++, r--) [a[l], a[r]] = [a[r]!, a[l]!]
          improved = true
        }
      }
    }
    if (!improved) break
  }
  return a
}

/** Visiting order (indices into `pts`) for a short open walk, optionally starting from `origin`. */
export function shortPath(pts: Point[], origin: Point | null): number[] {
  if (pts.length <= 1) return pts.map((_, i) => i)
  let best: number[]
  if (origin) {
    best = nearestNeighbour(pts, null, origin)
  } else {
    // No start point: try every booth as the first stop (cheap for a hall's worth of booths).
    best = nearestNeighbour(pts, 0, null)
    if (pts.length <= 200) {
      let bl = pathLength(pts, best, null)
      for (let s = 1; s < pts.length; s++) {
        const o = nearestNeighbour(pts, s, null)
        const l = pathLength(pts, o, null)
        if (l < bl) { bl = l; best = o }
      }
    }
  }
  return twoOpt(pts, best, origin)
}

/** Stop state for display: done beats visited; the first open, unvisited stop is "next". */
export function stopStates(stops: RouteStop[], visited: Set<string>): Map<string, StopState> {
  const out = new Map<string, StopState>()
  let nextGiven = false
  for (const s of stops) {
    let st: StopState
    if (s.done) st = 'done'
    else if (visited.has(s.booth.id)) st = 'visited'
    else if (!nextGiven && !isUnavailable(s.booth.status)) { st = 'next'; nextGiven = true }
    else st = s.must ? 'must' : 'stop'
    out.set(s.booth.id, st)
  }
  return out
}

// ── Per-device persistence (localStorage, keyed by event id) ─────────────
interface Stored { visited: string[]; start: RouteStart | null }
const storageKey = (eventId: string) => `kaimono:route:${eventId}`

function load(eventId: string): Stored {
  try {
    const raw = localStorage.getItem(storageKey(eventId))
    if (!raw) return { visited: [], start: null }
    const p = JSON.parse(raw) as Partial<Stored>
    const s = p.start
    const start = s && typeof s.x === 'number' && typeof s.y === 'number' && typeof s.page === 'number' && typeof s.locationId === 'string' ? s : null
    return { visited: Array.isArray(p.visited) ? p.visited.filter(v => typeof v === 'string') : [], start }
  } catch {
    return { visited: [], start: null }
  }
}

function save(eventId: string, s: Stored) {
  try { localStorage.setItem(storageKey(eventId), JSON.stringify(s)) } catch { /* private mode / quota */ }
}

export function useRouteProgress(eventId: string) {
  const [state, setState] = useState<Stored>({ visited: [], start: null })
  // Read after mount so server and first client render agree.
  useEffect(() => { setState(load(eventId)) }, [eventId])

  const update = useCallback((fn: (s: Stored) => Stored) => {
    setState(prev => {
      const next = fn(prev)
      save(eventId, next)
      return next
    })
  }, [eventId])

  const visited = useMemo(() => new Set(state.visited), [state.visited])
  const toggleVisited = useCallback((boothId: string, on?: boolean) => update(s => {
    const has = s.visited.includes(boothId)
    const want = on ?? !has
    if (want === has) return s
    return { ...s, visited: want ? [...s.visited, boothId] : s.visited.filter(v => v !== boothId) }
  }), [update])
  const setStart = useCallback((start: RouteStart | null) => update(s => ({ ...s, start })), [update])
  const reset = useCallback(() => update(() => ({ visited: [], start: null })), [update])

  return { visited, start: state.start, toggleVisited, setStart, reset }
}
