import { csvToGrid, xlsxToGrid } from './itinerary-import'

/**
 * Artist-alley / exhibitor list import (.xlsx / .csv, fully client-side).
 *
 * 1. `readArtistFile(file)` → grid with a detected header row.
 * 2. `detectFields(headers)` → one field per column (name / booth / hall / link / tags / ignore),
 *    by header text, English + German, case-insensitive. The user can correct it.
 * 3. `extractRows(sheet, fields)` → clean rows (URL-ified links, split tags).
 * 4. `planImport(rows, existing)` → ADD / SKIP per row: de-duped against existing booths by
 *    normalized booth number, else by normalized name, and against earlier rows of the same file.
 */
export type ArtistField = 'name' | 'boothNr' | 'hall' | 'link' | 'tags' | 'ignore'
export const ARTIST_FIELDS: ArtistField[] = ['name', 'boothNr', 'hall', 'link', 'tags', 'ignore']
/** Fields only one column can have. */
const SINGLE: ArtistField[] = ['name', 'boothNr', 'hall']

export interface ArtistSheet {
  headers: string[]
  rows: string[][]
  /** -1 when the file has no recognisable header row. */
  headerRow: number
  sheetName?: string
}

export interface ArtistRow { line: number; name: string; boothNr: string; hall: string; website: string; tags: string[] }

export class ArtistParseError extends Error {}

// ── header detection ───────────────────────────────────────────────────
const H = {
  linkStrong: /(online.?shop|shop.?(link|url)|link|url|web|homepage|site|twitter|^x$|x\.com|instagram|insta\b|^ig$|bluesky|bsky|social|tiktok|youtube|carrd|linktree|portfolio|mastodon|tumblr|kofi|ko-fi|etsy)/i,
  nameWithName: /name/i,
  booth: /(booth|table|tisch|stand|platz|spot|^nr\.?$|^no\.?$|^#$|number|nummer|^pos(ition)?$|^loc(ation)?\s*(code|nr|no)?$)/i,
  hall: /(hall|halle|area|bereich|zone|section|sektion|room|raum|floor|etage|ebene)/i,
  tags: /(\btags?\b|schlagw|fandom|genre|categor|kategorie|thema|theme|series|serie|franchise|keyword|^ip$)/i,
  name: /(artist|künstler|kuenstler|circle|zirkel|shop|aussteller|exhibitor|vendor|händler|haendler|creator|maker|label|brand|marke|studio|group|gruppe)/i,
}

/** Field for one header cell, or null when it says nothing. Order matters ("Booth name" is a name, "Online shop" a link). */
export function fieldForHeader(raw: string): ArtistField | null {
  const h = (raw ?? '').trim()
  if (!h) return null
  if (/(online.?shop|shop.?(link|url))/i.test(h)) return 'link'
  if (H.nameWithName.test(h) && !/(user|handle|account)/i.test(h)) return 'name'
  if (H.booth.test(h)) return 'boothNr'
  if (H.hall.test(h)) return 'hall'
  if (H.linkStrong.test(h)) return 'link'
  if (H.tags.test(h)) return 'tags'
  if (H.name.test(h)) return 'name'
  return null
}

/** One field per column; single-use fields go to the first matching column. */
export function detectFields(headers: string[]): ArtistField[] {
  const used = new Set<ArtistField>()
  return headers.map(h => {
    const f = fieldForHeader(h)
    if (!f) return 'ignore'
    if (SINGLE.includes(f)) {
      if (used.has(f)) return 'ignore'
      used.add(f)
    }
    return f
  })
}

/** Set column `idx` to `field`; a single-use field moves away from any other column. */
export function setField(fields: ArtistField[], idx: number, field: ArtistField): ArtistField[] {
  return fields.map((f, i) => (i === idx ? field : SINGLE.includes(field) && f === field ? 'ignore' : f))
}

function findHeaderRow(grid: string[][]): number {
  let best = -1, bestScore = 0
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const cells = (grid[i] ?? []).map(c => (c ?? '').trim())
    const fields = cells.map(fieldForHeader)
    // A header names its columns: short cells, no URLs.
    if (cells.some(c => /https?:\/\//i.test(c))) continue
    const score = fields.filter(Boolean).length + (fields.includes('name') ? 1 : 0) + (fields.includes('boothNr') ? 1 : 0)
    if (score > bestScore && (fields.includes('name') || fields.includes('boothNr'))) { best = i; bestScore = score }
  }
  return best
}

const colLetter = (n: number) => {
  let s = '', x = n + 1
  while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26) }
  return s
}

