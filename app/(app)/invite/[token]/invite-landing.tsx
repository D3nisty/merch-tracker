'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Ban, Loader2, MapPin, Plane, Ticket } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth, useAuthStore } from '@/stores/auth'
import { useEventsStore, type InviteIntrospection } from '@/stores/events'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

/** Magic-link landing: introspect the token, then accept as the current user or sign up. */
export function InviteLanding({ token }: { token: string }) {
  const { t } = useT()
  const router = useRouter()
  const { user, isLoggedIn } = useAuth()

  const [intro, setIntro] = useState<InviteIntrospection | null>(null)
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState('')
  const [error, setError] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    useEventsStore.getState().introspectInvite(token)
      .then((r) => { if (!cancelled) setIntro(r) })
      .catch((e) => {
        if (cancelled) return
        setFatal(e instanceof ApiError && (e.status === 404 || e.status === 410) ? t('sharing.inviteExpired') : errorMessage(e, 'Failed to load invite'))
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token, t])

  async function accept(body?: { username: string; password: string }) {
    setSubmitting(true)
    setError('')
    try {
      const res = await useEventsStore.getState().acceptInvite(token, body)
      await useAuthStore.getState().fetchMe()
      router.replace(`/events/${intro?.event.slug ?? res.eventId}`)
      router.refresh()
    } catch (e) {
      setError(errorMessage(e, body ? 'Failed to create account' : 'Failed to accept'))
      setSubmitting(false)
    }
  }

  const canSignup = username.trim().length >= 2 && password.length >= 6

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10 lg:py-16">
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-11 rounded-lg" />
        </div>
      ) : !intro ? (
        <div className="flex flex-col items-center rounded-2xl border border-must/30 bg-card p-8 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-must/10"><Ban className="size-6 text-must" /></div>
          <p className="font-semibold">{fatal}</p>
          <Button asChild variant="outline" className="mt-6"><Link href="/">{t('event.allEvents')}</Link></Button>
        </div>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{t('sharing.inviteTitle')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('sharing.inviteSubtitle')}</p>

          <InviteCard intro={intro} />

          <div className="mt-6 rounded-2xl border border-border-soft bg-card p-5">
            {isLoggedIn ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {t('sharing.inviteAcceptAs')} <b className="text-foreground">{user?.username}</b>
                </p>
                <Button
                  className={cn('h-11 w-full font-semibold', intro.event.type === 'convention' ? 'grad-conv' : 'grad-primary')}
                  disabled={submitting}
                  onClick={() => accept()}
                >
                  {submitting ? <Loader2 className="animate-spin" /> : <ArrowRight />}
                  {t('sharing.inviteJoin')}
                </Button>
              </div>
            ) : (
              <form
                className="space-y-4"
                onSubmit={(e) => { e.preventDefault(); if (canSignup) void accept({ username: username.trim(), password }) }}
              >
                <p className="text-sm font-medium">{t('sharing.inviteSignup')}</p>
                <div className="space-y-1.5">
                  <Label htmlFor="inv-user">{t('nav.username')}</Label>
                  <Input id="inv-user" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} className="h-11" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inv-pass">{t('nav.password')}</Label>
                  <Input id="inv-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
                  {password.length > 0 && password.length < 6 && <p className="text-xs text-muted-foreground">{t('auth.passwordTooShort')}</p>}
                </div>
                <Button
                  type="submit"
                  className={cn('h-11 w-full font-semibold', intro.event.type === 'convention' ? 'grad-conv' : 'grad-primary')}
                  disabled={submitting || !canSignup}
                >
                  {submitting ? <Loader2 className="animate-spin" /> : <ArrowRight />}
                  {t('sharing.inviteJoin')}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  {t('sharing.inviteSignin')}{' '}
                  <Link href={`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`} className="font-semibold text-sky underline-offset-4 hover:underline">
                    {t('nav.login')}
                  </Link>
                </p>
              </form>
            )}
            {error && <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          </div>
        </>
      )}
    </div>
  )
}

function InviteCard({ intro }: { intro: InviteIntrospection }) {
  const { t } = useT()
  const conv = intro.event.type === 'convention'
  return (
    <div className={cn('relative mt-6 overflow-hidden rounded-2xl border p-5', conv ? 'cover-conv border-conv/25' : 'cover-travel border-sky/20')}>
      {conv
        ? <Ticket aria-hidden className="absolute -right-3 -top-3 size-24 rotate-[-14deg] text-conv/15" />
        : <Plane aria-hidden className="absolute -right-3 -top-3 size-24 rotate-[-14deg] text-sky/15" />}
      <div className="relative">
        <div className="mb-2 flex items-center gap-2">
          <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-on-accent', conv ? 'bg-conv' : 'bg-sky')}>
            {conv ? t('events.convention') : t('events.travelType')}
          </span>
          <span className={cn(
            'rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
            intro.level === 'edit' ? 'bg-white/90 text-on-accent' : 'bg-white/10 text-white/80',
          )}>
            {intro.level === 'edit' ? t('sharing.levelEdit') : t('sharing.levelView')}
          </span>
        </div>
        <h2 className="text-xl font-bold text-white">{intro.event.name}</h2>
        {intro.event.location && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-white/70"><MapPin className="size-3.5" />{intro.event.location}</p>
        )}
      </div>
    </div>
  )
}
