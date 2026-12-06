'use client'

import { useState } from 'react'
import { Loader2, Lock, Plus, UsersRound, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useEventsStore, type Event } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { sheetDialogClass } from '@/components/booth/shared'
import { PersonDot } from './receipt-shared'

/** Manage the event's travel companions (event_persons). Owner/admin edit; everyone else reads. */
export function ParticipantsDialog({ open, onOpenChange, event }: { open: boolean; onOpenChange: (o: boolean) => void; event: Event }) {
  const { t } = useT()
  const { user, isAdmin } = useAuth()
  const persons = usePersonsStore((s) => s.persons)
  const addEventParticipant = useEventsStore((s) => s.addEventParticipant)
  const removeEventParticipant = useEventsStore((s) => s.removeEventParticipant)
  const [busy, setBusy] = useState<string | null>(null)

  const canManage = isAdmin || (!!user && event.ownerId === user.id)
  const participants = event.participants ?? []
  const ids = new Set(participants.map((p) => p.id))
  const available = persons.filter((p) => !ids.has(p.id))

  async function run(personId: string, fn: () => Promise<void>) {
    setBusy(personId)
    try { await fn() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(null) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={sheetDialogClass}>
        <div className="flex items-start gap-3 pr-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky/15 text-sky"><UsersRound className="size-5" /></span>
          <div className="min-w-0">
            <DialogTitle className="font-display text-lg">{t('participants.title')}</DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">{t('participants.hint')}</DialogDescription>
          </div>
        </div>

        <section>
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-faint">
            {t('participants.assigned')} <span className="mono">({participants.length})</span>
          </h3>
          {participants.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">{t('participants.noneAssigned')}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {participants.map((p) => (
                <li key={p.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-border-soft bg-surface-2 py-1.5 pl-3 pr-1.5">
                  <PersonDot person={p} size="md" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {p.name}
                    {user?.personId === p.id && <span className="ml-1.5 text-xs font-normal text-faint">({t('receipts.you')})</span>}
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => run(p.id, () => removeEventParticipant(event.id, p.id))}
                      title={t('participants.remove')}
                      aria-label={`${t('participants.remove')}: ${p.name}`}
                      className="flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-must/10 hover:text-must disabled:opacity-50"
                    >
                      {busy === p.id ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {canManage ? (
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-faint">{t('participants.addAvailable')}</h3>
            {available.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('participants.noneAvailable')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {available.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => run(p.id, () => addEventParticipant(event.id, p.id))}
                    className={cn(
                      'flex min-h-11 items-center gap-2 rounded-full border border-border bg-card py-1 pl-1.5 pr-3.5 text-sm font-medium transition-colors',
                      'hover:border-sky/60 hover:bg-sky/10 disabled:opacity-50',
                    )}
                  >
                    {busy === p.id ? <Loader2 className="size-5 animate-spin text-sky" /> : <PersonDot person={p} />}
                    {p.name}
                    <Plus className="size-3.5 text-sky" />
                  </button>
                ))}
              </div>
            )}
          </section>
        ) : (
          <p className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" />{t('participants.readOnly')}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
