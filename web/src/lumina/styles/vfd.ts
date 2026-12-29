import { useEffect, useState } from 'react'
import arkUrl from './ld80-ark.bin?url'
import fusionUrl from './ld80-fusion.bin?url'
import unifontUrl from './ld80-unifont.bin?url'
import { wordProgress } from '../core/hooks'
import { useStore, type CDFontId } from '../core/store'
import { isCJK, tokenize } from '../core/text'
import type { Word } from '../core/types'

const fontUrls: Record<CDFontId, string> = { ark: arkUrl, fusion: fusionUrl, unifont: unifontUrl }

// Built by scripts/build-vfd-font.py. Keep only offsets for the full repertoire,
// and decode the glyphs used by this album on demand. No browser text rasterizer.
export interface Glyph {
  width: number
  rows: number[]
}
export type Font = (char: string) => Glyph
type Face = (char: string) => Glyph | undefined

function readFace(data: ArrayBuffer): Face {
  const bytes = new DataView(data)
  const offsets = new Map<number, number>()
  const cache = new Map<number, Glyph>()
  for (let i = 0; i < data.byteLength;) {
    const header = bytes.getUint32(i)
    const width = header & 255
    if (![6, 12, 8, 16].includes(width)) throw new Error('Invalid LD-80 font')
    offsets.set(header >>> 8, i + 3)
    i += 4 + (width % 6 === 0 ? 24 : 32)
  }
  return (char) => {
    const at = offsets.get(char.codePointAt(0)!)
    if (at === undefined) return
    let glyph = cache.get(at)
    if (!glyph) {
      const width = bytes.getUint8(at)
      const height = width % 6 === 0 ? 12 : 16
      const rows = Array.from({ length: height }, (_, y) => bytes.getUint16(at + 1 + y * 2))
      glyph = { width, rows }
      cache.set(at, glyph)
    }
    return glyph
  }
}

const faces = new Map<string, Promise<Face>>()
function loadFace(url: string) {
  let face = faces.get(url)
  if (!face) {
    face = fetch(url)
      .then(async (res) => {
        if (!res.ok || !res.body) throw new Error('LD-80 font unavailable')
        const stream = res.body.pipeThrough(new DecompressionStream('gzip'))
        return readFace(await new Response(stream).arrayBuffer())
      })
      .catch((error) => {
        faces.delete(url)
        throw error
      })
    faces.set(url, face)
  }
  return face
}

/** Characters found in neither face show as the first one's replacement mark. */
export async function loadFont(id: CDFontId, fallback: boolean, urls = fontUrls): Promise<Font> {
  const [face, spare] = await Promise.all([
    loadFace(urls[id]),
    fallback && id !== 'unifont' ? loadFace(urls.unifont) : undefined,
  ])
  // An unusual space is blank, not an unknown character.
  return (char) => face(char) ?? spare?.(char) ?? face(/\s/.test(char) ? ' ' : '\ufffd')!
}

/** The bitmap font picked in the settings. The last one stays up while another loads. */
export function useFont() {
  const id = useStore((s) => s.settings.cdFont)
  const fallback = useStore((s) => s.settings.cdFontFallback)
  const [state, setState] = useState<{ font?: Font; failed: boolean }>({ failed: false })
  useEffect(() => {
    let current = true
    loadFont(id, fallback).then(
      (font) => current && setState({ font, failed: false }),
      () => current && setState({ failed: true }),
    )
    return () => {
      current = false
    }
  }, [id, fallback])
  return state
}

/** Advance of a digit, and the rows its ink starts at and spans: 6, 2, 8 in the 12-dot fonts and 8, 4, 10 in Unifont. */
export function digitMetrics(font: Font) {
  const { width, rows } = font('0')
  const top = rows.findIndex(Boolean)
  return { cell: width, top, ink: rows.findLastIndex(Boolean) - top + 1 }
}

