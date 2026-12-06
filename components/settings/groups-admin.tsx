'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, LogOut, Pencil, Plus, Trash2, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { personColorClass, initial } from '@/lib/person-color'
import { useAuth } from '@/stores/auth'
import { useEventsStore, type BasicUser, type Group, type GroupMember } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from './parts'

export function GroupsAdmin() {
  const { t } = useT()
  const { user: me, isAdmin } = useAuth()
  const [groups, setGroups] = useState<Group[]>([])
  const [allUsers, setAllUsers] = useState<BasicUser[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [members, setMembers] = useState<Record<string, GroupMember[]>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [deleting, setDeleting] = useState<Group | null>(null)
  const [leaving, setLeaving] = useState<{ group: Group; member: GroupMember } | null>(null)

  const refresh = useCallback(async () => {
    try {
      setGroups(await useEventsStore.getState().fetchGroups())
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    useEventsStore.getState().fetchUsers().then(setAllUsers).catch(() => {})
  }, [refresh])

  const usersById = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers])
  const canManage = (g: Group) => isAdmin || g.ownerId === me?.id

  const loadMembers = useCallback(async (groupId: string) => {
    try {
      const list = await useEventsStore.getState().fetchGroupMembers(groupId)
      setMembers((m) => ({ ...m, [groupId]: list }))
    } catch (e) { toast.error(errorMessage(e)) }
  }, [])

  function toggle(g: Group) {
    if (expanded === g.id) { setExpanded(null); return }
    setExpanded(g.id)
    if (!members[g.id]) void loadMembers(g.id)
  }

  async function addMember(groupId: string, userId: string) {
    try {
      await useEventsStore.getState().addGroupMember(groupId, userId)
      await Promise.all([loadMembers(groupId), refresh()])
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function removeMember(groupId: string, memberId: string) {
    try {
      await useEventsStore.getState().removeGroupMember(groupId, memberId)
      await Promise.all([loadMembers(groupId), refresh()])
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function confirmLeave() {
    if (!leaving) return
    try {
      await useEventsStore.getState().removeGroupMember(leaving.group.id, leaving.member.id)
      setExpanded(null)
      setMembers((m) => { const n = { ...m }; delete n[leaving.group.id]; return n })
      await refresh()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function confirmDelete() {
    if (!deleting) return
    try {
      await useEventsStore.getState().deleteGroup(deleting.id)
      if (expanded === deleting.id) setExpanded(null)
      await refresh()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  async function rename(g: Group, name: string) {
    try {
      await useEventsStore.getState().updateGroup(g.id, name)
      setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, name } : x)))
      return true
    } catch (e) { toast.error(errorMessage(e)); return false }
  }

  return (
    <div>
      <PageHeader
        title={t('settingsArea.groups')}
        subtitle={t('settingsArea.groupsSubtitle')}
        actions={<Button className="h-11 grad-primary font-semibold" onClick={() => setCreateOpen(true)}><Plus />{t('sharing.newGroup')}</Button>}
      />

      {loading ? (
        <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-border py-16 text-center">
          <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent"><Users className="size-7 text-sky" /></div>
          <h3 className="text-lg font-semibold">{t('settingsArea.noGroups')}</h3>
          <p className="mb-6 mt-1 max-w-sm text-sm text-muted-foreground">{t('settingsArea.noGroupsDesc')}</p>
          <Button className="grad-primary font-semibold" onClick={() => setCreateOpen(true)}><Plus />{t('sharing.newGroup')}</Button>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => (
            <GroupCard
              key={g.id}
              group={g}
              open={expanded === g.id}
              onToggle={() => toggle(g)}
              members={members[g.id]}
              manage={canManage(g)}
              meId={me?.id}
              ownerName={g.ownerId === me?.id ? t('settingsArea.youOwn') : g.ownerId ? t('settingsArea.ownedBy', { name: usersById.get(g.ownerId)?.name || usersById.get(g.ownerId)?.username || '—' }) : null}
              allUsers={allUsers}
              onAdd={(uid) => addMember(g.id, uid)}
              onRemove={(m) => (m.userId === me?.id ? setLeaving({ group: g, member: m }) : removeMember(g.id, m.id))}
              onDelete={() => setDeleting(g)}
              onRename={(name) => rename(g, name)}
            />
          ))}
        </div>
      )}

      <CreateGroupDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={refresh} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => { if (!o) setDeleting(null) }}
        title={t('sharing.deleteGroup')}
        description={deleting ? `${t('sharing.deleteGroupConfirm')} (${deleting.name})` : undefined}
        onConfirm={confirmDelete}
      />
      <ConfirmDialog
        open={!!leaving}
        onOpenChange={(o) => { if (!o) setLeaving(null) }}
        title={t('settingsArea.leaveGroupTitle')}
        description={leaving ? t('settingsArea.leaveGroupDesc', { name: leaving.group.name }) : undefined}
        confirmLabel={t('sharing.leaveGroup')}
        onConfirm={confirmLeave}
      />
    </div>
  )
}

function GroupCard({ group, open, onToggle, members, manage, meId, ownerName, allUsers, onAdd, onRemove, onDelete, onRename }: {
  group: Group
  open: boolean
  onToggle: () => void
  members: GroupMember[] | undefined
  manage: boolean
  meId: string | undefined
  ownerName: string | null
  allUsers: BasicUser[]
  onAdd: (userId: string) => Promise<void>
  onRemove: (m: GroupMember) => void
  onDelete: () => void
  onRename: (name: string) => Promise<boolean>
}) {
  const { t } = useT()
  const [pick, setPick] = useState('')
  const [adding, setAdding] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [name, setName] = useState(group.name)
  const memberIds = new Set((members ?? []).map((m) => m.userId))
  const candidates = allUsers.filter((u) => !memberIds.has(u.id))
  const usersById = new Map(allUsers.map((u) => [u.id, u]))

  async function add() {
    if (!pick) return
    setAdding(true)
    await onAdd(pick)
    setAdding(false)
    setPick('')
  }

  async function saveName() {
    const n = name.trim()
    if (!n || n === group.name) { setEditingName(false); setName(group.name); return }
    if (await onRename(n)) setEditingName(false)
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border-soft bg-card">
      <div className="flex items-center gap-1 p-1.5 pr-2">
        {editingName ? (
          <form className="flex flex-1 items-center gap-2 p-1" onSubmit={(e) => { e.preventDefault(); void saveName() }}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus className="h-10" aria-label={t('sharing.groupName')} />
            <Button type="submit" size="icon" className="size-10" aria-label={t('common.save')}><Check className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-10" aria-label={t('common.cancel')} onClick={() => { setEditingName(false); setName(group.name) }}><X className="size-4" /></Button>
          </form>
        ) : (
          <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 text-left hover:bg-muted/50">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky/15"><Users className="size-5 text-sky" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{group.name}</span>
              <span className="block truncate text-xs text-faint">
                <span className="mono">{group.memberCount}</span> {t('sharing.groupMembers')}
                {ownerName && <> · {ownerName}</>}
              </span>
            </span>
            <ChevronDown className={cn('size-4 shrink-0 text-faint transition-transform', !open && '-rotate-90')} />
          </button>
        )}
        {manage && !editingName && (
          <>
            <Button variant="ghost" size="icon" className="size-10 text-muted-foreground" aria-label={t('settingsArea.renameGroup')} title={t('settingsArea.renameGroup')} onClick={() => setEditingName(true)}>
              <Pencil className="size-4" />
            </Button>
            <Button variant="ghost" size="icon" className="size-10 text-muted-foreground hover:bg-must/10 hover:text-must" aria-label={t('sharing.deleteGroup')} title={t('sharing.deleteGroup')} onClick={onDelete}>
              <Trash2 className="size-4" />
            </Button>
          </>
        )}
      </div>

      {open && (
        <div className="space-y-2 border-t border-border-soft bg-surface-2/50 p-3 sm:p-4">
          {!members ? (
            <Skeleton className="h-11 rounded-xl" />
          ) : members.length === 0 ? (
            <p className="py-2 text-sm italic text-muted-foreground">{t('sharing.noMembers')}</p>
          ) : (
            <ul className="space-y-1.5">
              {members.map((m) => {
                const u = usersById.get(m.userId)
                const isMe = m.userId === meId
                const canRemove = manage || isMe
                return (
                  <li key={m.id} className="flex items-center gap-3 rounded-xl border border-border-soft bg-card px-3 py-1.5">
                    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white', personColorClass(u?.color))}>
                      {initial(u?.name || m.username)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{u?.name || m.username}{isMe && <span className="ml-1.5 text-[10px] font-bold text-sky">{t('settingsArea.you')}</span>}</span>
                      <span className="block truncate text-xs text-faint">@{m.username}</span>
                    </span>
                    {canRemove && (
                      isMe && !manage ? (
                        <Button variant="ghost" size="sm" className="h-10 text-muted-foreground hover:text-must" onClick={() => onRemove(m)}>
                          <LogOut className="size-4" />{t('sharing.leaveGroup')}
                        </Button>
                      ) : (
                        <Button variant="ghost" size="icon" className="size-10 text-muted-foreground hover:bg-must/10 hover:text-must" aria-label={isMe ? t('sharing.leaveGroup') : t('sharing.revoke')} title={isMe ? t('sharing.leaveGroup') : t('sharing.revoke')} onClick={() => onRemove(m)}>
                          {isMe ? <LogOut className="size-4" /> : <X className="size-4" />}
                        </Button>
                      )
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {manage && members && (
            candidates.length === 0 ? (
              <p className="pt-1 text-xs text-faint">{t('settingsArea.noUsersToAdd')}</p>
            ) : (
              <div className="flex gap-2 pt-1">
                <Select value={pick} onValueChange={setPick}>
                  <SelectTrigger className="h-11 min-w-0 flex-1" aria-label={t('sharing.addMember')}><SelectValue placeholder={t('sharing.pickUser')} /></SelectTrigger>
                  <SelectContent>
                    {candidates.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        <span className={cn('size-2.5 rounded-full', personColorClass(u.color))} />{u.name || u.username}
                        {u.name && u.name !== u.username && <span className="text-xs text-faint">@{u.username}</span>}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button className="h-11" disabled={!pick || adding} onClick={add}>
                  {adding ? <Loader2 className="animate-spin" /> : <Plus />}<span className="hidden sm:inline">{t('sharing.addMember')}</span>
                </Button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}

function CreateGroupDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: () => Promise<void> }) {
  const { t } = useT()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) setName('') }, [open])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await useEventsStore.getState().createGroup(name.trim())
      onOpenChange(false)
      await onCreated()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>{t('sharing.newGroup')}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ng-name">{t('sharing.groupName')}</Label>
            <Input id="ng-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('sharing.groupNamePlaceholder')} autoFocus className="h-11" />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={!name.trim() || busy}>{busy && <Loader2 className="animate-spin" />}{t('common.add')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
