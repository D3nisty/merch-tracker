'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Eye, EyeOff, Loader2, ShoppingBag, AlertCircle } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function LoginForm() {
  const { t } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const login = useAuthStore((s) => s.login)
  const logout = useAuthStore((s) => s.logout)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const raw = params.get('redirect')
  // Only same-origin paths — never an absolute URL (open-redirect guard).
  const redirectTo = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!username.trim() || !password) return
    setSubmitting(true)
    setError('')
    const res = await login(username.trim(), password)
    setSubmitting(false)
    if (res.ok) {
      router.replace(redirectTo)
      router.refresh()
    } else setError(res.message || t('auth.invalidCredentials'))
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12">
      {/* Radial glow backdrop */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-[-20%] size-[900px] -translate-x-1/2 rounded-full bg-sky/15 blur-[120px]" />
        <div className="absolute bottom-[-30%] right-[-10%] size-[600px] rounded-full bg-indigo-500/15 blur-[120px]" />
      </div>

      <div className="relative w-full max-w-sm">
        <Link href="/" className="mb-8 flex items-center justify-center gap-2.5">
          <span className="grad-primary flex size-10 items-center justify-center rounded-xl shadow-pop">
            <ShoppingBag className="size-5" />
          </span>
          <span className="font-display text-xl font-bold">merchtracker</span>
        </Link>

        <div className="rounded-2xl border border-border-soft bg-card/80 p-7 shadow-pop backdrop-blur-xl">
          <h1 className="text-xl font-bold">{t('auth.loginTitle')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('auth.loginSubtitle')}</p>

          {user && (
            <div className="mt-5 flex items-center justify-between gap-2 rounded-lg border border-border-soft bg-surface-2 px-3 py-2 text-xs">
              <span className="text-muted-foreground">@{user.username} · {user.role}</span>
              <button onClick={() => void logout()} className="font-semibold text-sky hover:underline">{t('nav.logout')}</button>
            </div>
          )}

          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username">{t('nav.username')}</Label>
              <Input id="username" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} className="h-10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t('nav.password')}</Label>
              <div className="relative">
                <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-10 pr-10" />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-faint hover:text-foreground" aria-label="Toggle password visibility">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <AlertCircle className="size-4 shrink-0" />{error}
              </div>
            )}
            <Button type="submit" disabled={submitting || !username.trim() || !password} className="grad-primary h-10 w-full font-semibold">
              {submitting && <Loader2 className="animate-spin" />}
              {t('nav.signIn')}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
