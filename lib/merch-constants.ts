// Shared merch vocab — sizes, categories, currencies. Used by the booth page
// (product dialog, discounts) and the catalog viewer (quick-add pickers).
// Union of the legacy lists scattered across AddProductModal, the booth page
// discount form and CatalogImageViewer.

export const DEFAULT_SIZES = [
  'A6', 'A5', 'A4', 'A3', 'A2', 'B2', 'B3', '90×50cm', '40×23.5cm', '25cm', '20cm', '15cm', '10cm',
] as const

export const DEFAULT_CATEGORIES = [
  'Print', 'Keychain', 'Sticker', 'Acrylic Figure', 'Figure', 'Mousepad', 'Shirt', 'Pin', 'Plush', 'Bag', 'Other',
] as const

export interface CurrencyOption { code: string; symbol: string }

export const CURRENCIES: CurrencyOption[] = [
  { code: 'EUR', symbol: '€' },
  { code: 'USD', symbol: '$' },
  { code: 'JPY', symbol: '¥' },
  { code: 'GBP', symbol: '£' },
  { code: 'CHF', symbol: 'CHF' },
  { code: 'CAD', symbol: 'C$' },
  { code: 'AUD', symbol: 'A$' },
  { code: 'CNY', symbol: 'CN¥' },
  { code: 'KRW', symbol: '₩' },
]

export function currencySymbol(code: string | null | undefined): string {
  return CURRENCIES.find((c) => c.code === code)?.symbol ?? code ?? ''
}

/** Distinct non-empty values of `size` / `category` across products, in first-seen order. */
export function usedValues(
  products: ReadonlyArray<{ size?: string | null; category?: string | null }> | null | undefined,
  field: 'size' | 'category',
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of products ?? []) {
    const v = p[field]?.trim()
    if (v && !seen.has(v)) { seen.add(v); out.push(v) }
  }
  return out
}

/** Order-preserving union of several string lists (empty values dropped). */
export function uniqueOrdered(...lists: ReadonlyArray<string>[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of lists) for (const v of list) {
    if (v && !seen.has(v)) { seen.add(v); out.push(v) }
  }
  return out
}
