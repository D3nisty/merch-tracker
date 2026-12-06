'use client'

import Link from 'next/link'
import { MoreVertical, Eye, Map, Trash2, Ticket, Plane, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { useAuth } from '@/stores/auth'
import type { Event } from '@/stores/events'
import { countdown, formatDateRange } from '@/lib/format'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export function EventCard({ event, onDelete }: { event: Event; onDelete: (id: string) => void }) {
  const { t, locale } = useT()
  const { user, isAdmin, isEditing } = useAuth()
  const conv = event.type === 'convention'
  const slug = event.slug ?? event.id

  const locationCount = event.locationCount ?? event.locations?.length ?? 0
  const boothCount = event.boothCount ?? event.locations?.reduce((s, l) => s + (l.booths?.length ?? 0), 0) ?? 0
  const total = event.totalProducts ?? 0
  const bought = event.purchasedProducts ?? 0
  const progress = total ? Math.round((bought / total) * 100) : 0
  const done = total > 0 && bought >= total
  const shared = !!event.ownerId && !!user && event.ownerId !== user.id && !isAdmin
  const cd = countdown(event.date, event.dateTo, locale)

  return (
    <div className="group relative">
      <Link
        href={`/events/${slug}`}
        className={cn(
          'block overflow-hidden rounded-2xl border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-pop',
          conv ? 'border-conv/20 hover:border-conv/50' : 'border-border hover:border-sky/40',
        )}
      >
        <div className={cn('relative flex h-24 items-end justify-between p-4', conv ? 'cover-conv' : 'cover-travel')}>
          {conv
            ? <Ticket className="absolute right-4 top-4 size-10 rotate-[-12deg] text-conv/25" />
            : <Plane className="absolute right-4 top-4 size-10 rotate-[-12deg] text-sky/25" />}
          <div className="flex items-center gap-1.5">
            <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-on-accent', conv ? 'bg-conv' : 'bg-sky')}>
              {conv ? t('events.convention') : t('events.travelType')}
            </span>
            {shared && (
              <span className="flex items-center gap-1 rounded-md bg-bought/20 px-1.5 py-0.5 text-[10px] font-bold text-bought">
                <Users className="size-3" />SHARED
              </span>
            )}
          </div>
          {cd && (
            <span className={cn(
              'rounded-full px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur',
              cd.tone === 'live' ? 'bg-bought text-on-accent' : cd.tone === 'soon' ? 'bg-planned/90 text-on-accent' : 'bg-black/30 text-white/80',
            )}>
              {cd.tone === 'live' && <span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-on-accent align-middle" />}
              {cd.label}
            </span>
          )}
        </div>

        <div className="p-4">
          <h3 className="truncate text-base font-bold">{event.name}</h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {[event.location, formatDateRange(event.date, event.dateTo, locale)].filter(Boolean).join(' · ') || ' '}
          </p>

          <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
            <span><b className="text-foreground">{locationCount}</b> {conv ? t('events.halls') : t('events.locations')}</span>
            <span><b className="text-foreground">{boothCount}</b> {conv ? t('events.booths') : t('events.shops')}</span>
            <span className="ml-auto mono text-bought"><b>{bought}</b>/{total}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn('h-full rounded-full transition-[width] duration-500', done ? 'bg-bought' : conv ? 'bg-gradient-to-r from-conv to-bought' : 'grad-progress')}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </Link>

      <div className="absolute right-2.5 top-2.5 z-10 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button aria-label="Actions" className="flex size-8 items-center justify-center rounded-lg bg-black/30 text-white backdrop-blur transition-colors hover:bg-black/50">
              <MoreVertical className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild><Link href={`/events/${slug}`}><Eye />{t('common.view')}</Link></DropdownMenuItem>
            {conv && <DropdownMenuItem asChild><Link href={`/events/${slug}/hallplan`}><Map />{t('events.hallPlan')}</Link></DropdownMenuItem>}
            {isEditing && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(event.id)}><Trash2 />{t('common.delete')}</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
