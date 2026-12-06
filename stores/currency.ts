'use client'

import { create } from 'zustand'
import { api, errorMessage } from '@/lib/api'

export type Provider = 'visa' | 'frankfurter'

interface RateEntry { rate: number; fetchedAt: number; provider: Provider; fellBack: boolean }
interface RateState { status: 'loading' | 'ready' | 'error'; entry?: RateEntry; error?: string }

export interface Converted {
  value: number
  rate: number
  target: string
  provider: Provider
  fellBack: boolean
  fetchedAt: number
  date: string
}

export interface ConvertedTotal { value: number; target: string; partial: boolean; missing: string[] }

const CLIENT_TTL_MS = 6 * 60 * 60 * 1000 // 6h — only for 'latest' entries

/** 'latest' or 'YYYY-MM-DD'. Future dates collapse to 'latest'. */
function normalizeDate(date: string | null | undefined): string {
  if (!date) return 'latest'
  const iso = date.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'latest'
  const today = new Date().toISOString().slice(0, 10)
  return iso >= today ? 'latest' : iso
}

const key = (from: string, to: string, date: string) => `${from.toUpperCase()}->${to.toUpperCase()}@${date}`

interface CurrencyState {
  displayCurrency: string
  provider: Provider
  loaded: boolean
  /** Keyed `${from}->${to}@${date|'latest'}`. Subscribing to this re-renders on new rates. */
  rates: Record<string, RateState>
  fetchSettings: (force?: boolean) => Promise<void>
  ensureRate: (from: string, to: string, date?: string | null) => Promise<void>
  /**
   * Synchronous: returns null and schedules a fetch the first time a pair/date
   * is requested; components subscribed to `rates` re-render when it lands.
   */
  convert: (amount: number | null | undefined, from: string, date?: string | null) => Converted | null
  convertTotals: (by: Record<string, number>, date?: string | null) => ConvertedTotal | null
}

export const useCurrencyStore = create<CurrencyState>((set, get) => ({
  displayCurrency: 'EUR',
  provider: 'visa',
  loaded: false,
  rates: {},

  fetchSettings: async (force = false) => {
    if (get().loaded && !force) return
    try {
      const res = await api<{ displayCurrency: string; currencyProvider: Provider }>('/api/settings/public')
      set({
        displayCurrency: (res.displayCurrency || 'EUR').toUpperCase(),
        provider: res.currencyProvider === 'frankfurter' ? 'frankfurter' : 'visa',
        loaded: true,
      })
    } catch {
      set({ loaded: true })
    }
  },

  ensureRate: async (from, to, date) => {
    const fromU = from.toUpperCase(), toU = to.toUpperCase()
    if (fromU === toU) return
    const dateKey = normalizeDate(date)
    const k = key(fromU, toU, dateKey)
    const current = get().rates[k]
    if (current?.status === 'loading') return
    if (current?.status === 'ready' && current.entry) {
      if (dateKey !== 'latest') return // historical rates never change
      if (Date.now() - current.entry.fetchedAt < CLIENT_TTL_MS) return
    }
    set((s) => ({ rates: { ...s.rates, [k]: { status: 'loading' } } }))
    try {
      const query: Record<string, string> = { from: fromU, to: toU }
      if (dateKey !== 'latest') query.date = dateKey
      const res = await api<RateEntry>('/api/currency/rate', { query })
      set((s) => ({ rates: { ...s.rates, [k]: { status: 'ready', entry: { rate: res.rate, fetchedAt: res.fetchedAt, provider: res.provider, fellBack: res.fellBack } } } }))
    } catch (e) {
      set((s) => ({ rates: { ...s.rates, [k]: { status: 'error', error: errorMessage(e, 'fetch failed') } } }))
    }
  },

  convert: (amount, from, date) => {
    if (amount == null || !Number.isFinite(amount)) return null
    const fromU = from.toUpperCase()
    const toU = get().displayCurrency.toUpperCase()
    if (fromU === toU) return null
    const dateKey = normalizeDate(date)
    const entry = get().rates[key(fromU, toU, dateKey)]
    if (!entry || entry.status !== 'ready' || !entry.entry) {
      // Defer so we never set state during a render.
      if (!entry) queueMicrotask(() => void get().ensureRate(fromU, toU, dateKey === 'latest' ? null : dateKey))
      return null
    }
    return {
      value: amount * entry.entry.rate,
      rate: entry.entry.rate,
      target: toU,
      provider: entry.entry.provider,
      fellBack: entry.entry.fellBack,
      fetchedAt: entry.entry.fetchedAt,
      date: dateKey,
    }
  },

  convertTotals: (by, date) => {
    const target = get().displayCurrency.toUpperCase()
    let total = 0
    const missing: string[] = []
    for (const [cur, amount] of Object.entries(by)) {
      if (!amount) continue
      if (cur.toUpperCase() === target) { total += amount; continue }
      const conv = get().convert(amount, cur, date)
      if (!conv) { missing.push(cur); continue }
      total += conv.value
    }
    if (!Object.keys(by).length) return null
    return { value: total, target, partial: missing.length > 0, missing }
  },
}))

/** Hook form: re-renders when rates/settings change. */
export function useCurrency() {
  useCurrencyStore((s) => s.rates)
  useCurrencyStore((s) => s.displayCurrency)
  return useCurrencyStore.getState()
}
