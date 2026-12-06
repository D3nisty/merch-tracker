'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Users, User, Link2, Copy, Check, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { personColorClass } from '@/lib/person-color'
import {
  useEventsStore, type BasicUser, type Booth, type BoothInvite, type BoothShares, type Event, type Group,
} from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FieldLabel, sheetDialogClass } from './shared'

type Level = 'view' | 'edit'

function LevelToggle({ value, onChange }: { value: Level; onChange: (l: Level) => void }) {
  const { t } = useT()
  return (
    <div className="inline-flex shrink-0 rounded-lg border border-border bg-surface-2 p-0.5">
      {(['view', 'edit'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={value === l}
          onClick={() => onChange(l)}
          className={cn('min-h-8 rounded-md px-3 text-xs font-semibold', value === l ? 'bg-sky text-on-accent' : 'text-muted-foreground hover:text-foreground')}
        >
          {l === 'view' ? t('boothShare.levelView') : t('boothShare.levelEdit')}
        </button>
      ))}
    </div>
  )
}

function LevelBadge({ level }: { level: Level }) {
  const { t } = useT()
  return (
    <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', level === 'edit' ? 'bg-sky/15 text-sky' : 'bg-muted text-muted-foreground')}>
      {level === 'edit' ? t('boothShare.levelEdit') : t('boothShare.levelView')}
    </span>
  )
}

