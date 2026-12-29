import { clamp01, wordProgress } from '../core/lines'
import { graphemes, isCJK, panguSpace, tokenize } from '../core/text'
import type { LyricLine, Word } from '../core/types'
import type { Settings } from '../core/store'
import { withLang } from '../components/Tr'

export interface WordBox {
  x: number
  y: number
  w: number
  text: string
  wordIndex: number
  /** A timed phrase can cover several boxes. Fractions are in the source word. */
  from?: number
  to?: number
}

export function boxProgress({ from = 0, to = 1 }: WordBox, word: Word, time: number) {
  return clamp01((wordProgress(word, time) - from) / (to - from))
}

/** Insert hair spaces without changing the indices of timed words. */
export function formatLyricTokens(words: Word[], pangu: boolean) {
  return words.map(({ text }, i) => {
    if (!pangu) return text
    const a = text.at(-1) ?? ''
    const b = words[i + 1]?.text[0] ?? ''
    const gap = (isCJK(a) && /[A-Za-z0-9]/.test(b)) || (/[A-Za-z0-9]/.test(a) && isCJK(b))
    return panguSpace(text) + (gap ? '\u2009' : '')
  })
}

interface Token extends Omit<WordBox, 'x' | 'y'> {
  advance: number
}

// Measure once in ems. Fitting can then try different line breaks without
// calling measureText again for each candidate size (or on the frame clock).
function measure(ctx: CanvasRenderingContext2D, strings: string[], face: string, weight: number, limit: number) {
  ctx.font = `${weight} 100px ${face}`
  const widths = new Map<string, number>()
  const width = (s: string) => {
    if (!widths.has(s)) widths.set(s, ctx.measureText(s).width / 100)
    return widths.get(s)!
  }
  const tokens: Token[] = []
  strings.forEach((raw, wordIndex) => {
    const parts = width(raw) > limit ? tokenize(raw).flatMap((s) => width(s) > limit ? graphemes(s) : s) : [raw]
    const start = tokens.length
    let total = 0
    for (const text of parts) {
      const advance = width(text)
      const w = text.trimEnd() === text ? advance : width(text.trimEnd())
      if (w) tokens.push({ w, advance, text, wordIndex })
      else if (tokens.length) tokens[tokens.length - 1].advance += advance
      total += w
    }
    if (tokens.length > start + 1) {
      let offset = 0
      for (let i = start; i < tokens.length; i++) {
        tokens[i].from = offset / total
        offset += tokens[i].w
        tokens[i].to = offset / total
      }
    }
  })
  return tokens
}

function wrap(tokens: Token[], limit: number, reserve = 0) {
  const rows: Token[][] = []
  let row: Token[] = []
  let x = reserve
  for (const token of tokens) {
    if (row.length && x + token.w > limit) {
      rows.push(row)
      row = []
      x = 0
    }
    row.push(token)
    x += token.advance
  }
  if (row.length) rows.push(row)
  return rows
}

// As with text-wrap: balance, avoid a single character on the last row.
// Only run this for the final size, without increasing the number of rows.
function balance(rows: Token[][], limit: number, reserve = 0) {
  if (rows.length < 2) return rows
  const tokens = rows.flat()
  let low = 0
  for (let i = 0; i < 7; i++) {
    const mid = (low + limit) / 2
    const next = wrap(tokens, mid, reserve)
    if (next.length > rows.length) low = mid
    else {
      rows = next
      limit = mid
    }
  }
  return rows
}

interface Caption {
  text: string
  font: string
  lang?: string | null
  roman: boolean
  y: number
}

interface Typography {
  font: string
  trFont: string
  trLang?: string | null
  settings: Pick<Settings, 'style' | 'fontScale' | 'weight' | 'showRoman' | 'showTranslation' | 'pangu'>
}

// Glyph sizes and baseline steps in ems of the lead, shared by fitting and drawing.
const MAIN_STEP = 1.22
const BACKING = 0.46, BACKING_STEP = 0.6
const ROMAN = 0.44, ROMAN_STEP = 0.58
const TRANS = 0.52, TRANS_STEP = 0.68

/** Lay out a Space card or Prism ribbon. The same boxes drive the ink and the
 * light following it. Captions have real rows, not horizontally squashed text. */
