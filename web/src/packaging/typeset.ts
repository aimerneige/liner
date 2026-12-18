// Setting type in generated artwork. The SVGs are shown as pictures, where only
// system fonts exist and nothing can be measured, so widths are estimated from
// the proportions common to Helvetica-like and Times-like faces. Text that does
// not fit gets smaller, then wraps, then ends in "…"; glyphs are never squeezed.
import type { AlbumDisc } from './types'

export const SANS = 'Helvetica Neue,Helvetica,Arial,sans-serif'
export const SERIF = 'Georgia,Times New Roman,serif'
export const MONO = 'Courier New,Courier,monospace'

/** which proportions a width is estimated from: regular, bold, or a typewriter's */
export type Face = boolean | 'mono'

export function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[character]!)
}

const prefix = 'data:image/svg+xml;charset=utf-8,'
export function svgUrl(svg: string): string {
  // Also used in CSS url(): escape brackets and quotes so album text cannot break out of it.
  return prefix + encodeURIComponent(svg).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
}

/** Joins what is known with a middle dot; empty strings and a year of 0 are left out. */
export function joinMeta(...parts: (string | number | null | undefined)[]): string {
  return parts.map((part) => (typeof part === 'number' ? (part ? String(part) : '') : (part ?? '').trim())).filter(Boolean).join(' · ')
}

/**
 * Root attributes for text. Kana or hangul anywhere means Han characters want
 * that language's glyphs; without geometricPrecision small type is spaced for
 * whole pixels, and full-width characters run into each other.
 */
export function textRoot(...texts: string[]): string {
  const all = texts.join('')
  const lang = /[\u3040-\u30ff]/.test(all) ? ' xml:lang="ja"' : /[\uac00-\ud7af]/.test(all) ? ' xml:lang="ko"' : ''
  return ` text-rendering="geometricPrecision"${lang}`
}

// ---------- measuring ----------

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u
export const isWide = (character: string) => WIDE.test(character)