export function gridToSheet(grid: string[][], sheetName?: string): ArtistSheet {
  const dense = grid.map(r => Array.from({ length: r?.length ?? 0 }, (_, i) => (r?.[i] ?? '').toString().trim()))
  const headerRow = findHeaderRow(dense)
  const body = dense.slice(headerRow + 1).filter(r => r.some(Boolean))
  const width = Math.max(0, ...dense.slice(Math.max(0, headerRow)).map(r => r.length))
  // Drop columns that are empty everywhere (stray formatting in xlsx).
  const keep = Array.from({ length: width }, (_, i) => i).filter(i => (headerRow >= 0 && dense[headerRow]?.[i]) || body.some(r => r[i]))
  const headers = keep.map(i => (headerRow >= 0 ? dense[headerRow]?.[i] : '') || `${colLetter(i)}`)
  return { headers, rows: body.map(r => keep.map(i => r[i] ?? '')), headerRow, sheetName }
}

/** Without a header: first column = name, second = booth, URL-looking columns = links. */
export function guessFields(sheet: ArtistSheet): ArtistField[] {
  if (sheet.headerRow >= 0) return detectFields(sheet.headers)
  return sheet.headers.map((_, i) => {
    const sample = sheet.rows.slice(0, 20).map(r => r[i] ?? '').filter(Boolean)
    if (sample.length && sample.filter(v => /^(https?:\/\/|www\.|@)/i.test(v)).length >= sample.length / 2) return 'link'
    if (i === 0) return 'name'
    if (i === 1) return 'boothNr'
    return 'ignore'
  })
}

export async function readArtistFile(file: File): Promise<ArtistSheet> {
  if (/\.(csv|tsv|txt)$/i.test(file.name) || file.type === 'text/csv') return gridToSheet(csvToGrid(await file.text()))
  try {
    const { grid, sheetName } = xlsxToGrid(new Uint8Array(await file.arrayBuffer()), /artist|aussteller|exhib|vendor|k[uü]nstler|alley|list|liste|booth|stand/i)
    return gridToSheet(grid, sheetName)
  } catch {
    throw new ArtistParseError('unreadable')
  }
}

// ── values ─────────────────────────────────────────────────────────────
/** Turn a link cell into a URL; "@handle" uses the column's network (twitter/x, instagram, bluesky). */
export function toUrl(value: string, header = ''): string {
  let v = (value ?? '').trim().split(/\s+/)[0] ?? ''
  if (!v) return ''
  if (/^https?:\/\//i.test(v)) return v
  if (/^www\./i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) {
    // A bare "name.bsky.social" in a Bluesky column is a handle, not a site.
    if (/bluesky|bsky/i.test(header) && !v.includes('/')) return `https://bsky.app/profile/${v.replace(/^@/, '')}`
    return `https://${v}`
  }
  const handle = v.replace(/^@/, '')
  if (!/^[\w.-]{1,60}$/.test(handle)) return ''
  if (/instagram|insta|^ig$/i.test(header)) return `https://instagram.com/${handle}`
  if (/bluesky|bsky/i.test(header)) return `https://bsky.app/profile/${handle.includes('.') ? handle : `${handle}.bsky.social`}`
  if (/tiktok/i.test(header)) return `https://tiktok.com/@${handle}`
  if (/twitter|^x$|x\.com/i.test(header) || v.startsWith('@')) return `https://x.com/${handle}`
  return ''
}

const LINK_RANK = (h: string) => (/(web|site|homepage|url|link|shop|carrd|linktree|portfolio)/i.test(h) ? 0 : 1)

export function splitTags(v: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of (v ?? '').split(/[,;|/•\n]+/)) {
    const tag = raw.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!tag || seen.has(tag.toLowerCase())) continue
    seen.add(tag.toLowerCase())
    out.push(tag)
  }
  return out.slice(0, 12)
}

