'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { errorMessage } from '@/lib/api'
import { personColorClass, initial } from '@/lib/person-color'
import { useAuth, useAuthStore } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useEventsStore, type AdminUser } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ColorPicker, PageHeader, RoleBadge } from './parts'

type Role = AdminUser['role']
const ROLES: Role[] = ['admin', 'editor', 'user']

/** Map the API's English rail errors onto localised strings. */
function useRailMessage() {
  const { t } = useT()
  return (e: unknown) => {
    const msg = errorMessage(e)
    if (/demote the last admin/i.test(msg)) return t('sharing.cannotDemoteLastAdmin')
    if (/demote yourself/i.test(msg)) return t('sharing.cannotDemoteSelf')
    if (/delete the last admin/i.test(msg)) return t('settingsArea.cannotDeleteLastAdmin')
    if (/delete your own account/i.test(msg)) return t('settingsArea.cannotDeleteSelf')
    return msg
  }
}

export function UsersAdmin() {
  const { t, locale } = useT()
  const { user: me } = useAuth()
  const rail = useRailMessage()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [deleting, setDeleting] = useState<AdminUser | null>(null)

  const refresh = useCallback(async () => {
    try {
      setUsers(await useEventsStore.getState().fetchAdminUsers())
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  const adminCount = users.filter((u) => u.role === 'admin').length
  const roleLabel = (r: Role) => t(`sharing.role${r.charAt(0).toUpperCase()}${r.slice(1)}`)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return users
    return users.filter((u) => `${u.username} ${u.name ?? ''}`.toLowerCase().includes(q))
  }, [users, query])

  async function confirmDelete() {
    if (!deleting) return
    try {
      await useEventsStore.getState().deleteAdminUser(deleting.id)
      toast.success(t('settingsArea.userDeleted'))
      await refresh()
    } catch (e) { toast.error(rail(e)) }
  }

  return (
    <div>
      <PageHeader
        title={t('settingsArea.users')}
        subtitle={t('settingsArea.usersSubtitle')}
        actions={<Button className="h-11 grad-primary font-semibold" onClick={() => setCreateOpen(true)}><Plus />{t('sharing.newUser')}</Button>}
      />

      <div className="relative mb-4 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('settingsArea.searchUsers')} className="h-11 pl-9" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-border-soft bg-card">
        {loading ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : (
          <ul className="divide-y divide-border-soft">
            {filtered.map((u) => {
              const isMe = u.id === me?.id
              const lastAdmin = u.role === 'admin' && adminCount <= 1
              const display = u.name || u.username
              return (
                <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                  <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white', personColorClass(u.color))}>
                    {initial(display)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{display}</span>
                      {isMe && <span className="shrink-0 rounded bg-sky/15 px-1.5 py-0.5 text-[10px] font-bold text-sky">{t('settingsArea.you')}</span>}
                    </div>
                    <div className="truncate text-xs text-faint">
                      @{u.username} · {t('settingsArea.joined', { date: new Date(u.createdAt).toLocaleDateString(locale === 'de' ? 'de-DE' : 'en-GB') })}
                    </div>
                  </div>
                  <div className="hidden flex-col items-end gap-1 sm:flex">
                    <RoleBadge role={u.role} label={roleLabel(u.role)} />
                    {lastAdmin && <span className="text-[10px] text-faint">{t('settingsArea.lastAdmin')}</span>}
                  </div>
                  <Button variant="ghost" size="icon" className="size-10" aria-label={t('settingsArea.editUser')} onClick={() => setEditing(u)}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost" size="icon"
                    className="size-10 text-muted-foreground hover:bg-must/10 hover:text-must"
                    aria-label={t('sharing.deleteUser')}
                    disabled={isMe || lastAdmin}
                    title={isMe ? t('settingsArea.cannotDeleteSelf') : lastAdmin ? t('settingsArea.cannotDeleteLastAdmin') : t('sharing.deleteUser')}
                    onClick={() => setDeleting(u)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} roleLabel={roleLabel} onCreated={refresh} />
      <EditUserDialog
        user={editing}
        onOpenChange={(o) => { if (!o) setEditing(null) }}
        roleLabel={roleLabel}
        isMe={editing?.id === me?.id}
        lastAdmin={editing?.role === 'admin' && adminCount <= 1}
        onSaved={refresh}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => { if (!o) setDeleting(null) }}
        title={t('sharing.deleteUser')}
        description={deleting ? `${t('sharing.deleteUserConfirm')} (@${deleting.username})` : undefined}
        onConfirm={confirmDelete}
      />
    </div>
  )
}

function RoleSelect({ value, onChange, roleLabel, disabled, id }: { value: Role; onChange: (r: Role) => void; roleLabel: (r: Role) => string; disabled?: boolean; id?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role)} disabled={disabled}>
      <SelectTrigger id={id} className="h-11 w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        {ROLES.map((r) => <SelectItem key={r} value={r}>{roleLabel(r)}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

function CreateUserDialog({ open, onOpenChange, roleLabel, onCreated }: {
  open: boolean; onOpenChange: (o: boolean) => void; roleLabel: (r: Role) => string; onCreated: () => Promise<void>
}) {
  const { t } = useT()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('user')
  const [busy, setBusy] = useState(false)
  const valid = username.trim().length >= 2 && password.length >= 6

  useEffect(() => { if (open) { setUsername(''); setPassword(''); setRole('user') } }, [open])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    try {
      await useEventsStore.getState().createAdminUser({ username: username.trim(), password, role })
      toast.success(t('settingsArea.userCreated'))
      onOpenChange(false)
      await onCreated()
      void usePersonsStore.getState().fetchPersons().catch(() => {})
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>{t('sharing.newUser')}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nu-name">{t('nav.username')}</Label>
            <Input id="nu-name" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" autoFocus className="h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nu-pass">{t('nav.password')}</Label>
            <Input id="nu-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="h-11" />
            {password.length > 0 && password.length < 6 && <p className="text-xs text-must">{t('auth.passwordTooShort')}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nu-role">{t('sharing.role')}</Label>
            <RoleSelect id="nu-role" value={role} onChange={setRole} roleLabel={roleLabel} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={!valid || busy}>{busy && <Loader2 className="animate-spin" />}{t('common.add')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditUserDialog({ user, onOpenChange, roleLabel, isMe, lastAdmin, onSaved }: {
  user: AdminUser | null
  onOpenChange: (o: boolean) => void
  roleLabel: (r: Role) => string
  isMe: boolean
  lastAdmin: boolean
  onSaved: () => Promise<void>
}) {
  const { t } = useT()
  const rail = useRailMessage()
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('user')
  const [password, setPassword] = useState('')
  const [color, setColor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) return
    setName(user.name ?? user.username)
    setRole(user.role)
    setPassword('')
    setColor(user.color)
  }, [user])

  // Rails: an admin can't demote themselves, and the last admin stays admin.
  const roleLocked = user?.role === 'admin' && (isMe || lastAdmin)
  const roleHint = user?.role === 'admin' ? (lastAdmin ? t('settingsArea.lastAdminHint') : isMe ? t('settingsArea.selfDemoteHint') : null) : null
  const valid = !!name.trim() && name.trim().length <= 60 && (password.length === 0 || password.length >= 6)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!user || !valid) return
    setBusy(true)
    try {
      const body: { role?: Role; password?: string; color?: string; name?: string } = { role }
      if (password) body.password = password
      if (color) body.color = color
      if (name.trim()) body.name = name.trim()
      await useEventsStore.getState().updateAdminUser(user.id, body)
      toast.success(t('settingsArea.userUpdated'))
      // Editing yourself here should update the shell's avatar/name too.
      if (isMe) {
        const me = useAuthStore.getState().user
        if (me?.person) useAuthStore.setState({ user: { ...me, role, person: { ...me.person, name: body.name ?? me.person.name, color: body.color ?? me.person.color } } })
      }
      onOpenChange(false)
      await onSaved()
      void usePersonsStore.getState().fetchPersons().catch(() => {})
    } catch (err) {
      toast.error(rail(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('settingsArea.editUser')}</DialogTitle>
          {user && <DialogDescription>@{user.username}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="eu-name">{t('auth.displayName')}</Label>
            <Input id="eu-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-11" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="eu-role">{t('sharing.role')}</Label>
              <RoleSelect id="eu-role" value={role} onChange={setRole} roleLabel={roleLabel} disabled={roleLocked} />
              {roleHint && <p className="text-xs text-faint">{roleHint}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="eu-pass">{t('sharing.setPassword')}</Label>
              <Input id="eu-pass" type="password" value={password} placeholder={t('auth.newPassword')} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="h-11" />
              <p className={cn('text-xs', password.length > 0 && password.length < 6 ? 'text-must' : 'text-faint')}>
                {password.length > 0 && password.length < 6 ? t('auth.passwordTooShort') : t('settingsArea.passwordHint')}
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('auth.yourColor')}</Label>
            <ColorPicker value={color} onChange={setColor} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={!valid || busy}>{busy && <Loader2 className="animate-spin" />}{t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
