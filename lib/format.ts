import type { Locale } from '@/lib/i18n'

const tag = (l: Locale) => (l === 'de' ? 'de-DE' : 'en-GB')

function parse(iso: string) {
  // Date-only strings must be read as local dates, not UTC midnight.
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
}

/** "20 Dec 2026" · "20–22 Dec 2026" · "30 Dec 2026 – 2 Jan 2027" */
export function formatDateRange(date: string | null | undefined, dateTo: string | null | undefined, locale: Locale): string {
  if (!date) return ''
  const a = parse(date)
  const full: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
  if (!dateTo || dateTo <= date) return a.toLocaleDateString(tag(locale), full)
  const b = parse(dateTo)
  const fmt = new Intl.DateTimeFormat(tag(locale), full)
  return fmt.formatRange(a, b)
}

/** Days from today to an ISO date (negative = past). */
export function daysUntil(iso: string): number {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((parse(iso).getTime() - today.getTime()) / 86_400_000)
}

/** Countdown label: "in 14 days", "tomorrow", "now", or null when it's over. */
export function countdown(date: string | null | undefined, dateTo: string | null | undefined, locale: Locale): { label: string; tone: 'soon' | 'live' | 'later' } | null {
  if (!date) return null
  const start = daysUntil(date)
  const end = dateTo && dateTo > date ? daysUntil(dateTo) : start
  if (end < 0) return null
  if (start <= 0) return { label: locale === 'de' ? 'Jetzt' : 'Now', tone: 'live' }
  const rtf = new Intl.RelativeTimeFormat(tag(locale), { numeric: 'auto' })
  return { label: rtf.format(start, 'day'), tone: start <= 14 ? 'soon' : 'later' }
}

export function formatMoney(amount: number, currency: string, locale: Locale, digits?: number): string {
  try {
    return new Intl.NumberFormat(tag(locale), {
      style: 'currency', currency,
      maximumFractionDigits: digits ?? (['JPY', 'KRW', 'TWD'].includes(currency) ? 0 : 2),
    }).format(amount)
  } catch {
    return `${amount.toFixed(digits ?? 2)} ${currency}`
  }
}
