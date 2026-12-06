'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  Search, Loader2, LayoutGrid, Folder, MapPin, Globe, Store, Tag, CalendarDays, Ticket, Utensils,
  ArrowRightCircle, ShoppingBag, Pencil, Image as ImageIcon, Receipt, Map, FileText, ExternalLink, FolderOpen, Plane,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { useUiStore } from '@/stores/ui'
import { useEventsStore } from '@/stores/events'
import { Kbd } from '@/components/shell/kbd'

/* eslint-disable @typescript-eslint/no-explicit-any */
interface SearchResults { events: any[]; locations: any[]; booths: any[]; products: any[]; itinerary: any[]; files: any[] }
const EMPTY: SearchResults = { events: [], locations: [], booths: [], products: [], itinerary: [], files: [] }

const isImage = (p: string) => /\.(png|jpe?g|gif|webp|heic|avif|bmp|svg)$/i.test(p)

const FILE_META: Record<string, { icon: React.ElementType; color: string }> = {
  ticket: { icon: Ticket, color: 'text-planned' },
  catalog: { icon: ImageIcon, color: 'text-sky' },
  article: { icon: ImageIcon, color: 'text-sky' },
  receipt: { icon: Receipt, color: 'text-bought' },
  floorplan: { icon: Map, color: 'text-conv' },
  icon: { icon: Store, color: 'text-muted-foreground' },
}
const fileMeta = (ft: string) => FILE_META[ft] ?? { icon: FileText, color: 'text-muted-foreground' }

const KIND_ICON: Record<string, React.ElementType> = {
  activity: MapPin, ticket: Ticket, food: Utensils, transport: ArrowRightCircle, shopping: ShoppingBag, note: Pencil,
}

interface Row { key: string; href: string; icon: React.ElementType; iconClass: string; title: string; extra?: React.ReactNode; meta?: string }

