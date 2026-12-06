'use client'

// Leaflet map of the trip's cities (numbered pins in trip order + a route
// polyline). Leaflet is browser-only and heavy → imported on first open.
// Missing coordinates are geocoded one city per second (Nominatim policy).
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { Loader2, Map as MapIcon, MapPinOff } from 'lucide-react'
import { useTheme } from 'next-themes'
import type * as Leaflet from 'leaflet'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { useEventsStore, type Event } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { sheetDialogClass } from '@/components/booth/shared'
import { fmtDate, travelCities } from './itinerary-shared'

type L = typeof Leaflet

// CARTO basemaps (used by the old app) now serve an "API KEY REQUIRED"
// watermark without a key, so we use the standard OSM tiles and derive the
// dark look with a CSS filter on the tile container.
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const DARK_FILTER = 'invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.9) saturate(0.6)'

export function TripMapDialog({ open, onOpenChange, event, canEdit }: { open: boolean; onOpenChange: (o: boolean) => void; event: Event; canEdit: boolean }) {
  const { t, locale } = useT()
  const { resolvedTheme } = useTheme()
  // Subscribe to the live tree so geocoded coords re-render the pins.
  const liveEvent = useEventsStore((s) => (s.currentEvent?.id === event.id ? s.currentEvent : null)) ?? event
  const cities = travelCities(liveEvent)

  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const LRef = useRef<L | null>(null)
  const mapRef = useRef<Leaflet.Map | null>(null)
  const layerRef = useRef<Leaflet.LayerGroup | null>(null)
  const tileRef = useRef<Leaflet.TileLayer | null>(null)
  const markers = useRef(new Map<string, Leaflet.Marker>())
  const fittedCount = useRef(-1)
  const [ready, setReady] = useState(false)
  const [locating, setLocating] = useState(false)
  const [failed, setFailed] = useState<Set<string>>(new Set())

  // Create / destroy the map with the dialog.
  useEffect(() => {
    if (!open || !el) return
    let cancelled = false
    let ro: ResizeObserver | null = null
    ;(async () => {
      const mod = await import('leaflet')
      const Lf = ((mod as unknown as { default?: L }).default ?? mod) as L
      if (cancelled) return
      LRef.current = Lf
      const map = Lf.map(el, { zoomControl: true, worldCopyJump: true }).setView([20, 0], 2)
      mapRef.current = map
      layerRef.current = Lf.layerGroup().addTo(map)
      ro = new ResizeObserver(() => map.invalidateSize())
      ro.observe(el)
      setReady(true)
    })()
    return () => {
      cancelled = true
      ro?.disconnect()
      mapRef.current?.remove()
      mapRef.current = null
      layerRef.current = null
      tileRef.current = null
      markers.current.clear()
      fittedCount.current = -1
      setReady(false)
    }
  }, [open, el])

  // Tiles follow the theme.
  useEffect(() => {
    const Lf = LRef.current, map = mapRef.current
    if (!ready || !Lf || !map) return
    if (!tileRef.current) {
      tileRef.current = Lf.tileLayer(TILE_URL, {
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(map)
    }
    const c = tileRef.current.getContainer()
    if (c) c.style.filter = resolvedTheme === 'light' ? '' : DARK_FILTER
  }, [ready, resolvedTheme])

  // Pins + route.
  const coordKey = cities.map((c) => `${c.id}:${c.latitude ?? ''},${c.longitude ?? ''}:${c.name}`).join('|')
  useEffect(() => {
    const Lf = LRef.current, map = mapRef.current, layer = layerRef.current
    if (!ready || !Lf || !map || !layer) return
    layer.clearLayers()
    markers.current.clear()
    const pts: [number, number][] = []
    cities.forEach((c, i) => {
      if (c.latitude == null || c.longitude == null) return
      const ll: [number, number] = [c.latitude, c.longitude]
      pts.push(ll)
      const icon = Lf.divIcon({ className: '', html: `<div class="trip-pin">${i + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] })
      // Build the popup with DOM nodes — city names are user input.
      const pop = document.createElement('div')
      const b = document.createElement('b')
      b.textContent = c.name
      pop.appendChild(b)
      if (c.dateFrom) {
        pop.appendChild(document.createElement('br'))
        const range = fmtDate(c.dateFrom, locale, { day: 'numeric', month: 'short' })
          + (c.dateTo && c.dateTo !== c.dateFrom ? ` – ${fmtDate(c.dateTo, locale, { day: 'numeric', month: 'short' })}` : '')
        pop.appendChild(document.createTextNode(range))
      }
      const mk = Lf.marker(ll, { icon }).bindPopup(pop)
      layer.addLayer(mk)
      markers.current.set(c.id, mk)
    })
    if (pts.length > 1) layer.addLayer(Lf.polyline(pts, { color: '#38bdf8', weight: 3, opacity: 0.85, dashArray: '6 6' }))
    if (pts.length !== fittedCount.current) {
      fittedCount.current = pts.length
      if (pts.length === 1) map.setView(pts[0]!, 8)
      else if (pts.length > 1) map.fitBounds(Lf.latLngBounds(pts).pad(0.2), { maxZoom: 9 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, coordKey, locale])

  // Geocode cities missing coordinates, sequentially (≤ 1 req/s).
  useEffect(() => {
    if (!open || !canEdit) return
    const missing = travelCities(useEventsStore.getState().currentEvent ?? event)
      .filter((c) => c.latitude == null || c.longitude == null)
      .map((c) => c.id)
    if (!missing.length) return
    let cancelled = false
    ;(async () => {
      setLocating(true)
      for (let i = 0; i < missing.length && !cancelled; i++) {
        try {
          await useEventsStore.getState().geocodeLocation(missing[i]!)
        } catch {
          if (!cancelled) setFailed((f) => new Set(f).add(missing[i]!))
        }
        if (i < missing.length - 1) await new Promise((r) => setTimeout(r, 1100))
      }
      if (!cancelled) setLocating(false)
    })()
    return () => { cancelled = true; setLocating(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, canEdit, event.id])

  function focusCity(id: string) {
    const mk = markers.current.get(id)
    if (!mk || !mapRef.current) return
    mapRef.current.flyTo(mk.getLatLng(), Math.max(mapRef.current.getZoom(), 9), { duration: 0.6 })
    mk.openPopup()
  }

  const unlocated = cities.filter((c) => c.latitude == null || c.longitude == null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className={cn(sheetDialogClass, 'grid-cols-[minmax(0,1fr)] gap-0 p-0 sm:max-w-3xl')}>
        <DialogHeader className="flex-row items-center justify-between gap-3 border-b border-border-soft px-5 py-4 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2 text-base"><MapIcon className="size-4 text-sky" />{t('map.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('map.hint')}</DialogDescription>
          {locating && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t('map.locating')}</span>
          )}
        </DialogHeader>

        <div className="p-3 sm:p-4">
          <div ref={setEl} className="h-[52dvh] w-full overflow-hidden rounded-xl border border-border bg-surface-2 sm:h-[60vh]" />

          {cities.length > 0 && (
            <div className="-mx-3 mt-3 flex gap-1.5 overflow-x-auto px-3 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
              {cities.map((c, i) => {
                const located = c.latitude != null && c.longitude != null
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={!located}
                    onClick={() => focusCity(c.id)}
                    className={cn(
                      'flex h-9 shrink-0 items-center gap-2 rounded-full border pl-1 pr-3 text-xs transition-colors max-sm:h-10',
                      located ? 'border-border hover:border-sky/60' : 'border-dashed border-border text-faint',
                    )}
                  >
                    <span className={cn('flex size-6 items-center justify-center rounded-full text-[11px] font-bold', located ? 'grad-primary' : 'bg-muted text-faint')}>{i + 1}</span>
                    {c.name}
                    {!located && failed.has(c.id) && <MapPinOff className="size-3 text-must" />}
                  </button>
                )
              })}
            </div>
          )}
          <p className="mt-2 text-[11.5px] text-faint">
            {t('map.hint')}
            {!canEdit && unlocated.length > 0 && <> {t('map.cantLocate')}</>}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