function charWidth(character: string): number {
  if (isWide(character)) return 1
  if (/[\u0300-\u036f\u0e31\u0e34-\u0e3a\u0e47-\u0e4e\u200b-\u200d\ufe0e\ufe0f]/.test(character)) return 0
  if (/[ijlI.,:;'|!’‘]/.test(character)) return 0.28
  if (/[ frt()[\]/\\·-]/.test(character)) return 0.34
  if (/[mwMW%@—…]/.test(character)) return 0.88
  if (/[A-Z&ÄÖÜ]/.test(character)) return 0.7
  return 0.56
}

/** Estimated width, a little on the safe side. */
export function textWidth(value: string, size: number, face: Face = false): number {
  let sum = 0
  for (const character of value) {
    const width = charWidth(character)
    sum += face === 'mono' && width > 0 && width < 1 ? 0.6 : width
  }
  return sum * size * (face === true ? 1.08 : 1.02)
}

export function clip(value: string, size: number, maxWidth: number, face: Face = false): string {
  if (textWidth(value, size, face) <= maxWidth) return value
  const characters = Array.from(value)
  while (characters.length > 1 && textWidth(characters.join('').trimEnd() + '…', size, face) > maxWidth) characters.pop()
  return characters.join('').trimEnd() + '…'
}

/** Line breaks between words, and between any two full-width characters except before closing marks. */
function pieces(value: string): string[] {
  const out: string[] = []
  for (const character of value.trim().replace(/\s+/g, ' ')) {
    const last = out[out.length - 1]
    const previous = last?.slice(-1)
    if (last === undefined) out.push(character)
    else if (/[、。，．！？）」』】〉》ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ)\]!?,.]/.test(character)) out[out.length - 1] += character
    else if (previous === ' ' || ((isWide(character) || isWide(previous)) && character !== ' ' && !/[（「『【〈《(]/.test(previous))) out.push(character)
    else out[out.length - 1] += character
  }
  return out
}

export function wrap(value: string, size: number, maxWidth: number, maxLines = 2, face: Face = false): string[] {
  const lines: string[] = []
  let line = ''
  const all = pieces(value)
  for (let i = 0; i < all.length; i++) {
    if (!line || textWidth((line + all[i]).trimEnd(), size, face) <= maxWidth) line += all[i]
    else {
      if (lines.length === maxLines - 1) return [...lines, clip((line + all.slice(i).join('')).trimEnd(), size, maxWidth, face)]
      lines.push(clip(line.trimEnd(), size, maxWidth, face))
      line = all[i]
    }
  }
  return line ? [...lines, clip(line.trimEnd(), size, maxWidth, face)] : lines
}

export interface Fitted { size: number; lines: string[] }

/** The largest size at which the whole text fits into the lines given; cut off only at the smallest. */
export function fit(value: string, maxWidth: number, { max, min, lines = 1, bold = false, mono = false }: { max: number; min: number; lines?: number; bold?: boolean; mono?: boolean }): Fitted {
  const face: Face = mono ? 'mono' : bold
  for (let size = max; size > min; size *= 0.95) {
    // a word wider than the measure would be cut, not wrapped
    if (pieces(value).some((piece) => textWidth(piece.trimEnd(), size, face) > maxWidth)) continue
    const set = wrap(value, size, maxWidth, lines, face)
    if (!set[set.length - 1]?.endsWith('…') || value.trim().endsWith('…')) return { size, lines: set }
  }
  return { size: min, lines: wrap(value, min, maxWidth, lines, face) }
}

// ---------- drawing ----------

const n = (value: number) => Math.round(value * 100) / 100

export interface TextStyle {
  anchor?: 'start' | 'middle' | 'end'
  /** '' inherits the font of the group it is in */
  font?: string
  bold?: boolean
  fill?: string
  opacity?: number
  spacing?: number
}

function attributes({ anchor, font = SANS, bold, fill, opacity, spacing }: TextStyle): string {
  return `${font ? ` font-family="${font}"` : ''}${bold ? ' font-weight="700"' : ''}${anchor && anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}`
    + `${fill ? ` fill="${fill}"` : ''}${opacity === undefined ? '' : ` opacity="${opacity}"`}${spacing ? ` letter-spacing="${n(spacing)}"` : ''}`
}

/** One line on its baseline; empty text draws nothing. */
export function text(value: string, x: number, y: number, size: number, style: TextStyle = {}): string {
  return value.trim() ? `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}"${attributes(style)}>${escapeXml(value)}</text>` : ''
}

/** Lines of one text, the first baseline at y. */
export function block({ size, lines }: Fitted, x: number, y: number, style: TextStyle = {}, leading = 1.14): string {
  return lines.map((line, i) => text(line, x, y + i * size * leading, size, style)).join('')
}

const UPRIGHT_EXCEPT = /[ー～〜（）「」『』【】〈〉《》［］｛｝…—―：；＝]/

/**
 * A vertical column, centred on x: full-width characters stand upright one
 * below the other, the rest is turned a quarter. Drawn piece by piece, since
 * browsers overlap or turn the glyphs of mixed scripts in vertical SVG text.
 */
export function vertical(value: string, x: number, y: number, maxLength: number, { max, min, align = 'middle', ...style }: {
  max: number; min: number; align?: 'start' | 'middle' | 'end'
} & Omit<TextStyle, 'anchor' | 'spacing'>): string {
  const clean = value.trim().replace(/\s+/g, ' ')
  if (!clean) return ''
  const face: Face = style.font === MONO ? 'mono' : !!style.bold
  let size = max
  while (size > min && textWidth(clean, size, face) > maxLength) size *= 0.95
  size = Math.max(min, size)
  const runs: { wide: boolean; text: string }[] = []
  for (const character of clip(clean, size, maxLength, face)) {
    const wide = isWide(character)
    const last = runs[runs.length - 1]
    if (last && !wide && !last.wide) last.text += character
    else runs.push({ wide, text: character })
  }
  const lengths = runs.map((run) => textWidth(run.text, size, !run.wide && face))
  const total = lengths.reduce((a, b) => a + b, 0)
  let at = align === 'middle' ? y - total / 2 : align === 'end' ? y - total : y
  const drawn = runs.map((run, i) => {
    const centre = at + lengths[i] / 2
    at += lengths[i]
    const upright = run.wide && !UPRIGHT_EXCEPT.test(run.text)
    // small kana and full stops sit at the upper right in vertical text
    const raised = /[、。ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/.test(run.text) ? size * (/[、。]/.test(run.text) ? 0.55 : 0.1) : 0
    return upright
      ? `<text x="${n(x + raised)}" y="${n(centre + size * 0.36 - raised)}">${escapeXml(run.text)}</text>`
      : `<text transform="translate(${n(x - size * 0.34)} ${n(centre)})rotate(90)">${escapeXml(run.text)}</text>`
  }).join('')
  return `<g font-size="${n(size)}" text-anchor="middle"${attributes(style)}>${drawn}</g>`
}

// ---------- track lists ----------

export interface TrackListOptions {
  /** type sizes to try, largest first */
  max: number
  min: number
  maxColumns?: number
  /** a line longer than this is hard to follow across to the duration */
  maxColumnWidth?: number
  gap?: number
  /** every disc starts a column of its own when they fit that way */
  columnPerDisc?: boolean
  /** numbers as "01", in the same ink as the titles */
  padded?: boolean
  font?: string
  headFont?: string
  fill?: string
  accent?: string
  /** heading of a disc in a set; the default is its title, or "Disc 2" */
  heading?: (disc: AlbumDisc, index: number) => string
  /** a colour of its own for the number of every track */
  numberFill?: (disc: number, track: number) => string
  /** hairlines under the rows, on down to the foot of the box, as on a form */
  rules?: string
}

interface Row { head?: string; no?: string; mark?: string; lines: string[]; time?: string; height: number }

export interface TrackList { svg: string; width: number; height: number; size: number; columns: number }

/** Every track of every disc, in as many columns and as large as the box allows. */
export function trackList(discs: AlbumDisc[], x: number, y: number, width: number, height: number, options: TrackListOptions): TrackList {
  const { max, min, maxColumns = 3, maxColumnWidth = Infinity, gap = max * 1.6, font = SANS, headFont = font, fill, accent = fill, numberFill, rules } = options
  const face: Face = font === MONO ? 'mono' : false
  const listed = discs.map((disc, index) => ({ disc, index })).filter(({ disc }) => disc.tracks.length)
  const empty: TrackList = { svg: '', width: 0, height: 0, size: max, columns: 0 }
  if (!listed.length) return empty
  const heading = options.heading ?? ((disc: AlbumDisc, index: number) => disc.title?.trim() || `Disc ${index + 1}`)
  const timed = listed.some(({ disc }) => disc.tracks.some((track) => track.duration))

  const rowsAt = (size: number, columnWidth: number): Row[][] => {
    const measure = columnWidth - size * 1.9 - (timed ? size * 2.9 : 0)
    return listed.map(({ disc, index }) => [
      ...(discs.length > 1 ? [{ head: clip(heading(disc, index), size * 1.08, columnWidth, face || true), lines: [], height: size * 2.1 }] : []),
      ...disc.tracks.map((track, i) => {
        const lines = wrap(track.title, size, measure, 3, face)
        return { no: String(i + 1).padStart(options.padded ? 2 : 1, '0'), mark: numberFill?.(index, i), lines, time: track.duration, height: size * (Math.max(1, lines.length) * 1.2 + 0.36) }
      }),
    ])
  }
  const columnsWithin = (groups: Row[][], limit: number): Row[][] => {
    const columns: Row[][] = [[]]
    let used = 0
    for (const [g, rows] of groups.entries()) {
      for (const [i, row] of rows.entries()) {
        // a heading keeps at least its first two tracks
        const keep = row.head ? row.height + (rows[i + 1]?.height ?? 0) + (rows[i + 2]?.height ?? 0) : row.height
        const space = row.head && used ? row.height * 0.5 : 0
        if (used && (used + space + keep > limit || (options.columnPerDisc && i === 0 && g > 0))) {
          columns.push([])
          used = 0
        } else if (space) {
          columns[columns.length - 1].push({ lines: [], height: space })
          used += space
        }
        columns[columns.length - 1].push(row)
        used += row.height
      }
    }
    return columns
  }
  const tall = (rows: Row[]) => rows.reduce((sum, row) => sum + row.height, 0)
  const place = (columns: Row[][], size: number, columnWidth: number): TrackList => {
    const body = columns.map((rows, c) => {
      const left = x + c * (columnWidth + gap)
      let top = y
      const lines: number[] = []
      const drawn = rows.map((row) => {
        const base = top + size * 0.86
        top += row.height
        lines.push(top - size * 0.24)
        if (row.head) return text(row.head, left, base, size * 1.08, { font: headFont === font ? '' : headFont, bold: true, fill: accent })
        return (row.no ? text(row.no, left, base, size, { font: '', bold: !!row.mark, fill: row.mark ?? accent, opacity: !row.mark && accent === fill && !options.padded ? 0.6 : undefined }) : '')
          + row.lines.map((line, i) => text(line, left + size * 1.9, base + i * size * 1.2, size, { font: '', fill })).join('')
          + (row.time ? text(row.time, left + columnWidth, base, size * 0.92, { font: '', anchor: 'end', fill, opacity: options.padded || rules ? undefined : 0.7 }) : '')
      }).join('')
      if (!rules) return drawn
      // the rest of the form stays empty
      for (let at = top + size * 1.32; at <= y + height; at += size * 1.56) lines.push(at)
      return `<path d="${lines.map((at) => `M${n(left)} ${n(at)}h${n(columnWidth)}`).join('')}" stroke="${rules}" stroke-width="1.5" fill="none"/>${drawn}`
    }).join('')
    return { svg: `<g data-tracks="${listed.reduce((sum, { disc }) => sum + disc.tracks.length, 0)}" font-family="${font}">${body}</g>`, width: n(columns.length * (columnWidth + gap) - gap), height: Math.max(...columns.map(tall)), size, columns: columns.length }
  }

  const widthOf = (count: number) => Math.min(maxColumnWidth, (width - gap * (count - 1)) / count)
  for (let size = max; size >= min; size *= 0.96) {
    const most = options.columnPerDisc ? listed.length : maxColumns
    for (let count = options.columnPerDisc ? listed.length : 1; count <= most; count++) {
      const columnWidth = widthOf(count)
      if (columnWidth < size * 11) break
      const groups = rowsAt(size, columnWidth)
      if (columnsWithin(groups, height).length > count) continue
      // even out the columns: the lowest limit that still needs no more of them
      let [low, high] = [groups.flat().reduce((a, row) => Math.max(a, row.height), 0), height]
      for (let i = 0; i < 12; i++) {
        const middle = (low + high) / 2
        if (columnsWithin(groups, middle).length > count) low = middle
        else high = middle
      }
      return place(columnsWithin(groups, high), size, columnWidth)
    }
  }
  if (options.columnPerDisc) return trackList(discs, x, y, width, height, { ...options, columnPerDisc: false })
  // Far too many even for the smallest type: print what fits, and say how many are missing.
  const groups = rowsAt(min, widthOf(maxColumns)).map((rows) => rows.map((row) => row.lines.length > 1 ? { ...row, lines: [clip(row.lines.join(' '), min, widthOf(maxColumns) - min * 4.8, face)], height: min * 1.56 } : row))
  const columns = columnsWithin(groups, height)
  const shown = columns.slice(0, maxColumns)
  const missing = columns.slice(maxColumns).flat().filter((row) => row.no).length
  if (missing) {
    const last = shown[shown.length - 1]
    const dropped = last.pop()
    last.push({ lines: [`+ ${missing + (dropped?.no ? 1 : 0)}`], height: min * 1.56 })
  }
  return place(shown, min, widthOf(maxColumns))
}