export function gridSize(width: number, height: number, dpr: number, scale: number) {
  // Integer physical pixels per dot. Never shrink a glyph to fit a short row.
  const pitch = Math.max(
    1,
    Math.min(Math.round(Math.max(2 * dpr, width / 163) * scale), Math.floor(width / 92), Math.floor(height / 58)),
  )
  return { pitch, cols: Math.floor(width / pitch), rows: Math.floor(height / pitch) }
}

// A pitch of 2 leaves a one-pixel emitter in three pixels of gutter: lit
// areas turn to a mottled checker instead of solid dots. Pitch 3 is the
// finest grid that still reads as dots, so take it whenever the glass holds
// at least `share` of the layout there.
function minimumPitch(width: number, height: number, minCols: number, minRows: number, share = 1) {
  return width / 3 >= minCols * share && height / 3 >= minRows * share ? 3 : 2
}

// Smaller panels pick the coarsest whole-pixel pitch that still holds the
// minimum layout, and never fall below a 2 px emitter with its gutter.
export function fitGrid(view: HTMLElement, el: HTMLCanvasElement, minCols: number, minRows: number) {
  const dpr = window.devicePixelRatio
  const width = view.clientWidth * dpr
  const height = view.clientHeight * dpr
  const pitch = Math.max(minimumPitch(width, height, minCols, minRows), Math.floor(Math.min(width / minCols, height / minRows)))
  return applyGrid(el, dpr, pitch, Math.floor(width / pitch), Math.floor(height / pitch))
}

// A row of equal bands, one dark column between them, has to fill the glass
// edge to edge: a column left over at either side would never light. Take the
// coarsest pitch whose bands span the width within a few percent, but never
// shrink the emitters much past what the height allows, and crop the glass to
// exactly the bands. Width and height are the CSS pixels available.
export function fitBands(el: HTMLCanvasElement, available: { width: number; height: number }, bands: number, minRows: number) {
  const dpr = window.devicePixelRatio
  const width = Math.floor(available.width * dpr)
  const height = Math.floor(available.height * dpr)
  // Fewer rows, each a real dot, beat more rows of one-pixel specks.
  const floor = minimumPitch(width, height, 2 * bands - 1, minRows, 0.6)
  const coarsest = Math.max(floor, Math.floor(Math.min(width / (2 * bands - 1), height / minRows)))
  const finest = Math.max(floor, Math.ceil(coarsest * 0.6))
  let best = { pitch: coarsest, cols: 2 * bands - 1, waste: Infinity }
  for (let pitch = coarsest; pitch >= finest; pitch--) {
    const band = Math.floor((Math.floor(width / pitch) + 1) / bands) - 1
    if (band < 1) continue
    const cols = bands * (band + 1) - 1
    const waste = width - cols * pitch
    if (waste < best.waste) best = { pitch, cols, waste }
    if (waste <= width * 0.04) break
  }
  return applyGrid(el, dpr, best.pitch, best.cols, Math.floor(height / best.pitch))
}

function applyGrid(el: HTMLCanvasElement, dpr: number, pitch: number, cols: number, rows: number) {
  const key = [dpr, pitch, cols, rows].join('/')
  if (cols > 0 && rows > 0 && el.dataset.grid !== key) {
    el.dataset.grid = key
    el.dataset.pitch = String(pitch)
    el.width = cols * pitch
    el.height = rows * pitch
    el.style.width = el.width / dpr + 'px'
    el.style.height = el.height / dpr + 'px'
  }
  return { key, pitch, cols, rows, scale: pitch / dpr }
}

export const icons = {
  play: ['10000', '11100', '11110', '11111', '11110', '11100', '10000'],
  pause: ['110011', '110011', '110011', '110011', '110011', '110011', '110011'],
  stop: ['111111', '111111', '111111', '111111', '111111', '111111'],
}

export interface Cell {
  glyph: Glyph
  x: number
  word?: Word
  offset: number
  span: number
}
export interface Row {
  cells: Cell[]
  width: number
  height: number
}

const emptyRow = (): Row => ({ cells: [], width: 0, height: 12 })

