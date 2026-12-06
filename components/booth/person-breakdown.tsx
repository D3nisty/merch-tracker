'use client'

import { Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { personColorClass } from '@/lib/person-color'
import { useEvents, type Booth } from '@/stores/events'
import { usePersonsStore } from '@/stores/persons'
import { formatCostMap, subtractMap } from './shared'

/**
 * Admin-only per-person cost breakdown for one booth, from the per-person
 * marks (planned gross, spent net of realised discount savings). Kept
 * admin-only for mark privacy — regular viewers only see their own totals.
 */
export function PersonBreakdown({ booth }: { booth: Booth }) {
  const { t, locale } = useT()
  const store = useEvents()
  const persons = usePersonsStore((s) => s.persons)

  const personIds = [...new Set((booth.products ?? []).flatMap((p) => (p.marks ?? []).filter((m) => m.isPlanned || m.isPurchased).map((m) => m.personId)))]
  if (!personIds.length) return null

  const rows = personIds.map((pid) => {
    const person = persons.find((p) => p.id === pid) ?? null
    const planned = store.getBoothPlannedByCurrency(booth.id, pid)
    const spent = subtractMap(store.getBoothPaidByCurrency(booth.id, pid), store.getBoothSavingsByCurrency(booth.id, pid))
    return { pid, person, planned: formatCostMap(planned, locale), spent: formatCostMap(spent, locale) }
  }).sort((a, b) => (a.person?.name ?? '~').localeCompare(b.person?.name ?? '~'))

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h3 className="mb-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-faint">
        <Users className="size-3.5" />{t('booth.costByPerson')}
        <span className="rounded bg-muted px-1.5 py-px text-[9px] normal-case tracking-normal">admin</span>
      </h3>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.pid} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className={cn('size-2.5 shrink-0 rounded-full', personColorClass(r.person?.color))} />
              <span className="truncate">{r.person?.name ?? t('booth.unassigned')}</span>
            </span>
            <span className="mono flex gap-3 text-xs">
              <span className="text-planned">{r.planned ?? '—'}</span>
              <span className="text-bought">{r.spent ?? '—'}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
