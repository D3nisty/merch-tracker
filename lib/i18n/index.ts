'use client'

import { create } from 'zustand'
import { useCallback } from 'react'
import { translations, type Locale } from './messages'

export type { Locale } from './messages'

interface LocaleState {
  locale: Locale
  setLocale: (l: Locale) => void
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: 'en',
  setLocale: (locale) => {
    set({ locale })
    try { localStorage.setItem('locale', locale) } catch {}
    document.documentElement.lang = locale
  },
}))

/** Call once on the client after hydration (see Providers). */
export function restoreLocale() {
  try {
    const stored = localStorage.getItem('locale')
    if (stored === 'en' || stored === 'de') useLocaleStore.getState().setLocale(stored)
  } catch {}
}

export function translate(locale: Locale, path: string, vars?: Record<string, string | number>): string {
  let val: unknown = translations[locale]
  for (const k of path.split('.')) {
    if (val && typeof val === 'object') val = (val as Record<string, unknown>)[k]
    else return path
  }
  if (typeof val !== 'string') return path
  if (!vars) return val
  return val.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`))
}

/** React equivalent of the old useLocale(): `const { t, locale, setLocale } = useT()` */
export function useT() {
  const locale = useLocaleStore((s) => s.locale)
  const setLocale = useLocaleStore((s) => s.setLocale)
  const t = useCallback((path: string, vars?: Record<string, string | number>) => translate(locale, path, vars), [locale])
  return { t, locale, setLocale }
}
