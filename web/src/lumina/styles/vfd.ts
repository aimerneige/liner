import fontUrl from './ld80.bin?url'
import { wordProgress } from '../core/hooks'
import { isCJK, tokenize } from '../core/text'
import type { Word } from '../core/types'

// Built by scripts/build-vfd-font.py. Keep only offsets for the full repertoire,
// and decode the glyphs used by this album on demand. No browser text rasterizer.
export interface Glyph {
  width: number
  rows: number[]
}
export type Font = (char: string) => Glyph

function readFont(data: ArrayBuffer): Font {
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
    const at = offsets.get(char.codePointAt(0)!) ?? offsets.get(0xfffd)!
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

let pending: Promise<Font> | undefined
export function loadFont(url = fontUrl) {
  return (pending ??= fetch(url)
    .then(async (res) => {
      if (!res.ok || !res.body) throw new Error('LD-80 font unavailable')
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'))
      return readFont(await new Response(stream).arrayBuffer())
    })
    .catch((error) => {
      pending = undefined
      throw error
    }))
}

export function gridSize(width: number, height: number, dpr: number, scale: number) {
  // Integer physical pixels per dot. Never shrink a glyph to fit a short row.
  const pitch = Math.max(
    1,
    Math.min(Math.round(Math.max(2 * dpr, width / 163) * scale), Math.floor(width / 92), Math.floor(height / 58)),
  )
  return { pitch, cols: Math.floor(width / pitch), rows: Math.floor(height / pitch) }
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
    if (row.width + gap + span - (chars.at(-1) === ' ' ? 6 : 0) > limit) flush()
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

// Every visible element, down to the transport icon and dividers, addresses
// the same fixed matrix. The gutter is part of a cell, never a CSS overlay.
const levels = ['#081e1b', '#387468', '#59b3a0', '#79e3cb', '#89ffe0', '#e0fff8']
// At pitch 2 and 3 a black gutter would consume 75% and 56% of the cell.
// Use one fixed lower drive level for the gutter of each square emitter.
const edge2 = ['#02100e', '#234c43', '#387c6d', '#509e8c', '#60c5a9', '#97ebda']
const edge3 = ['#010a09', '#102822', '#194035', '#215247', '#296a59', '#4a8c7b']
export function matrix(ctx: CanvasRenderingContext2D, pitch: number, cols: number, rows: number, font: Font) {
  ctx.imageSmoothingEnabled = false
  const edge = pitch === 2 ? edge2 : pitch === 3 ? edge3 : null
  const size = Math.max(1, pitch - Math.max(1, Math.round(pitch * 0.19)))
  const state = new Uint8Array(cols * rows)
  const dot = (x: number, y: number, level: number) => {
    if (x < 0 || x >= cols || y < 0 || y >= rows || state[y * cols + x] === level) return
    state[y * cols + x] = level
    if (edge) {
      ctx.fillStyle = edge[level]
      ctx.fillRect(x * pitch, y * pitch, pitch, pitch)
    }
    ctx.fillStyle = levels[level]
    ctx.fillRect(x * pitch, y * pitch, size, size)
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

  const icon = (pattern: string[], x: number, y: number) => {
    pattern.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) if (row[dx] === '1') dot(x + dx, y + dy, 5)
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
    const limit = Math.floor(width / zoom)
    const [row, more] = typeset(font, text, limit)
    if (!row) return
    if (more) {
      while (row.cells.length && row.width + 6 > limit) {
        row.width = row.cells.pop()!.x
      }
      for (let i = 0; i < 3; i++) dot(x + row.width + 2 * i, y + 9, level)
    }
    ink(row, x, y, level, zoom)
  }
  const rule = (y: number) => {
    for (let x = 4; x < cols - 4; x += 2) dot(x, y, 1)
  }

  return { dot, ink, icon, label, rule }
}
