'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { KeyRound, Shield, SlidersHorizontal, UserCog, UserRound, Users } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { useAuth } from '@/stores/auth'

interface NavItem { href: string; label: string; icon: React.ElementType; admin?: boolean }

/** Paths only admins may open. Everything else in the settings area just needs a session. */
const ADMIN_PATHS = ['/admin/users', '/admin/persons', '/admin/permissions', '/admin/settings']

function useNav(): { personal: NavItem[]; admin: NavItem[] } {
  const { t } = useT()
  return {
    personal: [
      { href: '/account', label: t('settingsArea.account'), icon: UserRound },
      { href: '/admin/groups', label: t('settingsArea.groups'), icon: Users },
    ],
    admin: [
      { href: '/admin/users', label: t('settingsArea.users'), icon: UserCog, admin: true },
      { href: '/admin/persons', label: t('settingsArea.persons'), icon: KeyRound, admin: true },
      { href: '/admin/permissions', label: t('settingsArea.permissions'), icon: Shield, admin: true },
      { href: '/admin/settings', label: t('settingsArea.app'), icon: SlidersHorizontal, admin: true },
    ],
  }
}

/**
 * Shared frame for /account and /admin/*: client-side guard (logged-out →
 * /login?redirect=…, non-admin on admin pages → / with a toast) plus the
 * settings sub-navigation (side list on desktop, scrollable pills on mobile).
 * The API enforces the same rules server-side.
 */
export function SettingsFrame({ children }: { children: React.ReactNode }) {
  const { t } = useT()
  const pathname = usePathname()
  const router = useRouter()
  const { user, isAdmin, loading } = useAuth()
  const nav = useNav()
  const adminPage = ADMIN_PATHS.some((p) => pathname.startsWith(p))
  const allowed = !!user && (!adminPage || isAdmin)
  const warned = useRef(false)

  useEffect(() => {
    if (loading) return
    if (!user) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`)
    } else if (adminPage && !isAdmin) {
      if (!warned.current) { warned.current = true; toast.error(t('settingsArea.adminOnly')) }
      router.replace('/')
    }
  }, [loading, user, isAdmin, adminPage, pathname, router, t])

  const items = isAdmin ? [...nav.personal, ...nav.admin] : nav.personal
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/')

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-10">
      <h1 className="mb-4 text-2xl font-bold lg:hidden">{t('settingsArea.title')}</h1>

      {/* Mobile: horizontal pill nav */}
      <nav className="-mx-4 mb-6 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:hidden" aria-label={t('settingsArea.title')}>
        {items.map((it) => (
          <Link
            key={it.href}
            href={it.href}
            className={cn(
              'flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors',
              isActive(it.href)
                ? 'border-sky/40 bg-sky/15 text-foreground'
                : 'border-border-soft bg-card/60 text-muted-foreground hover:text-foreground',
            )}
          >
            <it.icon className={cn('size-4', isActive(it.href) && 'text-sky')} />
            {it.label}
          </Link>
        ))}
      </nav>

      <div className="flex gap-10">
        {/* Desktop: side list */}
        <aside className="hidden w-52 shrink-0 lg:block">
          <div className="sticky top-24">
            <h1 className="mb-5 text-2xl font-bold">{t('settingsArea.title')}</h1>
            <SideGroup label={t('settingsArea.personal')} items={nav.personal} isActive={isActive} />
            {isAdmin && <SideGroup label={t('settingsArea.administration')} items={nav.admin} isActive={isActive} />}
          </div>
        </aside>

        <div className="min-w-0 flex-1">{allowed ? children : null}</div>
      </div>
    </div>
  )
}

function SideGroup({ label, items, isActive }: { label: string; items: NavItem[]; isActive: (h: string) => boolean }) {
  return (
    <div className="mb-5">
      <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-faint">{label}</div>
      <div className="flex flex-col gap-0.5">
        {items.map((it) => (
          <Link
            key={it.href}
            href={it.href}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive(it.href) ? 'bg-accent font-semibold text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <it.icon className={cn('size-4', isActive(it.href) && 'text-sky')} />
            {it.label}
          </Link>
        ))}
      </div>
    </div>
  )
}