export function extractRows(sheet: ArtistSheet, fields: ArtistField[]): ArtistRow[] {
  const col = (f: ArtistField) => fields.indexOf(f)
  const linkCols = fields.map((f, i) => (f === 'link' ? i : -1)).filter(i => i >= 0)
    .sort((a, b) => LINK_RANK(sheet.headers[a] ?? '') - LINK_RANK(sheet.headers[b] ?? ''))
  const tagCols = fields.map((f, i) => (f === 'tags' ? i : -1)).filter(i => i >= 0)
  const [ni, bi, hi] = [col('name'), col('boothNr'), col('hall')]
  const out: ArtistRow[] = []
  sheet.rows.forEach((r, idx) => {
    const name = (ni >= 0 ? r[ni] ?? '' : '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const boothNr = (bi >= 0 ? r[bi] ?? '' : '').replace(/\s+/g, ' ').trim().slice(0, 40)
    if (!name && !boothNr) return
    let website = ''
    for (const c of linkCols) { website = toUrl(r[c] ?? '', sheet.headers[c]); if (website) break }
    out.push({
      line: sheet.headerRow + 2 + idx,
      name: name || boothNr,
      boothNr,
      hall: (hi >= 0 ? r[hi] ?? '' : '').trim().slice(0, 100),
      website,
      tags: splitTags(tagCols.map(c => r[c] ?? '').join(',')),
    })
  })
  return out
}

// ── de-dupe / plan ─────────────────────────────────────────────────────
/** "A-01" ≡ "a1" ≡ "A 1": letter and number runs, numbers without leading zeros ("H2-015" → "H.2.15"). */
export const normBooth = (s: string | null | undefined) =>
  ((s ?? '').toUpperCase().match(/[A-Z]+|\d+/g) ?? []).map(t => (/^\d/.test(t) ? String(Number(t)) : t)).join('.')
export const normName = (s: string | null | undefined) =>
  (s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
/** "Halle 3" ≡ "Hall 3" ≡ "3". */
export const normHall = (s: string | null | undefined) => {
  const base = (s ?? '').toLowerCase().replace(/\b(halle|hall|h)\b\.?/g, '')
  const k = normName(base)
  return k || normName(s)
}

export interface ExistingBooth { id: string; name: string; boothNr: string | null; locationId: string }
export interface ExistingHall { id: string; name: string }
export type SkipReason = 'booth' | 'name' | 'file'
export interface PlannedRow extends ArtistRow {
  status: 'add' | 'skip'
  reason?: SkipReason
  /** Name of the existing booth it matched (SKIP rows). */
  match?: string
  /** Existing hall id, or null when the hall must be created (`hallName`), or undefined → default hall. */
  hallId?: string | null
  hallName?: string
}

export function planImport(rows: ArtistRow[], booths: ExistingBooth[], halls: ExistingHall[]): PlannedRow[] {
  const byNr = new Map<string, ExistingBooth>()
  const byName = new Map<string, ExistingBooth>()
  for (const b of booths) {
    const nr = normBooth(b.boothNr)
    if (nr && !byNr.has(nr)) byNr.set(nr, b)
    const nm = normName(b.name)
    if (nm && !byName.has(nm)) byName.set(nm, b)
  }
  const hallByKey = new Map(halls.map(h => [normHall(h.name), h]))
  const seenNr = new Set<string>(), seenName = new Set<string>()
  return rows.map(r => {
    const nr = normBooth(r.boothNr)
    const nm = normName(r.name)
    const hall = r.hall ? hallByKey.get(normHall(r.hall)) : undefined
    const hallPart = r.hall ? (hall ? { hallId: hall.id } : { hallId: null, hallName: r.hall }) : {}
    let res: PlannedRow
    if (nr && byNr.has(nr)) res = { ...r, status: 'skip', reason: 'booth', match: byNr.get(nr)!.name }
    // No booth-number hit: the name is the fallback key (e.g. a booth added by hand without a number).
    else if (nm && byName.has(nm)) res = { ...r, status: 'skip', reason: 'name', match: byName.get(nm)!.name }
    else if ((nr && seenNr.has(nr)) || (nm && seenName.has(nm))) res = { ...r, status: 'skip', reason: 'file' }
    else res = { ...r, status: 'add' }
    if (nr) seenNr.add(nr)
    if (nm) seenName.add(nm)
    return { ...res, ...hallPart }
  })
}
