'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Loader2, Search, Store, Ticket, User, Users, XCircle, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { personColorClass } from '@/lib/person-color'
import { useEventsStore, type BasicUser, type Event, type Group } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader, Segmented } from './parts'

interface AdminBoothRow {
  id: string
  slug: string | null
  name: string
  hallNr: string | null
  boothNr: string | null
  iconPath: string | null
  locationName: string
  eventId: string
  eventName: string
  eventSlug: string | null
}

type Level = 'view' | 'edit'
type Mode = 'ue' | 'ge' | 'ub' | 'gb'
interface Row { id: string; label: string; meta?: string; color?: string | null; group?: string }
interface Result { granted: number; failed: number }

/** Run every grant in parallel; count successes/failures. */
async function runGrants(fns: Array<() => Promise<unknown>>): Promise<Result> {
  let granted = 0, failed = 0
  await Promise.all(fns.map(async (fn) => { try { await fn(); granted++ } catch { failed++ } }))
  return { granted, failed }
}

export function PermissionsAdmin() {
  const { t } = useT()
  const [users, setUsers] = useState<BasicUser[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [events, setEvents] = useState<Event[]>([])
  const [booths, setBooths] = useState<AdminBoothRow[]>([])
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<Mode>('ue')

  useEffect(() => {
    const s = useEventsStore.getState()
    Promise.all([
      s.fetchUsers(),
      s.fetchGroups(),
      api<Event[]>('/api/events'),
      api<AdminBoothRow[]>('/api/admin/booths'),
    ])
      .then(([u, g, e, b]) => { setUsers(u); setGroups(g); setEvents(e); setBooths(b) })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [])

  const userRows = useMemo<Row[]>(() => users.map((u) => ({ id: u.id, label: u.name || u.username, meta: u.role, color: u.color })), [users])
  const groupRows = useMemo<Row[]>(() => groups.map((g) => ({ id: g.id, label: g.name, meta: String(g.memberCount) })), [groups])
  const eventRows = useMemo<Row[]>(() => events.map((e) => ({ id: e.id, label: e.name, meta: e.date ?? undefined })), [events])
  const boothRows = useMemo<Row[]>(() => booths.map((b) => ({
    id: b.id,
    label: b.name,
    meta: [b.locationName, b.hallNr, b.boothNr].filter(Boolean).join(' · '),
    group: b.eventName,
  })), [booths])

  const s = useEventsStore.getState
  const modes: { value: Mode; label: React.ReactNode }[] = [
    { value: 'ue', label: <><span className="sr-only">{t('permissions.usersToEvents')}</span><User className="size-4" /><span className="hidden sm:inline">→</span><Ticket className="size-4" /></> },
    { value: 'ge', label: <><span className="sr-only">{t('permissions.groupsToEvents')}</span><Users className="size-4" /><span className="hidden sm:inline">→</span><Ticket className="size-4" /></> },
    { value: 'ub', label: <><span className="sr-only">{t('permissions.usersToBooths')}</span><User className="size-4" /><span className="hidden sm:inline">→</span><Store className="size-4" /></> },
    { value: 'gb', label: <><span className="sr-only">{t('permissions.groupsToBooths')}</span><Users className="size-4" /><span className="hidden sm:inline">→</span><Store className="size-4" /></> },
  ]

  return (
    <div>
      <PageHeader title={t('permissions.title')} subtitle={t('permissions.description')} />

      <Segmented value={mode} onChange={setMode} options={modes} className="mb-5 max-w-md" />

      {loading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : (
        <>
          <GrantPanel
            hidden={mode !== 'ue'}
            title={t('permissions.usersToEvents')} desc={t('permissions.usersToEventsDesc')}
            subjectLabel={t('permissions.pickUsers')} subjects={userRows} subjectEmpty={t('permissions.emptyUsers')} subjectIcon={User}
            targetLabel={t('permissions.pickEvents')} targets={eventRows} targetEmpty={t('permissions.emptyEvents')} targetIcon={Ticket}
            defaultLevel="view"
            grant={(subj, targ, level) => s().shareEventWithUser(targ, subj, level)}
          />
          <GrantPanel
            hidden={mode !== 'ge'}
            title={t('permissions.groupsToEvents')} desc={t('permissions.groupsToEventsDesc')}
            subjectLabel={t('permissions.pickGroups')} subjects={groupRows} subjectEmpty={t('permissions.emptyGroups')} subjectIcon={Users}
            targetLabel={t('permissions.pickEvents')} targets={eventRows} targetEmpty={t('permissions.emptyEvents')} targetIcon={Ticket}
            defaultLevel="view"
            grant={(subj, targ, level) => s().shareEventWithGroup(targ, subj, level)}
          />
          <GrantPanel
            hidden={mode !== 'ub'}
            title={t('permissions.usersToBooths')} desc={t('permissions.usersToBoothsDesc')}
            subjectLabel={t('permissions.pickUsers')} subjects={userRows} subjectEmpty={t('permissions.emptyUsers')} subjectIcon={User}
            targetLabel={t('permissions.pickBooths')} targets={boothRows} targetEmpty={t('permissions.emptyBooths')} targetIcon={Store}
            defaultLevel="edit"
            grant={(subj, targ, level) => s().shareBoothWithUser(targ, subj, level)}
          />
          <GrantPanel
            hidden={mode !== 'gb'}
            title={t('permissions.groupsToBooths')} desc={t('permissions.groupsToBoothsDesc')}
            subjectLabel={t('permissions.pickGroups')} subjects={groupRows} subjectEmpty={t('permissions.emptyGroups')} subjectIcon={Users}
            targetLabel={t('permissions.pickBooths')} targets={boothRows} targetEmpty={t('permissions.emptyBooths')} targetIcon={Store}
            defaultLevel="edit"
            grant={(subj, targ, level) => s().shareBoothWithGroup(targ, subj, level)}
          />
        </>
      )}
    </div>
  )
}

function GrantPanel({ hidden, title, desc, subjectLabel, subjects, subjectEmpty, subjectIcon, targetLabel, targets, targetEmpty, targetIcon, defaultLevel, grant }: {
  hidden: boolean
  title: string
  desc: string
  subjectLabel: string
  subjects: Row[]
  subjectEmpty: string
  subjectIcon: React.ElementType
  targetLabel: string
  targets: Row[]
  targetEmpty: string
  targetIcon: React.ElementType
  defaultLevel: Level
  grant: (subjectId: string, targetId: string, level: Level) => Promise<unknown>
}) {
  const { t } = useT()
  const [subjectIds, setSubjectIds] = useState<Set<string>>(new Set())
  const [targetIds, setTargetIds] = useState<Set<string>>(new Set())
  const [level, setLevel] = useState<Level>(defaultLevel)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const n = subjectIds.size * targetIds.size

  async function submit() {
    if (!n) return
    setBusy(true)
    setResult(null)
    const fns: Array<() => Promise<unknown>> = []
    for (const target of targetIds) for (const subject of subjectIds) fns.push(() => grant(subject, target, level))
    const r = await runGrants(fns)
    setResult(r)
    setBusy(false)
    if (r.failed === 0) toast.success(t('permissions.grantedN', { n: r.granted }))
    else toast.warning(`${t('permissions.grantedN', { n: r.granted })} · ${t('permissions.failedN', { n: r.failed })}`)
  }

  return (
    <section className={cn('rounded-2xl border border-border-soft bg-card', hidden && 'hidden')}>
      <header className="border-b border-border-soft px-4 py-3.5 sm:px-5">
        <h3 className="font-semibold">{title}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>
      </header>
      <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-2">
        <PickList label={subjectLabel} icon={subjectIcon} rows={subjects} empty={subjectEmpty} selected={subjectIds} onChange={(s) => { setSubjectIds(s); setResult(null) }} />
        <PickList label={targetLabel} icon={targetIcon} rows={targets} empty={targetEmpty} selected={targetIds} onChange={(s) => { setTargetIds(s); setResult(null) }} />
      </div>
      <footer className="flex flex-col gap-3 border-t border-border-soft px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
        <Segmented<Level>
          value={level}
          onChange={setLevel}
          options={[{ value: 'view', label: t('sharing.levelView') }, { value: 'edit', label: t('sharing.levelEdit') }]}
          className="sm:w-56"
        />
        <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
          {result ? (
            <span className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1 text-bought"><CheckCircle2 className="size-3.5" />{t('permissions.grantedN', { n: result.granted })}</span>
              {result.failed > 0 && <span className="flex items-center gap-1 text-must"><XCircle className="size-3.5" />{t('permissions.failedN', { n: result.failed })}</span>}
            </span>
          ) : n > 0 ? (
            <span className="mono text-xs text-faint">{t('settingsArea.grantSummary', { s: subjectIds.size, t: targetIds.size, n })}</span>
          ) : null}
          <Button className="h-11 grad-primary font-semibold" disabled={!n || busy} onClick={submit}>
            {busy ? <Loader2 className="animate-spin" /> : <Zap />}{t('permissions.grantN', { n })}
          </Button>
        </div>
      </footer>
    </section>
  )
}

function PickList({ label, icon: Icon, rows, empty, selected, onChange }: {
  label: string
  icon: React.ElementType
  rows: Row[]
  empty: string
  selected: Set<string>
  onChange: (s: Set<string>) => void
}) {
  const { t } = useT()
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) => `${r.label} ${r.meta ?? ''} ${r.group ?? ''}`.toLowerCase().includes(q))
  }, [rows, query])

  // Rows with a `group` (booths) render under sticky per-event headers.
  const sections = useMemo(() => {
    const out: { group: string | null; rows: Row[] }[] = []
    for (const r of filtered) {
      const g = r.group ?? null
      const last = out[out.length - 1]
      if (last && last.group === g) last.rows.push(r)
      else out.push({ group: g, rows: [r] })
    }
    return out
  }, [filtered])

  function toggle(id: string) {
    const s = new Set(selected)
    if (s.has(id)) s.delete(id); else s.add(id)
    onChange(s)
  }
  function setMany(ids: string[], on: boolean) {
    const s = new Set(selected)
    for (const id of ids) { if (on) s.add(id); else s.delete(id) }
    onChange(s)
  }
  const visibleIds = filtered.map((r) => r.id)

  return (
    <div className="flex min-w-0 flex-col">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Icon className="size-3.5" />{label}
          <span className="mono rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground">{selected.size}</span>
        </span>
        <div className="flex gap-1 text-xs">
          {/* All/None act on the filtered list so "filter + All" selects a subset. */}
          <button type="button" className="min-h-8 rounded-md px-2 font-medium text-sky hover:bg-sky/10" onClick={() => setMany(visibleIds, true)}>{t('permissions.all')}</button>
          <button type="button" className="min-h-8 rounded-md px-2 text-muted-foreground hover:bg-muted" onClick={() => setMany(query ? visibleIds : [...selected], false)}>{t('permissions.none')}</button>
        </div>
      </div>
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('settingsArea.filter')} className="h-10 pl-8 text-sm" />
      </div>
      <div className="h-72 overflow-y-auto rounded-xl border border-border-soft bg-surface-2 p-1">
        {rows.length === 0 ? (
          <p className="py-8 text-center text-xs text-faint">{empty}</p>
        ) : sections.map((sec, i) => (
          <div key={`${sec.group ?? ''}-${i}`}>
            {sec.group !== null && (
              <label className="sticky top-0 z-10 flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg bg-surface-2/95 px-2 text-[11px] font-bold uppercase tracking-wider text-faint backdrop-blur">
                <Checkbox
                  checked={sec.rows.every((r) => selected.has(r.id)) ? true : sec.rows.some((r) => selected.has(r.id)) ? 'indeterminate' : false}
                  onCheckedChange={(c) => setMany(sec.rows.map((r) => r.id), c === true)}
                />
                <span className="truncate">{sec.group}</span>
              </label>
            )}
            {sec.rows.map((r) => (
              <label key={r.id} className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm hover:bg-muted/60', selected.has(r.id) && 'bg-sky/10', sec.group !== null && 'pl-6')}>
                <Checkbox checked={selected.has(r.id)} onCheckedChange={() => toggle(r.id)} />
                {r.color !== undefined && <span className={cn('size-2.5 shrink-0 rounded-full', personColorClass(r.color))} />}
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.meta && <span className="mono ml-auto max-w-[45%] shrink-0 truncate text-[11px] text-faint">{r.meta}</span>}
              </label>
            ))}
          </div>
        ))}
        {rows.length > 0 && filtered.length === 0 && <p className="py-8 text-center text-xs text-faint">—</p>}
      </div>
    </div>
  )
}
