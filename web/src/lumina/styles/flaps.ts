import { graphemes, isCJK } from '../core/text'
import type { Word } from '../core/types'

interface Tile {
  char: string
  word: number
}
type Row = (Tile | null)[]

// Prefer breaks between words. Long tokens can still wrap on narrow boards.
function pack(tokens: Tile[][], columns: number) {
  const rows: Row[] = []
  let row: Row = []
  const finish = () => {
    if (!row.length) return
    const left = Math.floor((columns - row.length) / 2)
    const cells = new Array<Tile | null>(columns).fill(null)
    row.forEach((tile, i) => {
      cells[left + i] = tile
    })
    rows.push(cells)
    row = []
  }
  let gap = false
  for (const token of tokens) {
    if (!token.length) {
      gap = true
      continue
    }
    if (row.length + Number(gap) + token.length > columns) finish()
    if (gap && row.length) row.push(null)
    gap = false
    for (const tile of token) {
      if (row.length === columns) finish()
      row.push(tile)
    }
  }
  finish()
  return rows
}

/** Fit whole rows without clipping the descenders or the hinge on the last row. */
export function layoutFlaps(words: Word[], width: number, height: number, scale: number, pangu: boolean) {
  const tokens: Tile[][] = []
  let token: Tile[] = []
  let last = ''
  for (let word = 0; word < words.length; word++) {
    for (const char of graphemes(words[word].text)) {
      const space = /^\s+$/.test(char)
      const cjk = isCJK(char)
      if (space || cjk || isCJK(last)) {
        if (token.length) tokens.push(token)
        token = []
        if (space || (pangu && last && isCJK(last) !== cjk && /[A-Za-z0-9]/.test(cjk ? last : char))) tokens.push([])
      }
      if (!space) token.push({ char, word })
      last = char
    }
  }
  if (token.length) tokens.push(token)
  const wide = words.some((w) => isCJK(w.text))
  const aspect = wide ? 1.16 : 1.42
  const preferred = Math.min(86, Math.max(35, width / 12)) * scale * (wide ? 1 : 0.78)
  let columns = Math.max(3, Math.round(width / preferred))
  let rows = pack(tokens, columns)
  const count = tokens.reduce((n, token) => n + Math.max(1, token.length), 0)
  while (columns < count && (width / columns) * aspect * rows.length > height) {
    columns += Math.max(1, Math.floor(columns * 0.06))
    rows = pack(tokens, columns)
  }
  const pitch = Math.min(width / columns, height / (Math.max(1, rows.length) * aspect))
  return { rows, pitch, aspect, columns }
}
