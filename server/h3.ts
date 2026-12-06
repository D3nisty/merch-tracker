/**
 * Minimal h3-compatible surface so the original Nitro event handlers run
 * unchanged inside Next.js Route Handlers.
 *
 * Only the helpers the codebase actually uses are implemented:
 * defineEventHandler, createError, getRouterParam, readBody, getQuery,
 * readMultipartFormData, getCookie, setCookie, setHeader, sendStream,
 * useRuntimeConfig. The catch-all route (app/api/[...path]/route.ts and
 * app/uploads/[filename]/route.ts) builds an H3Event from the incoming
 * Request, runs the handler, and turns the result into a Response.
 */
import type { Readable } from 'node:stream'

export interface CookieOptions {
  httpOnly?: boolean
  sameSite?: 'lax' | 'strict' | 'none'
  secure?: boolean
  path?: string
  expires?: Date
  maxAge?: number
}

export interface H3Event {
  request: Request
  method: string
  path: string
  params: Record<string, string>
  /** Response state the handler can mutate. */
  res: {
    status: number
    headers: Headers
    cookies: string[]
    stream?: Readable
  }
  _body?: unknown
  _bodyRead?: boolean
}

export type EventHandler<T = unknown> = (event: H3Event) => T | Promise<T>

export function defineEventHandler<T>(handler: EventHandler<T>): EventHandler<T> {
  return handler
}

export class H3Error extends Error {
  statusCode: number
  statusMessage?: string
  data?: unknown
  constructor(opts: { statusCode?: number; message?: string; statusMessage?: string; data?: unknown }) {
    super(opts.message ?? opts.statusMessage ?? 'Error')
    this.statusCode = opts.statusCode ?? 500
    this.statusMessage = opts.statusMessage
    this.data = opts.data
  }
}

export function createError(opts: { statusCode?: number; message?: string; statusMessage?: string; data?: unknown } | string): H3Error {
  if (typeof opts === 'string') return new H3Error({ statusCode: 500, message: opts })
  return new H3Error(opts)
}

export function getRouterParam(event: H3Event, name: string): string | undefined {
  const v = event.params[name]
  return v === undefined ? undefined : decodeURIComponent(v)
}

export function getQuery(event: H3Event): Record<string, string> {
  const url = new URL(event.request.url)
  const out: Record<string, string> = {}
  url.searchParams.forEach((v, k) => { out[k] = v })
  return out
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readBody<T = any>(event: H3Event): Promise<T> {
  if (event._bodyRead) return event._body as T
  event._bodyRead = true
  const text = await event.request.text()
  if (!text) { event._body = {}; return {} as T }
  try {
    event._body = JSON.parse(text)
  } catch {
    // h3 returns form-encoded bodies as objects; JSON is all this app sends.
    event._body = Object.fromEntries(new URLSearchParams(text))
  }
  return event._body as T
}

export interface MultiPartData {
  name?: string
  filename?: string
  type?: string
  data: Buffer
}

export async function readMultipartFormData(event: H3Event): Promise<MultiPartData[] | undefined> {
  const ct = event.request.headers.get('content-type') ?? ''
  if (!ct.includes('multipart/form-data')) return undefined
  const form = await event.request.formData()
  const parts: MultiPartData[] = []
  for (const [name, value] of form.entries()) {
    if (typeof value === 'string') {
      parts.push({ name, data: Buffer.from(value, 'utf8') })
    } else {
      parts.push({
        name,
        filename: value.name,
        type: value.type,
        data: Buffer.from(await value.arrayBuffer()),
      })
    }
  }
  return parts
}

export function getCookie(event: H3Event, name: string): string | undefined {
  const header = event.request.headers.get('cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return undefined
}

export function setCookie(event: H3Event, name: string, value: string, opts: CookieOptions = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`]
  if (opts.path) bits.push(`Path=${opts.path}`)
  if (opts.expires) bits.push(`Expires=${opts.expires.toUTCString()}`)
  if (opts.maxAge !== undefined) bits.push(`Max-Age=${opts.maxAge}`)
  if (opts.httpOnly) bits.push('HttpOnly')
  if (opts.secure) bits.push('Secure')
  if (opts.sameSite) bits.push(`SameSite=${opts.sameSite[0]!.toUpperCase()}${opts.sameSite.slice(1)}`)
  event.res.cookies.push(bits.join('; '))
}

export function setHeader(event: H3Event, name: string, value: string | number) {
  event.res.headers.set(name, String(value))
}

export function sendStream(event: H3Event, stream: Readable) {
  event.res.stream = stream
  return stream
}

export function useRuntimeConfig() {
  return {
    dbPath: process.env.DB_PATH || './data/merch-tracker.db',
  }
}

export const isDev = process.env.NODE_ENV !== 'production'