export function SearchPalette() {
  const { t } = useT()
  const router = useRouter()
  const pathname = usePathname()
  const open = useUiStore((s) => s.searchOpen)
  const seed = useUiStore((s) => s.searchSeed)
  const close = useUiStore((s) => s.closeSearch)
  const currentEvent = useEventsStore((s) => s.currentEvent)

  const onEventPage = /^\/events\/[^/]+/.test(pathname) && !pathname.startsWith('/events/create')
  const scopeEvent = onEventPage ? currentEvent : null

  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'all' | 'files'>('all')
  const [scope, setScope] = useState<'event' | 'all'>('all')
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<SearchResults>(EMPTY)
  const [cursor, setCursor] = useState(0)
  const reqId = useRef(0)

  // Reset whenever the palette opens.
  useEffect(() => {
    if (!open) return
    setQ(seed)
    setTab('all')
    setScope(scopeEvent ? 'event' : 'all')
    setResults(EMPTY)
    setCursor(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Debounced fetch (also runs with an empty query to fill the file explorer).
  useEffect(() => {
    if (!open) return
    const id = ++reqId.current
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const query: Record<string, string> = { q: q.trim() }
        if (scope === 'event' && scopeEvent) query.eventId = scopeEvent.id
        const r = await api<SearchResults>('/api/search', { query })
        if (id === reqId.current) { setResults(r); setCursor(0) }
      } catch {
        if (id === reqId.current) setResults(EMPTY)
      } finally {
        if (id === reqId.current) setLoading(false)
      }
    }, 220)
    return () => clearTimeout(timer)
  }, [q, scope, open, scopeEvent])

  const go = useCallback((href: string) => { close(); router.push(href) }, [close, router])

  const groups = useMemo(() => {
    const r = results
    const g: { label: string; rows: Row[] }[] = [
      { label: t('search.groupEvents'), rows: r.events.map((e) => ({ key: 'e' + e.id, href: `/events/${e.slug ?? e.id}`, icon: e.type === 'convention' ? Store : Plane, iconClass: e.type === 'convention' ? 'text-conv' : 'text-sky', title: e.name, meta: e.location ?? undefined })) },
      { label: t('search.groupCities'), rows: r.locations.map((l) => ({ key: 'l' + l.id, href: `/events/${l.eventSlug ?? l.eventId}#loc-${l.id}`, icon: MapPin, iconClass: 'text-sky', title: l.name, meta: l.eventName })) },
      { label: t('search.groupBooths'), rows: r.booths.map((b) => ({ key: 'b' + b.id, href: `/events/${b.eventSlug}/booth/${b.slug ?? b.id}`, icon: Store, iconClass: 'text-muted-foreground', title: b.name, extra: Array.isArray(b.tags) && b.tags.length ? <span className="hidden shrink-0 gap-1 sm:flex">{(b.tags as string[]).slice(0, 2).map((tag) => <span key={tag} className="rounded-full bg-conv/15 px-1.5 py-px text-[10px] text-conv">{tag}</span>)}</span> : null, meta: [b.locationName, b.eventName].filter(Boolean).join(' · ') })) },
      { label: t('search.groupProducts'), rows: r.products.map((p) => ({ key: 'p' + p.id, href: `/events/${p.eventSlug}/booth/${p.boothSlug ?? ''}`, icon: Tag, iconClass: 'text-muted-foreground', title: p.name, extra: p.price != null ? <span className="mono shrink-0 text-xs text-planned">{Number(p.price).toFixed(0)} {p.currency}</span> : null, meta: p.boothName })) },
      { label: t('search.groupSchedule'), rows: r.itinerary.map((i) => ({ key: 'i' + i.id, href: `/events/${i.eventSlug}`, icon: KIND_ICON[i.kind] ?? CalendarDays, iconClass: 'text-sky', title: i.title, extra: i.kind === 'transport' && (i.fromLoc || i.toLoc) ? <span className="truncate text-xs text-conv">{i.fromLoc || '?'} → {i.toLoc || '?'}</span> : null, meta: [i.locationName, i.eventName].filter(Boolean).join(' · ') })) },
    ]
    return g.filter((x) => x.rows.length)
  }, [results, t])

  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups])
  const hasQ = q.trim().length > 0

  const filesByEvent = useMemo(() => {
    const m: Record<string, { eventName: string; eventType: string; files: any[] }> = {}
    for (const f of results.files) {
      const k = f.eventSlug || f.eventName || '—'
      ;(m[k] ??= { eventName: f.eventName, eventType: f.eventType, files: [] }).files.push(f)
    }
    return Object.entries(m)
  }, [results.files])

  function onKeyDown(e: React.KeyboardEvent) {
    if (tab !== 'all' || !flat.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(flat.length - 1, c + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); const row = flat[cursor]; if (row) go(row.href) }
  }

  // Keep the highlighted row in view.
  useEffect(() => {
    document.querySelector(`[data-row-idx="${cursor}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  let idx = -1

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent showCloseButton={false} className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-2xl" onKeyDown={onKeyDown}>
        <DialogTitle className="sr-only">{t('search.title')}</DialogTitle>
        <div className="flex items-center gap-3 border-b border-border-soft px-4">
          <Search className="size-4 shrink-0 text-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('search.placeholder')}
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
          {loading && <Loader2 className="size-4 shrink-0 animate-spin text-faint" />}
          <Kbd>Esc</Kbd>
        </div>

        <div className="flex flex-wrap items-center gap-1 px-3 pt-3">
          {(['all', 'files'] as const).map((tb) => (
            <button
              key={tb}
              onClick={() => setTab(tb)}
              className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors', tab === tb ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {tb === 'all' ? <LayoutGrid className="size-3.5" /> : <Folder className="size-3.5" />}
              {tb === 'all' ? t('search.tabAll') : t('search.tabFiles')}
              {tb === 'files' && results.files.length > 0 && <span className="text-[10px] opacity-70">{results.files.length}</span>}
            </button>
          ))}
          {scopeEvent && (
            <div className="ml-auto flex rounded-md border border-border-soft bg-surface-2 p-0.5 text-[11px]">
              <button onClick={() => setScope('event')} title={scopeEvent.name} className={cn('flex max-w-40 items-center gap-1 rounded px-2.5 py-1', scope === 'event' ? 'bg-primary font-bold text-primary-foreground' : 'text-muted-foreground')}>
                <MapPin className="size-3 shrink-0" /><span className="truncate">{t('search.scopeThis')}</span>
              </button>
              <button onClick={() => setScope('all')} className={cn('flex items-center gap-1 rounded px-2.5 py-1', scope === 'all' ? 'bg-primary font-bold text-primary-foreground' : 'text-muted-foreground')}>
                <Globe className="size-3 shrink-0" />{t('search.scopeAll')}
              </button>
            </div>
          )}
        </div>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto p-3">
          {tab === 'all' ? (
            !hasQ ? (
              <Empty icon={Search} text={t('search.typeToSearch')} />
            ) : !loading && flat.length === 0 && results.files.length === 0 ? (
              <Empty icon={Search} text={t('search.noResults')} />
            ) : (
              <>
                {groups.map((g) => (
                  <div key={g.label}>
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-faint">{g.label}</div>
                    {g.rows.map((row) => {
                      idx++
                      const i = idx
                      const Icon = row.icon
                      return (
                        <button
                          key={row.key}
                          data-row-idx={i}
                          onMouseMove={() => setCursor(i)}
                          onClick={() => go(row.href)}
                          className={cn('flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left', cursor === i ? 'bg-accent' : 'hover:bg-muted/50')}
                        >
                          <Icon className={cn('size-4 shrink-0', row.iconClass)} />
                          <span className="truncate text-sm">{row.title}</span>
                          {row.extra}
                          {row.meta && <span className="ml-auto truncate pl-2 text-xs text-faint">{row.meta}</span>}
                        </button>
                      )
                    })}
                  </div>
                ))}
                {results.files.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between px-2 pb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-faint">{t('search.groupFiles')}</span>
                      <button onClick={() => setTab('files')} className="text-[11px] text-sky hover:underline">{t('search.seeAllFiles', { n: results.files.length })}</button>
                    </div>
                    <div className="flex flex-wrap gap-2 px-2">
                      {results.files.slice(0, 6).map((f) => <FileThumb key={f.id} f={f} />)}
                    </div>
                  </div>
                )}
              </>
            )
          ) : !loading && !results.files.length ? (
            <Empty icon={FolderOpen} text={hasQ ? t('search.noResults') : t('search.filesEmpty')} />
          ) : (
            filesByEvent.map(([k, grp]) => (
              <div key={k} className="space-y-2">
                <div className="flex items-center gap-2 px-1 text-xs font-bold">
                  {grp.eventType === 'convention' ? <Store className="size-3.5 text-conv" /> : <Plane className="size-3.5 text-sky" />}
                  {grp.eventName}
                  <span className="text-[10px] font-normal text-faint">{grp.files.length}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {grp.files.map((f) => {
                    const meta = fileMeta(f.fileType)
                    const Icon = meta.icon
                    return (
                      <div key={f.id} className="flex flex-col gap-1.5 rounded-xl border border-border-soft bg-card p-2">
                        <a href={f.url} target="_blank" rel="noreferrer" title={f.name}>
                          {isImage(f.url)
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={f.url} alt="" className="h-24 w-full rounded-md border border-border-soft object-cover" />
                            : <div className="flex h-24 w-full items-center justify-center rounded-md border border-border-soft bg-surface-2"><Icon className={cn('size-7', meta.color)} /></div>}
                        </a>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1"><Icon className={cn('size-3 shrink-0', meta.color)} /><span className="truncate text-xs">{f.name}</span></div>
                          <div className="truncate text-[10px] text-faint">{t(`search.ft.${f.fileType}`)}{f.context ? ` · ${f.context}` : ''}</div>
                        </div>
                        <div className="flex gap-1.5">
                          <a href={f.url} target="_blank" rel="noreferrer" className="flex-1 rounded-md border border-border-soft py-1 text-center text-[11px] text-sky hover:bg-muted/50">{t('search.openFile')}</a>
                          <button onClick={() => go(f.openTo)} title={t('search.locate')} className="rounded-md border border-border-soft px-2 py-1 text-muted-foreground hover:bg-muted/50"><ExternalLink className="size-3.5" /></button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden items-center gap-3 border-t border-border-soft px-4 py-2 text-[11px] text-faint sm:flex">
          <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function FileThumb({ f }: { f: any }) {
  const meta = fileMeta(f.fileType)
  const Icon = meta.icon
  return (
    <a href={f.url} target="_blank" rel="noreferrer" title={f.name}>
      {isImage(f.url)
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={f.url} alt="" className="size-14 rounded-md border border-border-soft object-cover" />
        : <span className="flex size-14 flex-col items-center justify-center gap-1 rounded-md border border-border-soft bg-surface-2 px-1 text-center text-[9px] text-muted-foreground"><Icon className={cn('size-4', meta.color)} /><span className="w-full truncate">{f.name}</span></span>}
    </a>
  )
}

function Empty({ icon: Icon, text }: { icon: React.ElementType; text: string }) {
  return (
    <div className="py-12 text-center text-faint">
      <Icon className="mx-auto mb-2.5 size-9 opacity-50" />
      <p className="text-sm">{text}</p>
    </div>
  )
}
