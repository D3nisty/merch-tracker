/**
 * Thin fetch wrapper replacing Nuxt's $fetch.
 * - JSON in/out, FormData passed through untouched
 * - Throws ApiError with the server's `message` (h3 error shape)
 * - On 401 (except /api/auth/*), bounces to /login?redirect=… like the
 *   old auth-redirect plugin did.
 */
export class ApiError extends Error {
  status: number
  data: unknown
  constructor(status: number, message: string, data: unknown) {
    super(message)
    this.status = status
    this.data = data
  }
}

type Query = Record<string, string | number | boolean | null | undefined>

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  body?: unknown
  query?: Query
  headers?: Record<string, string>
  signal?: AbortSignal
  /** Skip the global 401 → /login redirect. */
  noAuthRedirect?: boolean
}

function buildUrl(path: string, query?: Query) {
  if (!query) return path
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) qs.set(k, String(v))
  const s = qs.toString()
  return s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...opts.headers }
  let body: BodyInit | undefined
  if (opts.body instanceof FormData) body = opts.body
  else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body)
    headers['content-type'] = 'application/json'
  }
  let res: Response
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body,
      signal: opts.signal,
      credentials: 'same-origin',
    })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    // No connection: a readable message instead of "Failed to fetch". status 0 = offline.
    const { translate, useLocaleStore } = await import('@/lib/i18n')
    throw new ApiError(0, translate(useLocaleStore.getState().locale, 'offline.requestFailed'), null)
  }
  const text = await res.text()
  let data: unknown = null
  if (text) { try { data = JSON.parse(text) } catch { data = text } }
  if (!res.ok && res.headers.get('x-kaimono-offline')) {
    // Answered by the service worker: offline and nothing cached for this request.
    const { translate, useLocaleStore } = await import('@/lib/i18n')
    throw new ApiError(0, translate(useLocaleStore.getState().locale, 'offline.requestFailed'), data)
  }
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message || res.statusText || 'Request failed'
    if (res.status === 401 && !opts.noAuthRedirect && !path.startsWith('/api/auth/') && typeof window !== 'undefined') {
      const { useAuthStore } = await import('@/stores/auth')
      useAuthStore.getState().setUser(null)
      const here = window.location.pathname + window.location.search
      if (!window.location.pathname.startsWith('/login')) window.location.href = `/login?redirect=${encodeURIComponent(here)}`
    }
    throw new ApiError(res.status, msg, data)
  }
  return data as T
}

export function errorMessage(e: unknown, fallback = 'Something went wrong'): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error) return e.message
  return fallback
}
