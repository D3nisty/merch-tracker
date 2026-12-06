'use client'

import { useEffect, useRef } from 'react'
import { ThemeProvider, useTheme } from 'next-themes'
import { Toaster } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAuthStore, type AuthUser } from '@/stores/auth'
import { usePersonsStore } from '@/stores/persons'
import { useCurrencyStore } from '@/stores/currency'
import { restoreLocale } from '@/lib/i18n'
import { registerServiceWorker } from '@/lib/offline'

function Boot({ initialUser }: { initialUser: AuthUser | null }) {
  // Seed the auth store synchronously on first render so the shell never
  // flashes a logged-out state (the server already resolved the session).
  const seeded = useRef(false)
  if (!seeded.current) {
    seeded.current = true
    useAuthStore.setState({ user: initialUser, loading: false })
  }

  useEffect(() => {
    restoreLocale()
    registerServiceWorker()
    usePersonsStore.getState().init()
    void useCurrencyStore.getState().fetchSettings()
  }, [])

  // "Viewing as" defaults to the logged-in user's own person.
  const user = useAuthStore((s) => s.user)
  useEffect(() => {
    const persons = usePersonsStore.getState()
    if (!user) persons.selectPerson(null)
    else {
      if (!persons.currentPersonId && user.personId) persons.selectPerson(user.personId)
      void persons.fetchPersons().catch(() => {})
    }
  }, [user])

  return null
}

function ThemedToaster() {
  const { resolvedTheme } = useTheme()
  return <Toaster theme={resolvedTheme === 'light' ? 'light' : 'dark'} position="bottom-right" richColors closeButton />
}

export function Providers({ children, initialUser }: { children: React.ReactNode; initialUser: AuthUser | null }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        <Boot initialUser={initialUser} />
        {children}
        <ThemedToaster />
      </TooltipProvider>
    </ThemeProvider>
  )
}
