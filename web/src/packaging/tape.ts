// The "tape" print style: the track sheet kept in the box of a master tape. Buff
// paper, forms ruled in one ink, everything filled in on a typewriter, a rubber
// stamp, and the reel itself on the card around the disc.
import { getCaseType } from './album'
import { DISC_FORMAT_MARK, getDiscCountLabel, getDiscFormat, getDiscFormatShort, LABEL_INNER_MM, LABEL_OUTER_MM } from './disc'
import { blend, readableOn } from './motifs'
import { against, backSize, baseColor, channels, copyright, discIndex, discsOf, frontSize, insideArea, playingTime, sheet, solid, stripSize, type Details, type PrintStyle } from './prints'
import type { AlbumDisc } from './types'
import { block, clip, fit, joinMeta, MONO, text, textWidth, trackList, vertical } from './typeset'

interface Press { paper: string; form: string; type: string; stamp: string; board: string; light: string }

function press(album: Details): Press {
  const base = baseColor(album)
  const paper = blend('#f3ecda', base, 0.05)
  const form = against(base, paper, 5)
  const [r, g, b] = channels(form)
  // red, unless the form itself is
  const stamp = r > g + 40 && r > b + 30 ? '#2d4c86' : '#b23a2e'
  return { paper, form, type: '#2b2725', stamp, board: form, light: paper }
}

const mono = { font: MONO }
const rule = (d: string, color: string, width = 2.5) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`

/** A box of the form: what belongs there in small print, and what was typed. */
function cell(p: Press, x: number, y: number, width: number, height: number, label: string, value: string, { max = 34, lines = 1 } = {}): string {
  // one line as large as it can be; more lines only as tall as leaves the small print clear
  const one = fit(value, width - 32, { max, min: max * 0.62, mono: true })
  const set = lines === 1 ? fit(value, width - 32, { max, min: max * 0.5, mono: true })
    : one.lines[0]?.endsWith('…') ? fit(value, width - 32, { max: Math.min(max, (height - 48) / lines / 1.1), min: max * 0.36, lines, mono: true }) : one
  const foot = y + height - 20
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="none" stroke="${p.form}" stroke-width="2.5"/>
    ${text(clip(label, 17, width - 24), x + 14, y + 25, 17, { fill: p.form })}
    ${block(set, x + 16, foot - (set.lines.length - 1) * set.size * 1.1, { ...mono, fill: p.type }, 1.1)}`
}

/** Boxes side by side; `share` is their part of the width. Empty ones are still on the form. */
function cells(p: Press, x: number, y: number, width: number, height: number, items: [label: string, value: string, share: number][], max?: number): string {
  const total = items.reduce((sum, [, , share]) => sum + share, 0)
  let at = x
  return items.map(([label, value, share]) => {
    const wide = width * share / total
    const drawn = cell(p, Math.round(at), y, Math.round(wide), height, label, value, { max })
    at += wide
    return drawn
  }).join('')
}

function stamp(p: Press, value: string, x: number, y: number, size: number, angle = -6): string {
  const width = textWidth(value, size, true) + size * 1.1 + value.length * size * 0.08
  return `<g transform="translate(${x} ${y}) rotate(${angle})" opacity=".82"><rect x="${-width / 2}" y="${-size * 0.95}" width="${width}" height="${size * 1.9}" rx="${size * 0.22}" fill="none" stroke="${p.stamp}" stroke-width="${size * 0.13}"/>${text(value, 0, size * 0.36, size, { anchor: 'middle', bold: true, fill: p.stamp, spacing: size * 0.06 })}</g>`
}