export function layoutCardText(ctx: CanvasRenderingContext2D, line: LyricLine, type: Typography, badge?: string) {
  const { font, trFont, trLang, settings } = type
  const { width, height } = ctx.canvas
  const prism = settings.style === 'prism'
  const tall = height > width * 0.4
  const maxW = width * (prism ? 0.84 : 0.89)
  const maxH = height * (prism ? 0.82 : 0.95)
  const maxPx = width * Math.min(tall ? 0.11 : 0.08, (tall ? 0.085 : prism ? 0.06 : 0.07) * settings.fontScale)
  const reserve = badge ? 1 : 0
  const weight = Math.max(300, Math.min(900, 800 + settings.weight * 100))
  const room = maxW / maxPx
  const words = measure(ctx, formatLyricTokens(line.words, settings.pangu), font, weight, room - reserve)
  const backing = line.background
    ? measure(ctx, formatLyricTokens(line.background.words, settings.pangu), font, 600, room / BACKING)
    : []
  const roman = settings.showRoman && line.romanization
    ? measure(ctx, tokenize(line.romanization), font, 500, room / ROMAN)
    : []
  let translation: Token[] = []
  if (settings.showTranslation && line.translation) {
    const strings = tokenize(line.translation)
    withLang(ctx, trLang, () => {
      translation = measure(ctx, strings, trFont, 600, room / TRANS)
    })
  }

  const rowsAt = (px: number) => {
    const main = wrap(words, maxW / px, reserve)
    const bg = wrap(backing, maxW / px / BACKING)
    const ro = wrap(roman, maxW / px / ROMAN)
    const tr = wrap(translation, maxW / px / TRANS)
    const total = px * (main.length * MAIN_STEP + bg.length * BACKING_STEP + ro.length * ROMAN_STEP + tr.length * TRANS_STEP)
    return { main, bg, ro, tr, total, px }
  }
  let layout = rowsAt(maxPx)
  if (layout.total > maxH) {
    let low = 0
    let high = maxPx
    for (let i = 0; i < 9; i++) {
      const next = rowsAt((low + high) / 2)
      if (next.total > maxH) high = next.px
      else low = next.px
    }
    layout = rowsAt(Math.max(low, 1))
  }
  const { total, px } = layout
  const main = balance(layout.main, maxW / px, reserve)
  const bg = balance(layout.bg, maxW / px / BACKING)
  const ro = balance(layout.ro, maxW / px / ROMAN)
  const tr = balance(layout.tr, maxW / px / TRANS)
  let y = (height - total) / 2
  const captions: Caption[] = []
  const addCaptions = (rows: Token[][], roman: boolean) => {
    const face = roman ? `500 ${px * ROMAN}px ${font}` : `600 ${px * TRANS}px ${trFont}`
    for (const row of rows) {
      captions.push({
        text: row.map((t) => t.text).join('').trim(),
        y: y + px * (roman ? ROMAN : TRANS),
        font: face,
        lang: roman ? null : trLang,
        roman,
      })
      y += px * (roman ? ROMAN_STEP : TRANS_STEP)
    }
  }
  const place = (rows: Token[][], size: number, step: number, badge = 0) => rows.flatMap((row, i) => {
    const last = row[row.length - 1]
    const span = row.reduce((sum, t) => sum + t.advance, 0) - last.advance + last.w
    let x = (width - (span - (i === 0 ? badge : 0)) * size) / 2
    const baseline = y + size * 0.94
    y += step * px
    return row.map(({ text, w, advance, wordIndex, from, to }) => {
      const box = { x, y: baseline, text: text.trimEnd(), w: w * size, wordIndex, from, to }
      x += advance * size
      return box
    })
  })
  if (prism) addCaptions(ro, true)
  const boxes = place(main, px, MAIN_STEP, reserve)
  const bgBoxes = place(bg, px * BACKING, BACKING_STEP)
  if (!prism) addCaptions(ro, true)
  addCaptions(tr, false)
  return { boxes, bgBoxes, fontPx: px, bgFontPx: px * BACKING, captions, weight, multiline: main.length > 1 }
}

export type CardText = ReturnType<typeof layoutCardText>

export function drawCaptions(ctx: CanvasRenderingContext2D, captions: Caption[]) {
  ctx.textAlign = 'center'
  for (const row of captions) {
    ctx.font = row.font
    ctx.fillStyle = row.roman ? 'rgba(204, 226, 255, 0.85)' : 'rgba(245, 249, 255, 0.94)'
    withLang(ctx, row.lang, () => ctx.fillText(row.text, ctx.canvas.width / 2, row.y, ctx.canvas.width * 0.9))
  }
  ctx.textAlign = 'left'
}