// Prefer a word boundary. If a token spans multiple rows its clock still runs
// continuously across the wrap, in columns of the original word.
export function typeset(font: Font, text: string, limit: number, words?: Word[], pangu = false) {
  const rows: Row[] = []
  let row = emptyRow()
  let prev = ''
  const flush = () => {
    if (row.cells.length) rows.push(row)
    row = emptyRow()
  }
  const tokens = words?.length
    ? words.map((word) => ({ text: word.text, word }))
    : tokenize(text.normalize()).map((text) => ({ text, word: undefined }))
  for (const { text: token, word } of tokens) {
    const chars = Array.from(token.normalize().replace(/[\u200b-\u200f\ufe00-\ufe0f]/g, ''))
    const glyphs = chars.map(font)
    const span = glyphs.reduce((total, glyph) => total + glyph.width, 0)
    const first = chars[0] ?? ''
    const gap = pangu && ((isCJK(prev) && /[A-Za-z0-9]/.test(first)) || (/[A-Za-z0-9]/.test(prev) && isCJK(first))) ? 3 : 0
    if (row.width + gap + span - (chars.at(-1) === ' ' ? glyphs.at(-1)!.width : 0) > limit) flush()
    if (row.width) row.width += gap
    let offset = 0
    for (const [i, glyph] of glyphs.entries()) {
      prev = chars[i]
      if (prev === '\n') {
        flush()
        continue
      }
      if (row.width + glyph.width > limit) flush()
      if (!row.width && /\s/.test(prev)) continue
      row.cells.push({ glyph, x: row.width, word, offset, span })
      row.width += glyph.width
      row.height = Math.max(row.height, glyph.rows.length)
      offset += glyph.width
    }
  }
  flush()
  return rows
}

/** Page the lead and its captions separately so a long translation never
 * displaces the word being sung. A one-row display has to alternate them. */
export function lyricPage(lead: Row[], captions: Row[], capacity: number, progress: number, time: number) {
  const pageStart = (count: number, size: number) => {
    const pages = Math.ceil(count / size)
    return Math.min(pages - 1, Math.floor(progress * pages)) * size
  }
  if (!lead.length && !captions.length) return []
  if (capacity === 1) {
    const i = pageStart(lead.length + captions.length, 1)
    return i < lead.length ? [lead[i]] : [captions[i - lead.length]]
  }
  const slots = lead.length < capacity || !captions.length
    ? Math.min(lead.length, capacity)
    : Math.max(Math.ceil(capacity / 2), capacity - captions.length)
  let start = 0
  if (lead.length > slots) {
    // A word may straddle two pages. Follow its illuminated column, not an
    // assumed uniform duration for all words in the phrase.
    if (lead[0].cells[0].word) {
      for (let i = slots; i < lead.length; i += slots) {
        const { word, span, offset } = lead[i].cells[0]
        if (!word || time < word.start || wordProgress(word, time) * span < offset) break
        start = i
      }
    } else start = pageStart(lead.length, slots)
  }
  const rows = lead.slice(start, start + slots)
  if (captions.length) {
    const count = capacity - slots
    const from = pageStart(captions.length, count)
    rows.push(...captions.slice(from, from + count))
  }
  return rows
}

