'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Ban, Loader2, ShoppingBag, Ticket, Plane } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth, useAuthStore } from '@/stores/auth'
import { useEventsStore, type BoothInviteIntrospection } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { FieldLabel } from '@/components/booth/shared'

/** Magic-link landing for a booth-scoped invite: introspect → accept (or sign up and accept). */
export function BoothInviteLanding({ token }: { token: string }) {
  const { t } = useT()
  const router = useRouter()
  const { user, isLoggedIn, loading: authLoading } = useAuth()
  const introspect = useEventsStore((s) => s.introspectBoothInvite)
  const accept = useEventsStore((s) => s.acceptBoothInvite)
  const fetchMe = useAuthStore((s) => s.fetchMe)

  const [intro, setIntro] = useState<BoothInviteIntrospection | null>(null)
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState('')
  const [error, setError] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    introspect(token)
      .then((i) => { if (!cancelled) setIntro(i) })
      .catch((e) => {
        if (cancelled) return
        setFatal(e instanceof ApiError && (e.status === 404 || e.status === 410) ? t('sharing.inviteExpired') : errorMessage(e))
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token, introspect, t])

  async function doAccept(body?: { username: string; password: string }) {
    setSubmitting(true)
    setError('')
    try {
      const res = await accept(token, body)
      await fetchMe()
      const ev = intro?.event.slug ?? res.eventId ?? ''
      const bo = intro?.booth.slug ?? res.boothSlug ?? res.boothId
      router.replace(`/events/${ev}/booth/${bo}`)
    } catch (e) {
      setError(errorMessage(e))
      setSubmitting(false)
    }
  }

  if (loading || authLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    )
  }

  if (fatal || !intro) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="rounded-2xl border border-must/30 bg-card p-8 text-center">
          <Ban className="mx-auto mb-3 size-10 text-must" />
          <p className="font-semibold">{fatal || t('sharing.inviteExpired')}</p>
          <Button asChild variant="ghost" className="mt-4"><Link href="/">{t('nav.allTrips')}</Link></Button>
        </div>
      </div>
    )
  }

  const conv = intro.event.type === 'convention'
  const valid = username.trim() !== '' && password.length >= 6

  return (
    <div className="mx-auto max-w-md px-4 py-10 lg:py-16">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-elevated">
        <div className={cn('flex items-center gap-3.5 p-5', conv ? 'cover-conv' : 'cover-travel')}>
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-black/25">
            <ShoppingBag className={cn('size-6', conv ? 'text-conv' : 'text-sky')} />
          </div>
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              <span className={cn('flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase text-on-accent', conv ? 'bg-conv' : 'bg-sky')}>
                {conv ? <Ticket className="size-3" /> : <Plane className="size-3" />}
                {conv ? t('events.convention') : t('events.travelType')}
              </span>
              <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', intro.level === 'edit' ? 'bg-sky/20 text-sky' : 'bg-white/10 text-white/80')}>
                {intro.level === 'edit' ? t('boothShare.levelEdit') : t('boothShare.levelView')}
              </span>
            </div>
            <h2 className="truncate text-lg font-bold text-white">{intro.booth.name}</h2>
            <p className="truncate text-xs text-white/70">
              {t('boothShare.atEvent')} {intro.event.name}{intro.event.location && ` · ${intro.event.location}`}
            </p>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <h1 className="text-lg font-bold">{t('boothShare.inviteTitle')}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{t('boothShare.inviteSubtitle')}</p>
          </div>

          {isLoggedIn ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {t('sharing.inviteAcceptAs')} <b className="text-foreground">{user?.username}</b>
              </p>
              <Button className={cn('h-11 w-full font-bold', conv ? 'grad-conv' : 'grad-primary')} disabled={submitting} onClick={() => void doAccept()}>
                {submitting ? <Loader2 className="animate-spin" /> : <ArrowRight />}{t('sharing.inviteJoin')}
              </Button>
            </div>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => { e.preventDefault(); if (valid) void doAccept({ username: username.trim(), password }) }}
            >
              <p className="text-sm text-muted-foreground">{t('sharing.inviteSignup')}</p>
              <div>
                <FieldLabel>{t('nav.username')}</FieldLabel>
                <Input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className="h-11" />
              </div>
              <div>
                <FieldLabel>{t('nav.password')}</FieldLabel>
                <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
                <p className="mt-1 text-[11px] text-faint">{t('boothShare.passwordHint')}</p>
              </div>
              <Button type="submit" className={cn('h-11 w-full font-bold', conv ? 'grad-conv' : 'grad-primary')} disabled={!valid || submitting}>
                {submitting ? <Loader2 className="animate-spin" /> : <ArrowRight />}{t('sharing.inviteJoin')}
              </Button>
              <p className="pt-1 text-center text-xs text-muted-foreground">
                {t('sharing.inviteSignin')}{' '}
                <Link href={`/login?redirect=${encodeURIComponent(`/booth-invite/${token}`)}`} className="font-semibold text-sky hover:underline">
                  {t('nav.login')}
                </Link>
              </p>
            </form>
          )}

          {error && <p className="text-xs text-must">{error}</p>}
        </div>
      </div>
    </div>
  )
}
