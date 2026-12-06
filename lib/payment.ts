// Payment methods for a purchase mark + the per-device "last used" default.

export const PAYMENT_METHODS = ['cash', 'card', 'paypal', 'other'] as const
export type PaymentMethod = typeof PAYMENT_METHODS[number]

const LS_KEY = 'kaimono:last-payment-method'

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return typeof v === 'string' && (PAYMENT_METHODS as readonly string[]).includes(v)
}

/** Last method this device used (defaults to card — the safe guess for "cash left"). */
export function lastPaymentMethod(): PaymentMethod {
  try {
    const v = localStorage.getItem(LS_KEY)
    if (isPaymentMethod(v)) return v
  } catch { /* storage blocked */ }
  return 'card'
}

export function rememberPaymentMethod(m: PaymentMethod) {
  try { localStorage.setItem(LS_KEY, m) } catch { /* storage blocked */ }
}
