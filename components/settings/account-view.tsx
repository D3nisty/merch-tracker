'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTheme } from 'next-themes'
import { Eye, Loader2, Moon, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT, type Locale } from '@/lib/i18n'
import { useAuth, useAuthStore } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useCurrencyStore } from '@/stores/currency'
import { personColorClass, initial } from '@/lib/person-color'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ColorPicker, RoleBadge, Section, Segmented } from './parts'
import { PurchasesSection } from './purchases-section'

export function AccountView() {
  const { t } = useT()
  const { user, isAdmin } = useAuth()
  if (!user) return null
  const name = user.person?.name || user.username
  const roleLabel = t(`sharing.role${user.role.charAt(0).toUpperCase()}${user.role.slice(1)}`)

  return (
    <div className="space-y-5">
      {/* Identity header */}
      <div className="flex items-center gap-4">
        <div className={cn('flex size-14 shrink-0 items-center justify-center rounded-2xl font-display text-2xl font-extrabold text-white shadow-elevated', personColorClass(user.person?.color))}>
          {initial(name)}
        </div>
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-bold lg:text-2xl">{name}</h2>
          <div className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground">
            <span className="truncate">@{user.username}</span>
            <RoleBadge role={user.role} label={roleLabel} />
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <ProfileSection />
        <PreferencesSection />
      </div>

      {isAdmin && <ViewAsSection />}

      <PurchasesSection />

      <PasswordSection />
    </div>
  )
}

function ProfileSection() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const updateMyProfile = useAuthStore((s) => s.updateMyProfile)
  const [name, setName] = useState(user?.person?.name ?? user?.username ?? '')
  const [saving, setSaving] = useState(false)
  const [colorSaving, setColorSaving] = useState(false)
  const current = user?.person?.name ?? ''

  // Keep the input in sync if the name changes elsewhere.
  useEffect(() => { if (current) setName(current) }, [current])

  const trimmed = name.trim()
  const dirty = !!trimmed && trimmed !== current

  async function saveName() {
    if (!dirty) return
    setSaving(true)
    const res = await updateMyProfile({ name: trimmed })
    setSaving(false)
    if (res.ok) {
      toast.success(t('auth.profileUpdated'))
      void usePersonsStore.getState().fetchPersons().catch(() => {})
    } else toast.error(res.message)
  }

  async function pickColor(color: string) {
    if (color === user?.person?.color) return
    setColorSaving(true)
    const res = await updateMyProfile({ color })
    setColorSaving(false)
    if (res.ok) {
      toast.success(t('auth.colorUpdated'))
      void usePersonsStore.getState().fetchPersons().catch(() => {})
    } else toast.error(res.message)
  }

  return (
    <Section title={t('settingsArea.profile')}>
      <div className="space-y-5">
        <div>
          <Label htmlFor="display-name">{t('auth.displayName')}</Label>
          <p className="mb-2 mt-0.5 text-xs text-muted-foreground">{t('auth.displayNameDesc')}</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void saveName() }}>
            <Input id="display-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-11 flex-1" />
            <Button type="submit" className="h-11" disabled={!dirty || saving}>
              {saving && <Loader2 className="animate-spin" />}{t('common.save')}
            </Button>
          </form>
        </div>
        <div>
          <Label>{t('auth.yourColor')}</Label>
          <p className="mb-2 mt-0.5 text-xs text-muted-foreground">{t('auth.yourColorDesc')}</p>
          <ColorPicker value={user?.person?.color} onChange={pickColor} disabled={colorSaving} />
        </div>
      </div>
    </Section>
  )
}

