'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Copy, Globe, Link2, Loader2, Lock, Plus, Share2, User, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { useEventsStore, type BasicUser, type Event, type EventInvite, type EventShares, type Group } from '@/stores/events'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

type Level = 'view' | 'edit'

function LevelBadge({ level }: { level: Level }) {
  const { t } = useT()
  return (
    <span className={cn(
      'shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
      level === 'edit' ? 'bg-sky/15 text-sky' : 'bg-muted text-muted-foreground',
    )}>
      {level === 'edit' ? t('sharing.levelEdit') : t('sharing.levelView')}
    </span>
  )
}

function LevelSelect({ value, onChange, className }: { value: Level; onChange: (l: Level) => void; className?: string }) {
  const { t } = useT()
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Level)}>
      <SelectTrigger className={cn('h-10 w-full', className)}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="view">{t('sharing.levelView')}</SelectItem>
        <SelectItem value="edit">{t('sharing.levelEdit')}</SelectItem>
      </SelectContent>
    </Select>
  )
}

/** Per-event sharing: direct user + group shares (view/edit) and magic-link invites. */
export function ShareEventDialog({ open, onOpenChange, event }: { open: boolean; onOpenChange: (o: boolean) => void; event: Event }) {
  const { t } = useT()
  const { user, isAdmin } = useAuth()
  const store = useEventsStore.getState
  const eventKey = event.slug ?? event.id
  // Only the owner or an admin manages shares (same rule for invites).
  const canManage = isAdmin || (!!user && event.ownerId === user.id)

  const [shares, setShares] = useState<EventShares>({ users: [], groups: [] })
  const [allUsers, setAllUsers] = useState<BasicUser[]>([])
  const [allGroups, setAllGroups] = useState<Group[]>([])
  const [invites, setInvites] = useState<EventInvite[]>([])
  const [loading, setLoading] = useState(false)

  const [targetType, setTargetType] = useState<'user' | 'group'>('user')
  const [targetId, setTargetId] = useState('')
  const [level, setLevel] = useState<Level>('view')
  const [submitting, setSubmitting] = useState(false)

  const [inviteLevel, setInviteLevel] = useState<Level>('view')
  const [inviteHours, setInviteHours] = useState('')
  const [inviteSubmitting, setInviteSubmitting] = useState(false)
  const [copiedToken, setCopiedToken] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const s = store()
      const tasks: Promise<unknown>[] = [
        s.fetchEventShares(eventKey).then(setShares),
        s.fetchUsers().then(setAllUsers),
        s.fetchGroups().then(setAllGroups),
      ]
      if (canManage) tasks.push(s.fetchEventInvites(eventKey).then(setInvites))
      await Promise.all(tasks)
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to load shares'))
    } finally {
      setLoading(false)
    }
  }, [store, eventKey, canManage])

  useEffect(() => { if (open) void refresh() }, [open, refresh])

  // Hide users already shared with, plus the owner.
  const userOptions = useMemo(() => {
    const shared = new Set(shares.users.map((s) => s.userId))
    return allUsers
      .filter((u) => !shared.has(u.id) && u.id !== event.ownerId)
      .map((u) => ({ value: u.id, label: u.name && u.name !== u.username ? `${u.name} (@${u.username})` : u.username }))
  }, [allUsers, shares.users, event.ownerId])

  const groupOptions = useMemo(() => {
    const shared = new Set(shares.groups.map((s) => s.groupId))
    return allGroups.filter((g) => !shared.has(g.id)).map((g) => ({ value: g.id, label: `${g.name} (${g.memberCount})` }))
  }, [allGroups, shares.groups])

  const options = targetType === 'user' ? userOptions : groupOptions

  async function addShare() {
    if (!targetId) return
    setSubmitting(true)
    try {
      if (targetType === 'user') await store().shareEventWithUser(eventKey, targetId, level)
      else await store().shareEventWithGroup(eventKey, targetId, level)
      setTargetId('')
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to share'))
    } finally {
      setSubmitting(false)
    }
  }

  async function removeShare(shareId: string) {
    try {
      await store().removeShare(eventKey, shareId)
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to revoke'))
    }
  }

  function inviteUrl(token: string) {
    if (typeof window === 'undefined') return `/invite/${token}`
    return `${window.location.origin}/invite/${token}`
  }

  async function createInvite() {
    setInviteSubmitting(true)
    try {
      const hours = inviteHours ? Number(inviteHours) : undefined
      await store().createInvite(eventKey, inviteLevel, hours && hours > 0 ? hours : undefined)
      setInviteHours('')
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to create invite'))
    } finally {
      setInviteSubmitting(false)
    }
  }

  async function revokeInvite(id: string) {
    try {
      await store().revokeInvite(eventKey, id)
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to revoke invite'))
    }
  }

  async function copyInvite(token: string) {
    try {
      await navigator.clipboard.writeText(inviteUrl(token))
      setCopiedToken(token)
      setTimeout(() => setCopiedToken((c) => (c === token ? null : c)), 2000)
    } catch { /* clipboard blocked */ }
  }

  const sectionTitle = 'mb-2 text-[11px] font-bold uppercase tracking-[0.1em] text-faint'
  const row = 'flex items-center gap-2.5 rounded-xl border border-border-soft bg-surface-2 px-3 py-2.5'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <Share2 className="size-4 shrink-0 text-sky" />
            <span className="truncate">{t('sharing.shareEvent')} — {event.name}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">{t('sharing.shareEvent')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className={cn(
            'flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-sm',
            event.isPublic ? 'border-bought/30 bg-bought/10 text-bought' : 'border-border-soft bg-surface-2 text-muted-foreground',
          )}>
            {event.isPublic ? <Globe className="size-4" /> : <Lock className="size-4" />}
            <span className="font-medium">{event.isPublic ? t('sharing.publicEvent') : t('sharing.private')}</span>
          </div>

          {canManage && (
            <div className="space-y-3 rounded-xl border border-border-soft p-3">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1">
                {(['user', 'group'] as const).map((tt) => (
                  <button
                    key={tt}
                    type="button"
                    onClick={() => { setTargetType(tt); setTargetId('') }}
                    className={cn(
                      'flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors',
                      targetType === tt ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tt === 'user' ? <User className="size-3.5" /> : <Users className="size-3.5" />}
                    {tt === 'user' ? t('sharing.user') : t('sharing.group')}
                  </button>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_110px_auto]">
                <Select value={targetId} onValueChange={setTargetId}>
                  <SelectTrigger className="h-10 w-full min-w-0">
                    <SelectValue placeholder={targetType === 'user' ? t('sharing.pickUser') : t('sharing.pickGroup')} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <LevelSelect value={level} onChange={setLevel} />
                <Button onClick={addShare} disabled={!targetId || submitting} className="h-10 grad-primary font-semibold">
                  {submitting ? <Loader2 className="animate-spin" /> : <Plus />}
                  {t('common.add')}
                </Button>
              </div>
            </div>
          )}

          <div>
            <div className={sectionTitle}>{t('sharing.sharedWith')}</div>
            {loading && !shares.users.length && !shares.groups.length ? (
              <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
            ) : shares.users.length === 0 && shares.groups.length === 0 ? (
              <p className="text-sm italic text-muted-foreground">{t('sharing.noShares')}</p>
            ) : (
              <div className="space-y-1.5">
                {shares.users.map((s) => (
                  <div key={s.id} className={row}>
                    <User className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{s.name || s.username}</div>
                      {s.name && s.name !== s.username && <div className="truncate text-xs text-muted-foreground">@{s.username}</div>}
                    </div>
                    <LevelBadge level={s.level} />
                    {canManage && (
                      <Button variant="ghost" size="icon-sm" className="text-must hover:text-must" title={t('sharing.revoke')} aria-label={t('sharing.revoke')} onClick={() => removeShare(s.id)}>
                        <X />
                      </Button>
                    )}
                  </div>
                ))}
                {shares.groups.map((s) => (
                  <div key={s.id} className={row}>
                    <Users className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.groupName}</span>
                    <LevelBadge level={s.level} />
                    {canManage && (
                      <Button variant="ghost" size="icon-sm" className="text-must hover:text-must" title={t('sharing.revoke')} aria-label={t('sharing.revoke')} onClick={() => removeShare(s.id)}>
                        <X />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {canManage && (
            <div className="border-t border-border-soft pt-5">
              <div className={cn(sectionTitle, 'mb-1')}>{t('sharing.inviteLinks')}</div>
              <p className="mb-3 text-xs text-muted-foreground">{t('sharing.inviteLinksDesc')}</p>
              <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_120px_auto]">
                <div className="col-span-2 space-y-1.5 sm:col-span-1">
                  <Label className="text-xs">{t('sharing.inviteLevel')}</Label>
                  <LevelSelect value={inviteLevel} onChange={setInviteLevel} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inv-hours" className="text-xs">{t('sharing.inviteExpiry')}</Label>
                  <Input id="inv-hours" type="number" min={1} inputMode="numeric" placeholder="—" value={inviteHours} onChange={(e) => setInviteHours(e.target.value)} className="h-10" />
                </div>
                <Button onClick={createInvite} disabled={inviteSubmitting} variant="outline" className="h-10 font-semibold">
                  {inviteSubmitting ? <Loader2 className="animate-spin" /> : <Link2 />}
                  {t('sharing.createInviteLink')}
                </Button>
              </div>
              <p className="mb-3 mt-1.5 text-xs text-faint">{t('sharing.inviteExpiryHint')}</p>

              {invites.length === 0 ? (
                <p className="text-sm italic text-muted-foreground">{t('sharing.noShares')}</p>
              ) : (
                <div className="space-y-1.5">
                  {invites.map((inv) => {
                    const copied = copiedToken === inv.token
                    return (
                      <div key={inv.id} className={row}>
                        <Link2 className="size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <code className="mono block truncate text-xs text-sky">{inviteUrl(inv.token)}</code>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {inv.expiresAt ? `${t('sharing.inviteExpires')} ${new Date(inv.expiresAt).toLocaleString()}` : t('sharing.inviteNever')}
                          </div>
                        </div>
                        <LevelBadge level={inv.level} />
                        <Button
                          variant="ghost" size="icon-sm"
                          className={copied ? 'text-bought hover:text-bought' : undefined}
                          title={copied ? t('sharing.inviteCopied') : t('sharing.inviteCopy')}
                          aria-label={t('sharing.inviteCopy')}
                          onClick={() => copyInvite(inv.token)}
                        >
                          {copied ? <Check /> : <Copy />}
                        </Button>
                        <Button variant="ghost" size="icon-sm" className="text-must hover:text-must" title={t('sharing.revoke')} aria-label={t('sharing.revoke')} onClick={() => revokeInvite(inv.id)}>
                          <X />
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
