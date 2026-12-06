'use client'

import { OfflineStatus } from '@/components/pwa/offline-status'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useMemo } from 'react'
import { useTheme } from 'next-themes'
import {
  ShoppingBag, LayoutGrid, Plane, Ticket, Users, Settings, Search, Plus, Moon, Sun,
  LogOut, UserCog, Shield, SlidersHorizontal, UserRound, KeyRound, ChevronsUpDown, LogIn,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { useAuth, useAuthStore } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useUiStore } from '@/stores/ui'
import { useEventsStore } from '@/stores/events'
import { personColorClass, initial } from '@/lib/person-color'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/shell/kbd'
import { SearchPalette } from '@/components/search/search-palette'

type NavKey = 'all' | 'travel' | 'convention' | 'groups' | 'settings' | null

function useActiveNav(): NavKey {
  const pathname = usePathname()
  const params = useSearchParams()
  const currentType = useEventsStore((s) => s.currentEvent?.type)
  if (pathname === '/') {
    const type = params.get('type')
    return type === 'travel' ? 'travel' : type === 'convention' ? 'convention' : 'all'
  }
  if (pathname.startsWith('/events/') && currentType) return currentType === 'convention' ? 'convention' : 'travel'
  if (pathname.startsWith('/admin/groups')) return 'groups'
  if (pathname.startsWith('/account') || pathname.startsWith('/admin')) return 'settings'
  return null
}

/** True on convention detail pages → indigo accent instead of sky. */
function useConvContext() {
  const pathname = usePathname()
  const type = useEventsStore((s) => s.currentEvent?.type)
  return pathname.startsWith('/events/') && type === 'convention'
}

function Brand({ conv }: { conv: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-2 pb-5 pt-1">
      <span className={cn('flex size-8 items-center justify-center rounded-[10px] shadow-elevated', conv ? 'grad-conv' : 'grad-primary')}>
        <ShoppingBag className="size-4 text-on-accent" />
      </span>
      <span className="font-display text-[15px] font-bold tracking-tight">kaimono</span>
    </Link>
  )
}

function NavLink({ href, icon: Icon, label, active, conv }: { href: string; icon: React.ElementType; label: string; active: boolean; conv: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        active ? 'bg-accent text-foreground font-semibold' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
      )}
    >
      <Icon className={cn('size-4 shrink-0', active && (conv ? 'text-conv' : 'text-sky'))} />
      {label}
    </Link>
  )
}

