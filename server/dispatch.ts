import { Readable } from 'node:stream'
import { H3Error, isDev, type EventHandler, type H3Event } from './h3'
import { routes } from './api-manifest'

function match(pattern: string[], segs: string[]): Record<string, string> | null {
  if (pattern.length !== segs.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i]!
    if (p.startsWith(':')) params[p.slice(1)] = segs[i]!
    else if (p !== segs[i]) return null
  }
  return params
}

export function findRoute(method: string, segs: string[]) {
  let pathMatched = false
  for (const r of routes) {
    const params = match(r.pattern, segs)
    if (!params) continue
    pathMatched = true
    if (r.method === method || r.method === 'ALL') return { route: r, params }
  }
  return pathMatched ? 'method-not-allowed' as const : null
}

/** Run an h3-style handler against a Web Request and build the Response. */
export async function runHandler(handler: EventHandler, request: Request, params: Record<string, string>): Promise<Response> {
  const url = new URL(request.url)
  const event: H3Event = {
    request,
    method: request.method,
    path: url.pathname + url.search,
    params,
    res: { status: 200, headers: new Headers(), cookies: [] },
  }
  try {
    const result = await handler(event)
    const headers = event.res.headers
    for (const c of event.res.cookies) headers.append('set-cookie', c)
    if (event.res.stream) {
      return new Response(Readable.toWeb(event.res.stream) as ReadableStream, { status: event.res.status, headers })
    }
    if (result === undefined || result === null) {
      // h3 serialises null to "null" JSON with 200; undefined → 204. Keep that.
      if (result === null) {
        headers.set('content-type', 'application/json')
        return new Response('null', { status: event.res.status, headers })
      }
      return new Response(null, { status: 204, headers })
    }
    if (typeof result === 'string') {
      if (!headers.has('content-type')) headers.set('content-type', 'text/html; charset=utf-8')
      return new Response(result, { status: event.res.status, headers })
    }
    if (result instanceof Response) return result
    headers.set('content-type', 'application/json')
    return new Response(JSON.stringify(result), { status: event.res.status, headers })
  } catch (err) {
    const e = err as Partial<H3Error> & Error
    const status = typeof e?.statusCode === 'number' ? e.statusCode : 500
    if (status >= 500) {
      console.error(`\n[ERROR ${status}] ${request.method} ${url.pathname}`)
      console.error(e?.stack ?? e)
    } else if (status !== 401 || !url.pathname.endsWith('/auth/me')) {
      console.warn(`[${status}] ${request.method} ${url.pathname} — ${e?.message}`)
    }
    const body: Record<string, unknown> = {
      statusCode: status,
      statusMessage: e?.statusMessage ?? (status >= 500 ? 'Server Error' : ''),
      message: e?.message ?? 'Error',
    }
    if (e instanceof H3Error && e.data !== undefined) body.data = e.data
    if (isDev && status >= 500) body.stack = e?.stack?.split('\n')
    const headers = new Headers({ 'content-type': 'application/json' })
    return new Response(JSON.stringify(body), { status, headers })
  }
}
