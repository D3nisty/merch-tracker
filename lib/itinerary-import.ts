import { unzipSync, strFromU8 } from 'fflate'

/**
 * Parse a travel itinerary from an .xlsx or .csv file into day rows and
 * grouped city blocks the app can turn into an event + locations.
 *
 * Expected shape (flexible): a header row with a "day/date" column and a
 * "place/city" column (German aliases Tag / Ort / Stadt understood); every
 * following row is one day. Consecutive rows in the same place merge into one
 * block with a date range — that becomes a `city` location. Remaining columns
 * (transport, accommodation, notes…) fold into the block.
 * Fully client-side; xlsx is unzipped with fflate.
 */
export interface ItineraryRow { date: string | null; place: string; notes: string; transport: string; accommodation: string }
export interface ItineraryDay { date: string | null; note: string }
export interface ItineraryBlock {
  name: string
  dateFrom: string | null
  dateTo: string | null
  notes: string
  transport: string
  accommodation: string
  dayCount: number
  days: ItineraryDay[]
}
export interface ParsedItinerary { rows: ItineraryRow[]; blocks: ItineraryBlock[]; suggestedName: string; sheetName?: string }

/** Whitespace/case-insensitive key used for matching names and titles. */
export const normKey = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

function unescapeXml(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[\r\n]+/g, ' ')
}

function colNum(letters: string): number {
  let n = 0
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64)
  return n - 1
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoFromParts = (y: number, m: number, d: number): string | null => {
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

// Excel (1900 system) serial → ISO. 25569 = days between 1899-12-30 and 1970-01-01.
function excelSerialToISO(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 10000 || serial > 90000) return null
  const d = new Date(Math.round((serial - 25569) * 86400 * 1000))
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}

export function parseAnyDate(raw: string): string | null {
  const s = (raw ?? '').trim()
  if (!s) return null
  if (/^\d{4,6}(\.\d+)?$/.test(s)) return excelSerialToISO(Math.floor(Number(s)))
  // yyyy-mm-dd (optionally with a time part)
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) return isoFromParts(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  // DD.MM.YYYY / DD/MM/YYYY (German / European), optional leading weekday ("Mo, 01.05.2026")
  const dm = s.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/)
  if (dm) {
    const y = dm[3]!.length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])
    return isoFromParts(y, Number(dm[2]), Number(dm[1]))
  }
  // Anything else Date understands ("May 1, 2026"); read local parts, never UTC.
  const t = Date.parse(s)
  if (Number.isNaN(t)) return null
  const d = new Date(t)
  return isoFromParts(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

// ── XLSX → 2D grid ─────────────────────────────────────────────────────
function attr(attrs: string, name: string): string | null {
  const m = attrs.match(new RegExp(`\\b${name}="([^"]*)"`))
  return m ? m[1]! : null
}

export function xlsxToGrid(buf: Uint8Array, prefer: RegExp = /tag|day|plan|itiner|reise|trip|route/i): { grid: string[][]; sheetName: string } {
  const zip = unzipSync(buf)
  const dec = (k: string) => (zip[k] ? strFromU8(zip[k]) : '')

  const ss: string[] = []
  for (const m of dec('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    // Drop phonetic runs (<rPh>) — their <t> nodes aren't part of the value.
    const body = m[1]!.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
    const texts = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1])
    ss.push(unescapeXml(texts.join('')))
  }

  const wb = dec('xl/workbook.xml')
  const sheets = [...wb.matchAll(/<sheet\b([^>]*)\/?>/g)]
    .map((m) => ({ name: unescapeXml(attr(m[1]!, 'name') ?? ''), rid: attr(m[1]!, 'r:id') ?? '' }))
    .filter((s) => s.rid)
  const relMap: Record<string, string> = {}
  for (const m of dec('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1]!, 'Id'), target = attr(m[1]!, 'Target')
    if (id && target) relMap[id] = target
  }
  // Prefer a sheet whose name hints at the day plan; else the first.
  const preferred = sheets.find((s) => prefer.test(s.name)) ?? sheets[0]
  if (!preferred || !relMap[preferred.rid]) return { grid: [], sheetName: '' }
  const target = ('xl/' + relMap[preferred.rid]!.replace(/^\//, '').replace(/^xl\//, '')).replace(/\/{2,}/g, '/')
  const sheetXml = dec(target)

  const grid: string[][] = []
  let nextRow = 0
  // Rows and cells may be self-closing (`<row r="5"/>`, `<c r="B2" s="1"/>`).
  for (const rowM of sheetXml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = attr(rowM[1]!, 'r')
    const rowIdx = r ? Number(r) - 1 : nextRow
    nextRow = rowIdx + 1
    const cells: string[] = []
    let nextCol = 0
    for (const cM of (rowM[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cM[1]!
      const inner = cM[2] ?? ''
      const ref = attr(attrs, 'r')
      const col = ref ? colNum(ref.replace(/\d+/g, '')) : nextCol
      nextCol = col + 1
      const type = attr(attrs, 't')
      const vm = inner.match(/<v>([\s\S]*?)<\/v>/)
      let val = vm ? unescapeXml(vm[1]!) : ''
      if (type === 's' && vm) val = ss[Number(vm[1])] ?? ''
      else if (type === 'inlineStr') {
        val = unescapeXml([...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''))
      }
      cells[col] = val
    }
    grid[rowIdx] = cells
  }
  return { grid, sheetName: preferred.name }
}

// ── CSV → 2D grid ──────────────────────────────────────────────────────
export function csvToGrid(input: string): string[][] {
  const text = input.replace(/^﻿/, '')
  // Prefer ; when it appears more than , (German Excel exports); tabs for TSV.
  const head = text.slice(0, 2000)
  const counts = { ';': head.split(';').length, ',': head.split(',').length, '\t': head.split('\t').length }
  const delim = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]![0])
  const rows: string[][] = []
  let row: string[] = [], cur = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false }
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === delim) { row.push(cur); cur = '' }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = '' }
    else if (ch !== '\r') cur += ch
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row) }
  return rows
}