function ContextLocations({ conv }: { conv: boolean }) {
  const { t } = useT()
  const pathname = usePathname()
  const event = useEventsStore((s) => s.currentEvent)
  if (!event || !pathname.startsWith('/events/') || !event.locations?.length) return null
  const slug = event.slug ?? event.id
  return (
    <div className="mt-4">
      <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-faint">
        {conv ? t('nav.thisConvention') : t('nav.thisTrip')}
      </div>
      <div className="flex flex-col gap-0.5">
        {event.locations.map((loc) => (
          <Link
            key={loc.id}
            href={`/events/${slug}#loc-${loc.id}`}
            className="flex items-center gap-2.5 truncate rounded-md px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <span className={cn('size-1.5 shrink-0 rounded-full', conv ? 'bg-conv/70' : 'bg-sky/70')} />
            <span className="truncate">{loc.name}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const { t } = useT()
  const router = useRouter()
  const { user, isAdmin } = useAuth()
  const logout = useAuthStore((s) => s.logout)
  if (!user) {
    return compact ? (
      <Link href="/login" className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground"><LogIn className="size-4" /></Link>
    ) : (
      <Button asChild variant="outline" className="w-full justify-start gap-2"><Link href="/login"><LogIn />{t('nav.signIn')}</Link></Button>
    )
  }
  const name = user.person?.name ?? user.username
  const avatar = (
    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white', personColorClass(user.person?.color))}>
      {initial(name)}
    </span>
  )
  async function doLogout() {
    await logout()
    usePersonsStore.getState().selectPerson(null)
    router.push('/')
    router.refresh()
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <button className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">{avatar}</button>
        ) : (
          <button className="flex w-full items-center gap-2.5 rounded-lg border border-border-soft bg-card/60 p-2 text-left transition-colors hover:bg-muted/60">
            {avatar}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{name}</span>
              <span className="block truncate text-[11px] capitalize text-muted-foreground">{user.role}</span>
            </span>
            <ChevronsUpDown className="size-4 text-faint" />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? 'end' : 'start'} side={compact ? 'top' : 'top'} className="w-56">
        <DropdownMenuLabel className="text-xs text-muted-foreground">@{user.username}</DropdownMenuLabel>
        <DropdownMenuItem asChild><Link href="/account"><UserRound />{t('nav.account')}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/admin/groups"><Users />{t('nav.adminGroups')}</Link></DropdownMenuItem>
        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link href="/admin/users"><UserCog />{t('nav.adminUsers')}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/admin/persons"><KeyRound />{t('nav.adminPersons')}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/admin/permissions"><Shield />{t('nav.adminPermissions')}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/admin/settings"><SlidersHorizontal />{t('nav.adminSettings')}</Link></DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={doLogout}><LogOut />{t('nav.logout')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
      <Sun className="hidden size-4 dark:block" />
      <Moon className="size-4 dark:hidden" />
    </Button>
  )
}

function LanguageToggle() {
  const { locale, setLocale } = useT()
  return (
    <div className="flex rounded-full border border-border-soft bg-card/60 p-0.5 text-[11px] font-bold">
      {(['en', 'de'] as const).map((l) => (
        <button
          key={l}
          onClick={() => setLocale(l)}
          className={cn('rounded-full px-2.5 py-1 uppercase transition-colors', locale === l ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const { t } = useT()
  const router = useRouter()
  const pathname = usePathname()
  const active = useActiveNav()
  const conv = useConvContext()
  const { isLoggedIn } = useAuth()
  const openSearch = useUiStore((s) => s.openSearch)
  const globalSearch = useUiStore((s) => s.globalSearch)
  const setGlobalSearch = useUiStore((s) => s.setGlobalSearch)
  const fab = useUiStore((s) => s.fab)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openSearch(useUiStore.getState().globalSearch)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openSearch])

  const nav = useMemo(() => [
    { key: 'all' as const, href: '/', icon: LayoutGrid, label: t('nav.allTrips') },
    { key: 'travel' as const, href: '/?type=travel', icon: Plane, label: t('events.travel') },
    { key: 'convention' as const, href: '/?type=convention', icon: Ticket, label: t('events.conventions') },
  ], [t])

  const onHome = pathname === '/'

  return (
    <div className="flex min-h-dvh">
      {/* ── Sidebar (desktop) ── */}
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col border-r border-border-soft bg-sidebar px-3 py-5 lg:flex">
        <Brand conv={conv} />
        <nav className="flex flex-col gap-0.5">
          {nav.map(({ key, ...n }) => <NavLink key={key} {...n} active={active === key} conv={conv} />)}
        </nav>
        <div className="mx-2 my-3 h-px bg-border-soft" />
        {isLoggedIn && <NavLink href="/admin/groups" icon={Users} label={t('nav.groups')} active={active === 'groups'} conv={conv} />}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ContextLocations conv={conv} />
        </div>
        <div className="flex flex-col gap-2 pt-3">
          {isLoggedIn && <NavLink href="/account" icon={Settings} label={t('nav.settings')} active={active === 'settings'} conv={conv} />}
          <UserMenu />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* ── Top bar ── */}
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border-soft bg-background/80 px-4 backdrop-blur-xl lg:h-16 lg:px-8">
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <span className={cn('flex size-7 items-center justify-center rounded-lg', conv ? 'grad-conv' : 'grad-primary')}>
              <ShoppingBag className="size-3.5 text-on-accent" />
            </span>
            <span className="font-display text-sm font-bold">kaimono</span>
          </Link>

          {/* Search: inline filter on the trips page, palette trigger everywhere */}
          <div className="hidden max-w-md flex-1 md:block">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input
                value={onHome ? globalSearch : ''}
                readOnly={!onHome}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onFocus={() => { if (!onHome) openSearch() }}
                onKeyDown={(e) => { if (e.key === 'Enter') openSearch(globalSearch) }}
                placeholder={t('nav.searchEverything')}
                className="h-9 w-full rounded-lg border border-border-soft bg-card/70 pl-9 pr-16 text-sm outline-none transition-colors placeholder:text-faint focus:border-ring/60 focus:ring-2 focus:ring-ring/20"
              />
              <button onClick={() => openSearch(globalSearch)} className="absolute right-2 top-1/2 -translate-y-1/2"><Kbd>⌘K</Kbd></button>
            </div>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <OfflineStatus />
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Search" onClick={() => openSearch()}><Search className="size-4" /></Button>
            <LanguageToggle />
            <ThemeToggle />
            {isLoggedIn && (
              <Button asChild className={cn('ml-1 hidden gap-1.5 font-semibold shadow-elevated sm:inline-flex', conv ? 'grad-conv' : 'grad-primary')}>
                <Link href="/events/create"><Plus className="size-4" />{t('nav.newEvent')}</Link>
              </Button>
            )}
          </div>
        </header>

        <main className="flex-1 pb-24 lg:pb-10">{children}</main>
      </div>

      {/* ── Mobile bottom tab bar ── */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border-soft bg-sidebar/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="grid h-16 grid-cols-5 items-center">
          <MobileTab href="/" icon={LayoutGrid} label={t('nav.allTrips')} active={active === 'all' || active === 'travel' || active === 'convention'} />
          <MobileTab href="/admin/groups" icon={Users} label={t('nav.groups')} active={active === 'groups'} />
          <div className="flex justify-center">
            <button
              aria-label={fab?.label ?? t('nav.newEvent')}
              onClick={() => (fab ? fab.run() : router.push('/events/create'))}
              className={cn('-mt-6 flex size-14 items-center justify-center rounded-2xl shadow-pop ring-4 ring-background transition-transform active:scale-95', conv ? 'grad-conv' : 'grad-primary')}
            >
              <Plus className="size-6" />
            </button>
          </div>
          <MobileTab href="/account" icon={Settings} label={t('nav.settings')} active={active === 'settings'} />
          <div className="flex justify-center"><UserMenu compact /></div>
        </div>
      </nav>

      <SearchPalette />
    </div>
  )
}

function MobileTab({ href, icon: Icon, label, active }: { href: string; icon: React.ElementType; label: string; active: boolean }) {
  return (
    <Link href={href} className={cn('flex flex-col items-center gap-1 text-[10px] font-semibold', active ? 'text-sky' : 'text-muted-foreground')}>
      <Icon className="size-5" />
      <span className="max-w-[4.5rem] truncate">{label}</span>
    </Link>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  // useSearchParams needs a Suspense boundary under the App Router.
  return (
    <Suspense>
      <ShellInner>{children}</ShellInner>
    </Suspense>
  )
}