/** A tape reel with three windows; `tape` is the radius the tape reaches. */
function reel(cx: number, cy: number, radius: number, ink: string, { tape = 0, turn = 0, ticks = false, weight = 4 } = {}): string {
  const at = (r: number, degrees: number) => {
    const angle = (degrees + turn - 90) * Math.PI / 180
    return `${(cx + Math.cos(angle) * r).toFixed(1)} ${(cy + Math.sin(angle) * r).toFixed(1)}`
  }
  const [from, to] = [radius * 0.36, radius * 0.84]
  const windows = [0, 120, 240].map((a) => `M${at(from, a + 24)}A${from} ${from} 0 0 1 ${at(from, a + 96)}L${at(to, a + 106)}A${to} ${to} 0 0 0 ${at(to, a + 14)}Z`).join('')
  const marks = ticks ? Array.from({ length: 72 }, (_, i) => `M${at(radius * 1.03, i * 5)}L${at(radius * (i % 6 ? 1.055 : 1.085), i * 5)}`).join('') : ''
  return `<g fill="none" stroke="${ink}" stroke-width="${weight}" stroke-linejoin="round">${tape ? `<circle cx="${cx}" cy="${cy}" r="${(radius * 0.3 + tape) / 2}" stroke-width="${tape - radius * 0.3}" opacity=".2"/>` : ''}
    <circle cx="${cx}" cy="${cy}" r="${radius}"/><circle cx="${cx}" cy="${cy}" r="${radius * 0.95}" opacity=".5"/><path d="${windows}"/><circle cx="${cx}" cy="${cy}" r="${radius * 0.2}"/><circle cx="${cx}" cy="${cy}" r="${radius * 0.07}" fill="${ink}"/>${marks ? `<path d="${marks}"/>` : ''}</g>`
}

/** Two reels and the tape between them, past the heads. */
function deck(p: Press, width: number, y: number, radius: number): string {
  const [a, b] = [width / 2 - radius * 1.16, width / 2 + radius * 1.16]
  const foot = y + radius * 1.34
  return `${reel(a, y, radius, p.light, { tape: radius * 0.9, turn: 18 })}${reel(b, y, radius, p.light, { tape: radius * 0.5, turn: 51 })}
    <path d="M${a - radius * 0.9} ${y}L${a - radius * 0.62} ${foot}H${b + radius * 0.62}L${b + radius * 0.5} ${y}" fill="none" stroke="${p.light}" stroke-width="4"/>
    <circle cx="${a - radius * 0.62}" cy="${foot}" r="${radius * 0.07}" fill="${p.light}"/><circle cx="${b + radius * 0.62}" cy="${foot}" r="${radius * 0.07}" fill="${p.light}"/>
    ${[-1, 0, 1].map((i) => `<rect x="${width / 2 + i * radius * 0.3 - radius * 0.1}" y="${foot - radius * 0.07}" width="${radius * 0.2}" height="${radius * 0.2}" fill="${p.board}" stroke="${p.light}" stroke-width="4"/>`).join('')}`
}

const yearOf = (album: Details) => (album.year ? String(album.year) : '')
const markOf = (disc: AlbumDisc) => DISC_FORMAT_MARK[getDiscFormat(disc)].split(' · ')[0]

function head(p: Press, x: number, y: number, width: number, height: number, right: string): string {
  const size = height * 0.42
  return `${solid(x, y, width, height, p.form)}${text('TRACK SHEET', x + 18, y + height * 0.65, size, { bold: true, fill: p.light, spacing: size * 0.12 })}
    ${width > 700 ? text(right, x + width - 18, y + height * 0.65, size * 0.8, { anchor: 'end', fill: p.light }) : ''}`
}