function PreferencesSection() {
  const { t, locale, setLocale } = useT()
  const { isAdmin } = useAuth()
  const { resolvedTheme, setTheme } = useTheme()
  const displayCurrency = useCurrencyStore((s) => s.displayCurrency)
  // next-themes resolves only on the client; avoid a hydration mismatch.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <Section title={t('auth.preferences')}>
      <div className="space-y-5">
        <div>
          <Label className="mb-2 block">{t('auth.language')}</Label>
          <Segmented<Locale>
            value={locale}
            onChange={setLocale}
            options={[{ value: 'en', label: 'English' }, { value: 'de', label: 'Deutsch' }]}
          />
        </div>
        <div>
          <Label className="mb-2 block">{t('auth.appearance')}</Label>
          <Segmented<'dark' | 'light'>
            value={mounted && resolvedTheme === 'light' ? 'light' : 'dark'}
            onChange={setTheme}
            options={[
              { value: 'dark', label: <><Moon className="size-4" />{t('auth.dark')}</> },
              { value: 'light', label: <><Sun className="size-4" />{t('auth.light')}</> },
            ]}
          />
        </div>
        <div>
          <Label className="mb-2 block">{t('auth.displayCurrency')}</Label>
          <div className="flex flex-wrap items-center gap-3">
            <span className="mono rounded-lg border border-border-soft bg-surface-2 px-3 py-2 text-sm font-semibold">{displayCurrency}</span>
            {isAdmin ? (
              <Link href="/admin/settings" className="text-sm font-medium text-sky hover:underline">{t('settingsArea.changeInSettings')}</Link>
            ) : (
              <span className="text-xs text-faint">{t('auth.displayCurrencyAdminOnly')}</span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-faint">{t('auth.displayCurrencyHint')}</p>
        </div>
      </div>
    </Section>
  )
}

function ViewAsSection() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const persons = usePersonsStore((s) => s.persons)
  const currentPersonId = usePersonsStore((s) => s.currentPersonId)
  const selectPerson = usePersonsStore((s) => s.selectPerson)
  const self = user?.personId ?? ''
  const value = currentPersonId ?? self
  const others = persons.filter((p) => p.id !== self)
  const viewing = value !== self ? persons.find((p) => p.id === value) : null

  useEffect(() => { void usePersonsStore.getState().fetchPersons().catch(() => {}) }, [])

  return (
    <Section title={<span className="flex items-center gap-2"><Eye className="size-4 text-sky" />{t('auth.viewAs')}</span>} description={t('auth.viewAsDesc')}>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={value || undefined} onValueChange={(v) => selectPerson(v === self ? (self || null) : v)}>
          <SelectTrigger className="h-11 w-full sm:w-72"><SelectValue placeholder={t('auth.viewAsSelf')} /></SelectTrigger>
          <SelectContent>
            {self && <SelectItem value={self}>{t('auth.viewAsSelf')}</SelectItem>}
            {others.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                <span className={cn('size-2.5 rounded-full', personColorClass(p.color))} />{p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {viewing && (
          <span className="rounded-lg bg-planned/15 px-2.5 py-1.5 text-xs font-medium text-planned">
            {t('settingsArea.viewingAs', { name: viewing.name })}
          </span>
        )}
      </div>
    </Section>
  )
}

function PasswordSection() {
  const { t } = useT()
  const changePassword = useAuthStore((s) => s.changePassword)
  const username = useAuthStore((s) => s.user?.username ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = !!current && next.length >= 6

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) { toast.error(t('auth.passwordTooShort')); return }
    setBusy(true)
    const res = await changePassword(current, next)
    setBusy(false)
    if (res.ok) {
      toast.success(t('auth.passwordChanged'))
      setCurrent(''); setNext('')
    } else toast.error(res.message)
  }

  return (
    <Section title={t('auth.changePassword')}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        {/* Hidden username helps password managers associate the change. */}
        <input type="text" autoComplete="username" value={username} readOnly hidden />
        <div className="space-y-1.5">
          <Label htmlFor="pw-current">{t('auth.currentPassword')}</Label>
          <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className="h-11" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-new">{t('auth.newPassword')}</Label>
          <Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className="h-11" />
        </div>
        <Button type="submit" className="h-11" disabled={!valid || busy}>
          {busy && <Loader2 className="animate-spin" />}{t('common.save')}
        </Button>
        {next.length > 0 && next.length < 6 && <p className="text-xs text-must sm:col-span-3">{t('auth.passwordTooShort')}</p>}
      </form>
    </Section>
  )
}