/** Per-booth user/group shares + magic-link invites. Owner/admin only (the page gates opening it). */
export function ShareBoothDialog({ open, onOpenChange, booth, event, canManage }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  booth: Booth
  event: Event
  canManage: boolean
}) {
  const { t, locale } = useT()
  const store = useEventsStore.getState
  const [shares, setShares] = useState<BoothShares>({ users: [], groups: [] })
  const [users, setUsers] = useState<BasicUser[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [invites, setInvites] = useState<BoothInvite[]>([])
  const [loading, setLoading] = useState(false)

  const [targetType, setTargetType] = useState<'user' | 'group'>('user')
  const [targetId, setTargetId] = useState('')
  const [level, setLevel] = useState<Level>('edit')
  const [adding, setAdding] = useState(false)

  const [inviteLevel, setInviteLevel] = useState<Level>('edit')
  const [inviteHours, setInviteHours] = useState('')
  const [minting, setMinting] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const tasks: Promise<unknown>[] = [store().fetchBoothShares(booth.id).then(setShares)]
      if (canManage) {
        tasks.push(store().fetchUsers().then(setUsers))
        tasks.push(store().fetchGroups().then(setGroups))
        tasks.push(store().fetchBoothInvites(booth.id).then(setInvites))
      }
      await Promise.all(tasks)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [booth.id, canManage, store])

  useEffect(() => { if (open) void refresh() }, [open, refresh])

  const availableUsers = useMemo(() => {
    const shared = new Set(shares.users.map((s) => s.userId))
    return users.filter((u) => !shared.has(u.id) && u.id !== event.ownerId)
  }, [users, shares.users, event.ownerId])
  const availableGroups = useMemo(() => {
    const shared = new Set(shares.groups.map((s) => s.groupId))
    return groups.filter((g) => !shared.has(g.id))
  }, [groups, shares.groups])
  const options = targetType === 'user'
    ? availableUsers.map((u) => ({ id: u.id, label: u.name || u.username }))
    : availableGroups.map((g) => ({ id: g.id, label: g.name }))

  async function addShare(e: React.FormEvent) {
    e.preventDefault()
    if (!targetId) return
    setAdding(true)
    try {
      if (targetType === 'user') await store().shareBoothWithUser(booth.id, targetId, level)
      else await store().shareBoothWithGroup(booth.id, targetId, level)
      setTargetId('')
      await refresh()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setAdding(false)
    }
  }

  async function removeShare(id: string, kind: 'user' | 'group') {
    try {
      await store().removeBoothShare(booth.id, id)
      setShares((s) => kind === 'user' ? { ...s, users: s.users.filter((x) => x.id !== id) } : { ...s, groups: s.groups.filter((x) => x.id !== id) })
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const inviteUrl = (token: string) => `${typeof window !== 'undefined' ? window.location.origin : ''}/booth-invite/${token}`

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(inviteUrl(token))
      setCopied(token)
      setTimeout(() => setCopied((c) => (c === token ? null : c)), 1800)
    } catch {
      // Clipboard blocked — the URL is visible in the row for manual copy.
    }
  }

  async function mint() {
    setMinting(true)
    try {
      const hours = Number(inviteHours)
      const inv = await store().createBoothInvite(booth.id, inviteLevel, Number.isFinite(hours) && hours > 0 ? hours : undefined)
      setInvites((i) => [inv, ...i])
      setInviteHours('')
      await copy(inv.token)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setMinting(false)
    }
  }

  async function revoke(id: string) {
    try {
      await store().revokeBoothInvite(booth.id, id)
      setInvites((i) => i.filter((x) => x.id !== id))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const hasShares = shares.users.length + shares.groups.length > 0
  const fmtDate = (iso: string) => new Date(iso).toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(sheetDialogClass, 'sm:max-w-xl')}>
        <DialogHeader>
          <DialogTitle>{t('boothShare.title')}</DialogTitle>
          <DialogDescription>{t('boothShare.description', { name: booth.name })}</DialogDescription>
        </DialogHeader>

        {canManage && (
          <form onSubmit={addShare} className="space-y-2.5 rounded-2xl border border-border bg-surface-2/50 p-3">
            <FieldLabel className="mb-0">{t('boothShare.addShare')}</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
                {(['user', 'group'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={targetType === k}
                    onClick={() => { setTargetType(k); setTargetId('') }}
                    className={cn('flex min-h-8 items-center gap-1 rounded-md px-3 text-xs font-semibold', targetType === k ? 'bg-sky text-on-accent' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {k === 'user' ? <User className="size-3.5" /> : <Users className="size-3.5" />}
                    {k === 'user' ? t('boothShare.user') : t('boothShare.group')}
                  </button>
                ))}
              </div>
              <LevelToggle value={level} onChange={setLevel} />
            </div>
            <div className="flex gap-2">
              <Select value={targetId} onValueChange={setTargetId} disabled={!options.length}>
                <SelectTrigger className="min-w-0 flex-1">
                  <SelectValue placeholder={options.length
                    ? (targetType === 'user' ? t('boothShare.pickUser') : t('boothShare.pickGroup'))
                    : (targetType === 'user' ? t('boothShare.noAvailableUsers') : t('boothShare.noAvailableGroups'))} />
                </SelectTrigger>
                <SelectContent>
                  {options.map((o) => <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button type="submit" disabled={!targetId || adding}>
                {adding && <Loader2 className="animate-spin" />}{t('common.add')}
              </Button>
            </div>
          </form>
        )}

        <div>
          <FieldLabel>{t('boothShare.currentShares')}</FieldLabel>
          {loading && !hasShares ? (
            <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t('common.loading')}</div>
          ) : hasShares ? (
            <ul className="divide-y divide-border-soft rounded-2xl border border-border">
              {shares.users.map((s) => (
                <li key={s.id} className="flex items-center gap-2.5 px-3 py-2">
                  <span className={cn('size-2.5 shrink-0 rounded-full', personColorClass(s.color))} />
                  <span className="min-w-0 flex-1 truncate text-sm">{s.name || s.username}{s.name && <span className="ml-1.5 text-xs text-faint">@{s.username}</span>}</span>
                  <LevelBadge level={s.level} />
                  {canManage && (
                    <button type="button" aria-label={t('sharing.revoke')} onClick={() => void removeShare(s.id, 'user')} className="flex size-9 items-center justify-center rounded-lg text-faint hover:text-must"><X className="size-4" /></button>
                  )}
                </li>
              ))}
              {shares.groups.map((s) => (
                <li key={s.id} className="flex items-center gap-2.5 px-3 py-2">
                  <Users className="size-3.5 shrink-0 text-faint" />
                  <span className="min-w-0 flex-1 truncate text-sm">{s.groupName}</span>
                  <LevelBadge level={s.level} />
                  {canManage && (
                    <button type="button" aria-label={t('sharing.revoke')} onClick={() => void removeShare(s.id, 'group')} className="flex size-9 items-center justify-center rounded-lg text-faint hover:text-must"><X className="size-4" /></button>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-faint">{t('boothShare.emptyShares')}</p>}
        </div>

        {canManage && (
          <div className="space-y-2.5">
            <FieldLabel className="flex items-center gap-1.5"><Link2 className="size-3.5" />{t('boothShare.inviteLinks')}</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <LevelToggle value={inviteLevel} onChange={setInviteLevel} />
              <Input
                type="number"
                min={1}
                value={inviteHours}
                onChange={(e) => setInviteHours(e.target.value)}
                placeholder={t('boothShare.inviteHoursPlaceholder')}
                className="h-9 min-w-0 flex-1 basis-40"
              />
              <Button type="button" variant="outline" onClick={() => void mint()} disabled={minting}>
                {minting ? <Loader2 className="animate-spin" /> : <Link2 />}{t('boothShare.createInvite')}
              </Button>
            </div>
            {invites.length ? (
              <ul className="divide-y divide-border-soft rounded-2xl border border-border">
                {invites.map((inv) => (
                  <li key={inv.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <LevelBadge level={inv.level} />
                        <span className="text-[11px] text-faint">
                          {inv.expiresAt ? `${t('sharing.inviteExpires')} ${fmtDate(inv.expiresAt)}` : t('sharing.inviteNever')}
                        </span>
                      </div>
                      <div className="mono mt-0.5 truncate text-[11px] text-muted-foreground">{inviteUrl(inv.token)}</div>
                    </div>
                    <button type="button" onClick={() => void copy(inv.token)} aria-label={t('boothShare.copyLink')} title={t('boothShare.copyLink')} className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground">
                      {copied === inv.token ? <Check className="size-4 text-bought" /> : <Copy className="size-4" />}
                    </button>
                    <button type="button" onClick={() => void revoke(inv.id)} aria-label={t('boothShare.revokeInvite')} title={t('boothShare.revokeInvite')} className="flex size-9 items-center justify-center rounded-lg text-faint hover:text-must">
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-faint">{t('boothShare.emptyInvites')}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