// Every visible element, down to the transport icon and dividers, addresses
// the same fixed matrix. The gutter is part of a cell, never a CSS overlay.
const levels = ['#061714', '#387468', '#59b3a0', '#79e3cb', '#89ffe0', '#e0fff8']
// At pitch 2 and 3 a black gutter would consume 75% and 56% of the cell.
// Use one fixed lower drive level for the gutter of each square emitter.
const edge2 = ['#02100e', '#234c43', '#387c6d', '#509e8c', '#60c5a9', '#97ebda']
const edge3 = ['#010a09', '#102822', '#194035', '#215247', '#296a59', '#4a8c7b']
export function matrix(ctx: CanvasRenderingContext2D, pitch: number, cols: number, rows: number, font?: Font) {
  ctx.imageSmoothingEnabled = false
  const edge = pitch === 2 ? edge2 : pitch === 3 ? edge3 : null
  const size = Math.max(1, pitch - Math.max(1, Math.round(pitch * 0.19)))
  const state = new Uint8Array(cols * rows)
  let next: Uint8Array | null = null
  const paint = (i: number, level: number) => {
    state[i] = level
    const x = i % cols
    const y = (i - x) / cols
    if (edge) {
      ctx.fillStyle = edge[level]
      ctx.fillRect(x * pitch, y * pitch, pitch, pitch)
    }
    ctx.fillStyle = levels[level]
    ctx.fillRect(x * pitch, y * pitch, size, size)
  }
  const dot = (x: number, y: number, level: number) => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return
    if (next) next[y * cols + x] = level
    else if (state[y * cols + x] !== level) paint(y * cols + x, level)
  }
  // Compose a whole picture off-glass, then drive only the dots that changed.
  const frame = (draw: () => void) => {
    next = new Uint8Array(cols * rows)
    try {
      draw()
    } finally {
      const target = next
      next = null
      for (let i = 0; i < target.length; i++) if (target[i] !== state[i]) paint(i, target[i])
    }
  }
  const tile = document.createElement('canvas')
  tile.width = tile.height = pitch
  const unlit = tile.getContext('2d')!
  unlit.fillStyle = edge?.[0] ?? '#010a09'
  unlit.fillRect(0, 0, pitch, pitch)
  unlit.fillStyle = levels[0]
  unlit.fillRect(0, 0, size, size)
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!
  ctx.fillRect(0, 0, cols * pitch, rows * pitch)

  const icon = (pattern: string[], x: number, y: number, level = 5) => {
    pattern.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) if (row[dx] === '1') dot(x + dx, y + dy, level)
    })
  }
  const ink = (row: Row, x: number, y: number, level: number, zoom = 1, time?: number) => {
    for (const { glyph, x: left, word, offset, span } of row.cells) {
      const lit = word && time !== undefined ? Math.floor(wordProgress(word, time) * span) - offset : 0
      const top = Math.floor((row.height - glyph.rows.length) / 2)
      for (let dy = 0; dy < glyph.rows.length * zoom; dy++) {
        const bits = glyph.rows[Math.floor(dy / zoom)]
        for (let dx = 0; dx < glyph.width * zoom; dx++) {
          if (bits & (0x8000 >> Math.floor(dx / zoom))) {
            dot(x + left * zoom + dx, y + top + dy, dx < lit ? 5 : level)
          }
        }
      }
    }
  }
  const label = (text: string, x: number, y: number, width: number, level: number, zoom = 1) => {
    if (!font) return
    const limit = Math.floor(width / zoom)
    const [row, more] = typeset(font, text, limit)
    if (!row) return
    if (more) {
      while (row.cells.length && row.width + 6 > limit) {
        row.width = row.cells.pop()!.x
      }
      const { top, ink } = digitMetrics(font)
      const baseline = y + Math.floor((row.height - font('0').rows.length) / 2) + top + ink - 1
      for (let i = 0; i < 3; i++) dot(x + row.width + 2 * i, baseline, level)
    }
    ink(row, x, y, level, zoom)
  }
  const rule = (y: number) => {
    for (let x = 4; x < cols - 4; x += 2) dot(x, y, 1)
  }

  // 3×5 legend face for scale markings too narrow for the LD-80 font.
  const small = (text: string, x: number, y: number, level: number) => {
    for (const c of text) {
      const pattern = legend[c]
      if (pattern) icon(pattern, x, y, level)
      x += (pattern?.[0].length ?? 2) + 1
    }
  }

  return { dot, frame, ink, icon, label, rule, small }
}

const legend: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['01', '11', '01', '01', '01'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  k: ['100', '101', '110', '110', '101'],
  '.': ['0', '0', '0', '0', '1'],
  '-': ['000', '000', '111', '000', '000'],
}
export const smallWidth = (text: string) =>
  Array.from(text).reduce((w, c) => w + (legend[c]?.[0].length ?? 2) + 1, -1)