// ── grid → rows + blocks ───────────────────────────────────────────────
const DATE_HEADER = /^(tag|date|day|datum)\b/i
const PLACE_HEADER = /(ort|place|stadt|city|location|ziel|destination)/i
const TRANSPORT_HEADER = /(transport|abfahrt|ankunft|travel|zug|flug|bahn)/i
const ACCOM_HEADER = /(unterkunft|accommod|hotel|stay|lodging|schlafen)/i
const NOTE_HEADER = /(besonder|note|notiz|activ|aktiv|special|plan|programm)/i

export function gridToItinerary(grid: string[][]): { rows: ItineraryRow[]; blocks: ItineraryBlock[] } {
  let headerIdx = -1, dateCol = 0, placeCol = 1
  let transportCols: number[] = [], accomCols: number[] = [], noteCols: number[] = []
  for (let i = 0; i < Math.min(grid.length, 12); i++) {
    const r = grid[i] ?? []
    const cell = (idx: number) => (r[idx] ?? '').trim()
    const dc = r.findIndex((c) => DATE_HEADER.test((c ?? '').trim()))
    const pc = r.findIndex((c, idx) => idx !== dc && PLACE_HEADER.test((c ?? '').trim()))
    if (dc !== -1 && pc !== -1) {
      headerIdx = i; dateCol = dc; placeCol = pc
      const idxs = Array.from({ length: r.length }, (_, idx) => idx).filter((idx) => idx !== dc && idx !== pc)
      transportCols = idxs.filter((idx) => TRANSPORT_HEADER.test(cell(idx)))
      accomCols = idxs.filter((idx) => ACCOM_HEADER.test(cell(idx)))
      const claimed = new Set([...transportCols, ...accomCols])
      noteCols = idxs.filter((idx) => !claimed.has(idx) && (cell(idx) || NOTE_HEADER.test(cell(idx))))
      break
    }
  }
  // Headerless sheet: column A = date, B = place, everything else = notes.
  if (headerIdx === -1) {
    const width = Math.max(0, ...grid.map((r) => r?.length ?? 0))
    noteCols = Array.from({ length: width }, (_, i) => i).filter((i) => i > 1)
  }
  const start = headerIdx >= 0 ? headerIdx + 1 : 0
  const pick = (r: string[], cols: number[]) => cols.map((c) => (r[c] ?? '').trim()).filter(Boolean).join(' · ')

  const rows: ItineraryRow[] = []
  for (let i = start; i < grid.length; i++) {
    const r = grid[i] ?? []
    const place = (r[placeCol] ?? '').trim()
    if (!place) continue
    rows.push({
      date: parseAnyDate((r[dateCol] ?? '').trim()),
      place,
      notes: pick(r, noteCols),
      transport: pick(r, transportCols),
      accommodation: pick(r, accomCols),
    })
  }

  // Merge consecutive rows in the same place into one block (a city). Keep the
  // per-day rows so day-by-day itinerary items can be created on import.
  const blocks: ItineraryBlock[] = []
  for (const r of rows) {
    const last = blocks[blocks.length - 1]
    if (last && normKey(last.name) === normKey(r.place)) {
      last.dayCount++
      if (r.date) { last.dateTo = r.date; if (!last.dateFrom) last.dateFrom = r.date }
      if (r.notes && !last.notes.includes(r.notes)) last.notes = [last.notes, r.notes].filter(Boolean).join(' · ').slice(0, 800)
      if (!last.transport && r.transport) last.transport = r.transport
      if (!last.accommodation && r.accommodation) last.accommodation = r.accommodation
      last.days.push({ date: r.date, note: r.notes })
    } else {
      blocks.push({
        name: r.place, dateFrom: r.date, dateTo: r.date,
        notes: r.notes.slice(0, 800), transport: r.transport, accommodation: r.accommodation,
        dayCount: 1, days: [{ date: r.date, note: r.notes }],
      })
    }
  }
  return { rows, blocks }
}

export class ItineraryParseError extends Error {}

export async function parseItinerary(file: File): Promise<ParsedItinerary> {
  const base = file.name.replace(/\.(xlsx|xls|csv|tsv)$/i, '').trim()
  let grid: string[][]
  let sheetName: string | undefined
  if (/\.(csv|tsv)$/i.test(file.name) || file.type === 'text/csv') {
    grid = csvToGrid(await file.text())
  } else {
    let res: { grid: string[][]; sheetName: string }
    try {
      res = xlsxToGrid(new Uint8Array(await file.arrayBuffer()))
    } catch {
      // Legacy binary .xls (not a zip) or a corrupt file.
      throw new ItineraryParseError('unreadable')
    }
    grid = res.grid
    sheetName = res.sheetName
  }
  const { rows, blocks } = gridToItinerary(grid)
  return { rows, blocks, suggestedName: base || 'Imported trip', sheetName }
}