/** The ruled list with its own head line; it takes whatever is left of the form. */
function listing(p: Press, discs: AlbumDisc[], x: number, y: number, width: number, height: number): string {
  const gap = 34
  const list = trackList(discs, x + 16, y + 50, width - 32, height - 62, {
    max: 31, min: 14, maxColumns: discs.length > 3 ? 4 : 3, gap, font: MONO, fill: p.type, accent: p.form, padded: true, rules: blend(p.form, p.paper, 0.62),
    columnPerDisc: discs.length > 1 && discs.length <= 4, heading: (disc, i) => `REEL ${i + 1} · ${disc.title?.trim() || getDiscFormatShort(disc)}`,
  })
  const column = list.columns ? (list.width - gap * (list.columns - 1)) / list.columns : 0
  const heads = Array.from({ length: list.columns }, (_, i) => {
    const left = x + 16 + i * (column + gap)
    return text('NO.', left, y + 25, 16, { fill: p.form }) + text('TITLE', left + list.size * 1.9 + (list.size < 18 ? 14 : 0), y + 25, 16, { fill: p.form })
      + text('TIME', left + column, y + 25, 16, { anchor: 'end', fill: p.form }) + (i ? rule(`M${left - gap / 2} ${y}V${y + height}`, p.form) : '')
  }).join('')
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="none" stroke="${p.form}" stroke-width="2.5"/>${rule(`M${x} ${y + 36}h${width}`, p.form)}${heads}${list.svg}`
}

/** The whole form: title and data across the top, the list below. */
function form(album: Details, p: Press, x: number, y: number, width: number, height: number, titled = true): string {
  const discs = discsOf(album)
  const top = y + 58
  const titleHeight = titled ? 128 : 0
  const row = top + titleHeight
  return `${head(p, x, y, width, 58, DISC_FORMAT_MARK[getDiscFormat(discs[0])])}
    ${titled ? cell(p, x, top, width, titleHeight, 'TITLE', album.title, { max: 58, lines: 2 }) : ''}
    ${cells(p, x, row, width, 84, [['ARTIST', album.artist, 46], ['DATE', yearOf(album), 12], ['STYLE', album.genre, 22], ['TOTAL TIME', playingTime(discs), 20]], 31)}
    ${listing(p, discs, x, row + 84, width, height - (row + 84 - y))}`
}

function back(album: Details, p: Press): string {
  const type = getCaseType(album)
  const [width, height] = backSize(album)
  const mark = `data-cd-back="tape" data-case="${type}"`
  const discs = discsOf(album)
  const edge = 46
  const sign = stamp(p, 'STEREO', 0, 0, 30)

  if (type === 'slim') {
    // a single has room for a stub beside its list
    const stub = 430
    const boxes: [string, string, number, number?][] = [['TITLE', album.title, 350, 54], ['ARTIST', album.artist, 190, 36], ['DATE', yearOf(album), 100], ['STYLE', album.genre, 100], ['TOTAL TIME', playingTime(discs), 100]]
    let y = edge + 58
    const drawn = boxes.map(([label, value, tall, max]) => {
      const box = cell(p, edge, y, stub, tall, label, value, { max: max ?? 32, lines: tall > 150 ? (tall > 300 ? 5 : 3) : 1 })
      y += tall
      return box
    }).join('')
    return sheet(album, 'tape', mark, width, height, `${solid(0, 0, width, height, p.paper)}${head(p, edge, edge, width - edge * 2, 58, DISC_FORMAT_MARK[getDiscFormat(discs[0])])}
      ${drawn}<rect x="${edge}" y="${y}" width="${stub}" height="${height - edge - y}" fill="none" stroke="${p.form}" stroke-width="2.5"/>
      <g transform="translate(${edge + stub / 2} ${(y + height - edge) / 2})">${sign}</g>
      ${listing(p, discs, edge + stub, edge + 58, width - edge * 2 - stub, height - edge * 2 - 58)}`)
  }

  if (type === 'digipak') {
    // a label pasted on the board, the reel showing beside it
    const [x, y] = [64, 64]
    return sheet(album, 'tape', mark, width, height, `${solid(0, 0, width, height, p.board)}
      ${reel(width - 60, 130, 420, blend(p.board, p.light, 0.5), { turn: 20 })}
      <rect x="${x}" y="${y}" width="${width - 2 * x}" height="${height - 2 * y}" rx="18" fill="${p.paper}"/>
      ${form(album, p, x + 34, y + 34, width - 2 * x - 68, height - 2 * y - 68)}`)
  }

  if (type === 'sleeve') {
    // the lid of the tape box: deck on the board, form below
    const top = discs.reduce((sum, disc) => sum + disc.tracks.length, 0) > 24 ? 250 : 400
    const title = fit(album.title, 1060, { max: 78, min: 34, lines: 2, mono: true })
    const radius = (top - 60) * 0.42
    return sheet(album, 'tape', mark, width, height, `${solid(0, 0, width, height, p.board)}
      ${top > 300 ? deck(p, width, 40 + radius, radius) : ''}
      <rect x="40" y="${top - (top > 300 ? 10 : 210)}" width="${width - 80}" height="${height - top - 30 + (top > 300 ? 0 : 200)}" rx="16" fill="${p.paper}"/>
      ${block(title, 72, top + (top > 300 ? 70 : -110) + (title.lines.length > 1 ? 0 : 20), { ...mono, bold: true, fill: p.type }, 1.1)}
      ${form(album, p, 68, top + (top > 300 ? 170 : -10), width - 136, height - top - (top > 300 ? 240 : 60), false)}`)
  }

  return sheet(album, 'tape', mark, width, height, `${solid(0, 0, width, height, p.paper)}${form(album, p, edge, edge, width - edge * 2, height - edge * 2)}`)
}

function front(album: Details, p: Press): string {
  const [width, height] = frontSize(album)
  const radius = width * 0.205
  const top = height - 420
  return sheet(album, 'tape', 'data-cd-cover="tape"', width, height, `${solid(0, 0, width, height, p.board)}
    ${deck(p, width, 110 + radius, radius)}
    <rect x="60" y="${top}" width="${width - 120}" height="350" rx="16" fill="${p.paper}"/>
    ${cell(p, 90, top + 30, width - 180, 180, 'TITLE', album.title, { max: 84, lines: 2 })}
    ${cells(p, 90, top + 210, width - 180, 110, [['ARTIST', album.artist, 58], ['DATE', yearOf(album), 16], ['STYLE', album.genre, 26]], 40)}
    ${stamp(p, 'STEREO', width - 210, top + 78, 34)}`)
}

function inner(album: Details, p: Press, side: 'booklet' | 'back'): string {
  const type = getCaseType(album)
  const { width, height, disc: [cx, cy] } = insideArea(album, side)
  const mark = `data-cd-inside="${side}" data-case="${type}"`
  if (side === 'back') {
    // the disc lies where the tape would, on a reel a little larger than itself
    const strip = type === 'jewel' || type === 'slim' || type === 'fatbox' ? 118 : 0
    const line = joinMeta(album.artist, album.title)
    const reach = cx - Math.sqrt(632 ** 2 - (cy - 60) ** 2) - 40
    return sheet(album, 'tape', mark, width, height, `${solid(0, 0, width, height, p.board)}
      ${reel(cx, cy, 625, blend(p.board, p.light, 0.75), { ticks: true, turn: 30, weight: 5 })}
      ${strip ? `${solid(0, 0, strip, height, p.paper)}${rule(`M${strip - 12} 0V${height}`, p.form)}${vertical(line, (strip - 12) / 2, height / 2, height - 120, { max: 30, min: 18, font: MONO, fill: p.type })}`
        : text(clip(copyright(album), 18, reach, 'mono'), 30, 44, 18, { ...mono, fill: p.light })}`)
  }
  // a page for notes; the lower half of a digipak's card stands in a pocket
  const edge = 60
  const lines: string[] = []
  for (let y = 440; y < height - edge - 20; y += 62) lines.push(`M${edge + 24} ${y}H${width - edge - 24}`)
  return sheet(album, 'tape', mark, width, height, `${solid(0, 0, width, height, p.paper)}
    ${head(p, edge, edge, width - edge * 2, 58, '')}
    ${cell(p, edge, edge + 58, width - edge * 2, 130, 'TITLE', album.title, { max: 54, lines: 2 })}
    ${cells(p, edge, edge + 188, width - edge * 2, 88, [['ARTIST', album.artist, 58], ['DATE', yearOf(album), 16], ['STYLE', album.genre, 26]])}
    <rect x="${edge}" y="${edge + 276}" width="${width - edge * 2}" height="${height - edge * 2 - 276}" fill="none" stroke="${p.form}" stroke-width="2.5"/>
    ${text('NOTES', edge + 14, edge + 301, 17, { fill: p.form })}${rule(lines.join(''), blend(p.form, p.paper, 0.62), 1.5)}
    ${type === 'digipak' ? '' : stamp(p, 'STEREO', width - 250, height - 190, 44, -8)}`)
}

/** The paper label of a reel: lines of the form running past the hub. */
function label(album: Details, p: Press, disc: AlbumDisc): string {
  const discs = album.discs ?? []
  const index = discIndex(album, disc)
  const [outer, hole] = [LABEL_OUTER_MM * 5, LABEL_INNER_MM * 5]
  // the pocket of a sleeve hides the lower part
  const upper = getCaseType(album) === 'sleeve'
  const band = [p.form, p.stamp, p.type][index % 3]
  const light = readableOn(band, p.paper)
  const chord = (y: number) => Math.sqrt(Math.max(0, (outer - 34) ** 2 - (y - 600) ** 2))
  const line = (y: number) => `M${600 - chord(y)} ${y}H${600 + chord(y)}`
  const typed = (name: string, value: string, y: number, size: number, lines = 1) => {
    const top = y - size * 1.5
    const width = chord(Math.min(top, y)) * 2 - 60
    const set = fit(value, width, { max: size, min: size * 0.45, lines, mono: true })
    const high = y - 18 - (set.lines.length - 1) * set.size * 1.08
    return `${rule(line(y), band, 2.5)}${text(name, 600 - chord(y) + 8, y + 26, 17, { fill: band })}${block(set, 600, high, { ...mono, anchor: 'middle', fill: p.type }, 1.08)}`
  }
  const box = (x: number, name: string, value: string, anchor: 'start' | 'end') => text(name, x, 566, 18, { anchor, fill: band }) + text(clip(value, 34, 300, 'mono'), x, 616, 34, { ...mono, anchor, fill: p.type })
  const rows = upper
    ? typed('TITLE', album.title, 300, 58, 2) + typed('ARTIST', album.artist, 410, 38)
    : typed('TITLE', album.title, 360, 62, 2) + typed('ARTIST', album.artist, 860, 42) + typed('STYLE', joinMeta(disc.title?.trim(), album.genre), 965, 30)
  return sheet(album, 'tape', 'data-cd-disc="tape"', 1200, 1200, `<defs><mask id="disc-print"><circle cx="600" cy="600" r="${outer}" fill="white"/><circle cx="600" cy="600" r="${hole}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">${solid(0, 0, 1200, 1200, p.paper)}${solid(0, 0, 1200, 148, band)}
      ${text(markOf(disc), 600, 118, 30, { anchor: 'middle', bold: true, fill: light, spacing: 4 })}
      ${rows}
      ${rule(line(500) + line(upper ? 700 : 700), band)}
      <circle cx="600" cy="600" r="172" fill="${p.paper}" stroke="${band}" stroke-width="2.5"/><circle cx="600" cy="600" r="${hole + 22}" fill="none" stroke="${band}" stroke-width="44"/>
      ${box(92, 'REEL', discs.length > 1 ? `${index + 1} / ${discs.length}` : '1', 'start')}${box(1108, playingTime([disc]) ? 'TIME' : 'DATE', playingTime([disc]) || yearOf(album), 'end')}
      <circle cx="600" cy="600" r="${outer - 9}" fill="none" stroke="${band}" stroke-width="18"/>
    </g>`)
}

function obi(album: Details, p: Press): string {
  const { rear, depth, front: face, height, width } = stripSize(album)
  const top = 104
  const foot = height - 250
  const message = album.obiText?.trim() || markOf(discsOf(album)[0])
  const fields = (x: number, wide: number, items: [string, string][]) => items.map(([label, value], i) => wide > 130 ? cell(p, x, foot + i * 84 - (items.length - 3) * 84, wide, 84, label, value, { max: 30 }) : '').join('')
  const panel = (id: string, x: number, wide: number, body: string) => `<g data-obi-panel="${id}">${body}${solid(x, 0, wide, 84, p.form)}</g>`
  const small = fit(message, face - 40, { max: 34, min: 17, lines: 2, bold: true })
  return sheet(album, 'tape', 'data-cd-obi="tape"', width, height, `${solid(0, 0, width, height, p.paper)}
    ${panel('back', 0, rear, `${vertical(album.artist, rear / 2, top + 24, foot - 84 * 2 - top - 40, { max: Math.min(46, rear * 0.4), min: Math.min(20, rear * 0.4), align: 'start', font: MONO, fill: p.type })}
      ${fields(0, rear, [['DATE', yearOf(album)], ['STYLE', album.genre], ['DISCS', getDiscCountLabel(album.discs ?? [])], ['TIME', playingTime(discsOf(album))]])}`)}
    ${panel('spine', rear, depth, `${solid(rear, 0, depth, height, blend(p.paper, p.form, 0.1))}
      ${vertical(album.title, rear + depth / 2, top + 24, height * 0.55, { max: Math.min(62, depth * 0.6), min: Math.min(16, depth * 0.6), align: 'start', bold: true, font: MONO, fill: p.type })}
      ${vertical(album.artist, rear + depth / 2, height - 40, height * 0.24, { max: Math.min(38, depth * 0.44), min: Math.min(14, depth * 0.44), align: 'end', font: MONO, fill: p.form })}`)}
    ${panel('front', rear + depth, face, `${vertical(album.title, rear + depth + face * (face > 160 ? 0.66 : 0.5), top + 24, foot - top - 60, { max: Math.min(92, face * 0.34), min: Math.min(24, face * 0.34), align: 'start', bold: true, font: MONO, fill: p.type })}
      ${face > 160 ? vertical(album.artist, rear + depth + face * 0.22, top + 24, foot - top - 60, { max: Math.min(40, face * 0.14), min: Math.min(18, face * 0.14), align: 'start', font: MONO, fill: p.type }) : ''}
      ${face > 130 ? `${rule(`M${rear + depth} ${foot}h${face}`, p.form)}<g transform="translate(${rear + depth + face / 2} ${foot + 130}) rotate(-7)" opacity=".85"><rect x="${-face / 2 + 22}" y="-62" width="${face - 44}" height="124" rx="10" fill="none" stroke="${p.stamp}" stroke-width="5"/>${block(small, 0, small.lines.length > 1 ? -small.size * 0.2 : small.size * 0.36, { anchor: 'middle', bold: true, fill: p.stamp }, 1.15)}</g>` : ''}`)}
    ${face > 130 ? text('STEREO', rear + depth + face / 2, 56, Math.min(32, face * 0.16), { anchor: 'middle', bold: true, fill: p.light, spacing: Math.min(4, face * 0.02) }) : ''}
    ${rule(`M${rear} 0V${height}M${rear + depth} 0V${height}`, p.form, 2)}`)
}

export const tapePrints: PrintStyle = (album) => {
  const p = press(album)
  return {
    front: () => front(album, p),
    back: () => back(album, p),
    inner: (side) => inner(album, p, side),
    disc: (disc) => label(album, p, disc),
    obi: () => obi(album, p),
    spine: {
      color: p.paper, ink: p.type,
      ground: (width, height) => `${solid(0, 0, width, height, p.paper)}${solid(0, 0, width, height * 0.06, p.form)}${solid(0, height * 0.97, width, height * 0.03, p.form)}${rule(`M${width * 0.12} ${height * 0.06}V${height * 0.97}M${width * 0.88} ${height * 0.06}V${height * 0.97}`, blend(p.form, p.paper, 0.5), 2)}`,
    },
  }
}
