'use client'

import { useCallback, useEffect, useState } from 'react'
import { Link2Off, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/api'
import { personColorClass } from '@/lib/person-color'
import { usePersonsStore } from '@/stores/persons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from './parts'

interface AdminPerson {
  id: string
  name: string
  color: string
  createdAt: string
  linkedUser: { userId: string; username: string } | null
  markCount: number
  productCount: number
}

export function PersonsAdmin() {
  const { t } = useT()
  const [persons, setPersons] = useState<AdminPerson[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [deleting, setDeleting] = useState<AdminPerson | null>(null)
  const [orphansOpen, setOrphansOpen] = useState(false)

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      setPersons(await api<AdminPerson[]>('/api/admin/persons'))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  const orphans = persons.filter((p) => !p.linkedUser)

  async function deletePerson() {
    if (!deleting) return
    try {
      await api(`/api/admin/persons/${deleting.id}`, { method: 'DELETE' })
      await refresh()
      void usePersonsStore.getState().fetchPersons().catch(() => {})
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function deleteOrphans() {
    try {
      await api('/api/admin/persons/orphans', { method: 'DELETE' })
      await refresh()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <div>
      <PageHeader
        title={t('admin.personsTitle')}
        subtitle={t('admin.personsDescription')}
        actions={
          <>
            <Button variant="outline" className="h-11" onClick={refresh} disabled={refreshing}>
              {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}{t('common.refresh')}
            </Button>
            {orphans.length > 0 && (
              <Button variant="destructive" className="h-11" onClick={() => setOrphansOpen(true)}>
                <Trash2 />{t('admin.deleteAllOrphans', { n: orphans.length })}
              </Button>
            )}
          </>
        }
      />

      {!loading && (
        <p className="mb-3 text-xs text-faint">{t('settingsArea.personsCount', { n: persons.length, o: orphans.length })}</p>
      )}

      <div className="overflow-hidden rounded-2xl border border-border-soft bg-card">
        {/* Column header (desktop) */}
        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_5rem_7rem_2.75rem] items-center gap-3 border-b border-border-soft bg-surface-2 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-faint md:grid">
          <span>{t('admin.personName')}</span>
          <span>{t('admin.linkedUser')}</span>
          <span className="text-right">{t('admin.markCount')}</span>
          <span className="text-right">{t('admin.productCount')}</span>
          <span />
        </div>
        {loading ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 rounded-xl" />)}</div>
        ) : persons.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('admin.noPersons')}</p>
        ) : (
          <ul className="divide-y divide-border-soft">
            {persons.map((p) => (
              <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-x-3 gap-y-1 px-4 py-2.5 md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_5rem_7rem_2.75rem]">
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={cn('size-3 shrink-0 rounded-full', personColorClass(p.color))} />
                  <span className="truncate font-medium">{p.name}</span>
                </span>
                {/* On mobile the meta collapses under the name */}
                <span className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3 text-xs md:col-start-auto md:row-start-auto md:contents">
                  <span className="min-w-0 truncate md:text-sm">
                    {p.linkedUser
                      ? <span className="text-muted-foreground">@{p.linkedUser.username}</span>
                      : <span className="inline-flex items-center gap-1 italic text-planned"><Link2Off className="size-3" />{t('admin.unlinked')}</span>}
                  </span>
                  <span className="mono tabular-nums text-faint md:text-right md:text-sm md:text-muted-foreground">
                    <span className="md:hidden">{t('admin.markCount')}: </span>{p.markCount}
                  </span>
                  <span className="mono tabular-nums text-faint md:text-right md:text-sm md:text-muted-foreground">
                    <span className="md:hidden">{t('admin.productCount')}: </span>{p.productCount}
                  </span>
                </span>
                <span className="col-start-2 row-span-2 row-start-1 flex justify-end md:col-start-auto md:row-span-1 md:row-start-auto">
                  {!p.linkedUser ? (
                    <Button variant="ghost" size="icon" className="size-10 text-muted-foreground hover:bg-must/10 hover:text-must" aria-label={t('admin.deletePerson')} onClick={() => setDeleting(p)}>
                      <Trash2 className="size-4" />
                    </Button>
                  ) : <span className="pr-4 text-xs text-faint">—</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => { if (!o) setDeleting(null) }}
        title={t('admin.deletePerson')}
        description={deleting ? t('admin.deletePersonDesc', { name: deleting.name, marks: deleting.markCount }) : undefined}
        onConfirm={deletePerson}
      />
      <ConfirmDialog
        open={orphansOpen}
        onOpenChange={setOrphansOpen}
        title={t('admin.deleteAllOrphansConfirm')}
        description={t('admin.deleteAllOrphansDesc', { n: orphans.length })}
        onConfirm={deleteOrphans}
      />
    </div>
  )
}
