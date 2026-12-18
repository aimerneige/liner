// The "washi" print style: the traditional patterned papers of Japanese book
// covers, with a pasted title slip and a red seal. A title in Japanese or Chinese
// stands upright on its slip; one in Latin letters gets a slip lying across.
import { getCaseType } from './album'
import { getDiscCountLabel, getDiscFormatShort, LABEL_INNER_MM, LABEL_OUTER_MM } from './disc'
import { blend, luminance } from './motifs'
import { against, backSize, baseColor, copyright, discIndex, discsOf, facts, frontSize, insideArea, listWithin, moved, sheet, solid, stripSize, type Details, type PrintStyle } from './prints'
import { seedOf } from './coverScreen'
import type { AlbumDisc, ArtworkPattern } from './types'
import { block, clip, fit, isWide, joinMeta, SERIF, text, textWidth, vertical, type TrackList } from './typeset'

export const artworkPatterns = ['seigaiha', 'asanoha', 'shippo', 'yagasuri', 'ichimatsu', 'kikko'] as const satisfies readonly ArtworkPattern[]

const MINCHO = `Hiragino Mincho ProN,Yu Mincho,Noto Serif CJK JP,Noto Serif JP,Songti SC,${SERIF}`
const serif = { font: MINCHO }

interface Press { ground: string; line: string; slip: string; key: string; seal: string; pattern: ArtworkPattern; upright: boolean }

/** Titles mostly in full-width characters are set upright, as long as they fit one column. */
export function isUpright(title: string): boolean {
  const letters = title.match(/\p{L}/gu) ?? []
  return Array.from(title).length <= 30 && letters.filter(isWide).length > letters.length / 2
}

function press(album: Details): Press {
  const ground = baseColor(album)
  const slip = blend('#f8f2e4', ground, 0.03)
  return {
    ground, slip,
    line: luminance(ground) > 0.4 ? blend(ground, '#000000', 0.24) : blend(ground, '#fff6e0', 0.3),
    key: against(blend(ground, '#1c1a18', 0.6), slip, 9),
    seal: '#b5372b',
    pattern: artworkPatterns.find((id) => id === album.artworkPattern) ?? artworkPatterns[(seedOf(album.title + '\n' + album.artist) >>> 5) % artworkPatterns.length],
    upright: isUpright(album.title),
  }
}

const f = (value: number) => Math.round(value * 100) / 100

/** One repeat of a pattern on its ground; `s` is its size in sheet units. */
function tile(pattern: ArtworkPattern, s: number, ground: string, line: string): { width: number; height: number; body: string } {
  const strokes = (width: number, body: string) => `<g fill="none" stroke="${line}" stroke-width="${f(width)}" stroke-linejoin="round">${body}</g>`
  if (pattern === 'seigaiha') {
    // scales, every row over the one above it
    const r = s * 0.62
    const scale = (x: number, y: number) => [1, 0.74, 0.48, 0.22].map((share) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * share - s * 0.02)}"/>`).join('')
    const rows = Array.from({ length: 7 }, (_, i) => i - 1).map((k) => (k % 2 ? [0, 2 * r] : [-r, r, 3 * r]).map((x) => scale(x, k * r / 2)).join('')).join('')
    return { width: 2 * r, height: r, body: `<g fill="${ground}" stroke="${line}" stroke-width="${f(s * 0.045)}">${rows}</g>` }
  }
  if (pattern === 'shippo') {
    const r = s * 0.6
    return { width: 2 * r, height: 2 * r, body: strokes(s * 0.045, [[0, 0], [2, 0], [0, 2], [2, 2], [1, 1]].map(([x, y]) => `<circle cx="${f(x * r)}" cy="${f(y * r)}" r="${f(r)}"/>`).join(''))
      + `<g fill="${line}">${[[1, 0], [0, 1], [2, 1], [1, 2]].map(([x, y]) => `<circle cx="${f(x * r)}" cy="${f(y * r)}" r="${f(s * 0.07)}"/>`).join('')}</g>` }
  }
  if (pattern === 'ichimatsu') {
    const a = s * 0.62
    return { width: 2 * a, height: 2 * a, body: `<path fill="${line}" d="M0 0h${f(a)}v${f(a)}H0ZM${f(a)} ${f(a)}h${f(a)}v${f(a)}h${f(-a)}Z"/>` }
  }
  if (pattern === 'yagasuri') {
    // feathers in columns, every second one turned and the other colour first
    const [w, h] = [s * 0.62, s * 2]
    const feather = (x: number, y: number, dir: number) => `M${f(x)} ${f(y)}L${f(x + w / 2)} ${f(y + dir * w * 0.62)}L${f(x + w)} ${f(y)}V${f(y + h / 2)}L${f(x + w / 2)} ${f(y + h / 2 + dir * w * 0.62)}L${f(x)} ${f(y + h / 2)}Z`
    return { width: 2 * w, height: h, body: `<path fill="${line}" d="${[-1, 0, 1].map((k) => feather(0, k * h, 1) + feather(w, (k + 0.5) * h, -1)).join('')}"/><path d="M${f(w / 2)} 0V${f(h)}M${f(w * 1.5)} 0V${f(h)}M0 0V${f(h)}M${f(w)} 0V${f(h)}M${f(2 * w)} 0V${f(h)}" stroke="${ground}" stroke-width="${f(s * 0.045)}"/>` }
  }
  if (pattern === 'kikko') {
    const a = s * 0.56
    const w = Math.sqrt(3) * a
    const hexagon = (x: number, y: number, r: number) => 'M' + Array.from({ length: 6 }, (_, i) => `${f(x + r * Math.sin(i * Math.PI / 3))} ${f(y + r * Math.cos(i * Math.PI / 3))}`).join('L') + 'Z'
    const at = [[0, 0], [w, 0], [w / 2, 1.5 * a], [0, 3 * a], [w, 3 * a]]
    return { width: w, height: 3 * a, body: strokes(s * 0.05, `<path d="${at.map(([x, y]) => hexagon(x, y, a)).join('')}"/>`) + strokes(s * 0.03, `<path d="${at.map(([x, y]) => hexagon(x, y, a * 0.68)).join('')}"/>`) + `<g fill="${line}">${at.map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(a * 0.16)}"/>`).join('')}</g>` }
  }
  // hemp leaves: equilateral triangles, each divided from its middle
  const l = s * 1.15
  const h = l * Math.sqrt(3) / 2
  const triangles: [number, number][][] = []
  for (const [row, shift] of [[0, 0], [1, l / 2]] as const) {
    for (const i of [-1, 0, 1]) {
      const x = i * l + shift
      const [y, next] = [row * h, (row + 1) * h]
      triangles.push([[x, y], [x + l, y], [x + l / 2, next]], [[x + l, y], [x + l / 2, next], [x + l * 1.5, next]])
    }
  }
  const d = triangles.map((points) => {
    const [cx, cy] = [0, 1].map((i) => (points[0][i] + points[1][i] + points[2][i]) / 3)
    return `M${points.map((point) => point.map(f).join(' ')).join('L')}Z` + points.map(([x, y]) => `M${f(cx)} ${f(cy)}L${f(x)} ${f(y)}`).join('')
  }).join('')
  return { width: l, height: 2 * h, body: strokes(s * 0.038, `<path d="${d}"/>`) }
}

/** A sheet of patterned paper; `pale` is for papers type has to share. */
function paper(p: Press, x: number, y: number, width: number, height: number, { size = 88, pale = false, at = [0, 0] as [number, number], turn = 0 } = {}): string {
  const [ground, line] = pale ? [blend(p.slip, p.ground, 0.1), against(blend(p.slip, p.ground, 0.26), p.slip, 1.35)] : [p.ground, p.line]
  const repeat = tile(p.pattern, size, ground, line)
  const id = `paper-${Math.round(x)}-${Math.round(y)}`
  return `<pattern id="${id}" data-pattern="${p.pattern}" patternUnits="userSpaceOnUse" x="${f(at[0])}" y="${f(at[1])}" width="${f(repeat.width)}" height="${f(repeat.height)}"${turn ? ` patternTransform="rotate(${turn})"` : ''}>${solid(0, 0, f(repeat.width), f(repeat.height), ground)}${repeat.body}</pattern>
    ${solid(x, y, width, height, ground)}<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="url(#${id})"/>`
}

/** Pasted paper with a double border. */
const pasted = (p: Press, x: number, y: number, width: number, height: number, inset = 12) =>
  `${solid(f(x), f(y), f(width), f(height), p.slip)}<rect x="${f(x + inset)}" y="${f(y + inset)}" width="${f(width - inset * 2)}" height="${f(height - inset * 2)}" fill="none" stroke="${p.key}" stroke-width="3"/><rect x="${f(x + inset + 7)}" y="${f(y + inset + 7)}" width="${f(width - inset * 2 - 14)}" height="${f(height - inset * 2 - 14)}" fill="none" stroke="${p.key}" stroke-width="1.2"/>`

/** The seal: one character, cut out of red. */
function seal(p: Press, album: Details, x: number, y: number, size: number, character = Array.from(album.artist.trim())[0] ?? '印'): string {
  return `<rect x="${f(x)}" y="${f(y)}" width="${size}" height="${size}" rx="${f(size * 0.1)}" fill="${p.seal}"/><rect x="${f(x + size * 0.09)}" y="${f(y + size * 0.09)}" width="${f(size * 0.82)}" height="${f(size * 0.82)}" rx="${f(size * 0.05)}" fill="none" stroke="${p.slip}" stroke-width="${f(size * 0.035)}"/>
    ${text(character.toUpperCase(), x + size / 2, y + size * 0.72, size * 0.62, { ...serif, anchor: 'middle', bold: true, fill: p.slip })}`
}

/** Upright slip with the title, and the artist at its foot where there is room. */
function uprightSlip(p: Press, album: Details, x: number, y: number, width: number, height: number, artist = true): string {
  const inner = height - 90
  const both = artist && width > 130
  const size = width * (both ? 0.42 : 0.5)
  return `${pasted(p, x, y, width, height)}
    ${vertical(album.title, x + width * (both ? 0.6 : 0.5), y + 48, inner, { max: size, min: size * 0.34, align: 'start', fill: p.key, font: MINCHO })}
    ${both ? vertical(album.artist, x + width * 0.23, y + height - 42, inner * 0.7, { max: width * 0.15, min: Math.min(18, width * 0.15), align: 'end', fill: p.key, font: MINCHO }) : ''}`
}

/** A slip lying across, as wide as its title needs; centred on cx unless it is told where to begin. */
function acrossSlip(p: Press, album: Details, cx: number, y: number, maxWidth: number, height: number, { left, artist = true, max = height * 0.36 }: { left?: number; artist?: boolean; max?: number } = {}): string {
  const one = fit(album.title, maxWidth - 120, { max, min: max * 0.62 })
  const title = one.lines[0]?.endsWith('…') ? fit(album.title, maxWidth - 120, { max: Math.min(max, (height - 84 - (artist ? height * 0.23 : 0)) / 2.2), min: max * 0.3, lines: 2 }) : one
  const under = artist ? clip(album.artist, height * 0.15, maxWidth - 120) : ''
  const width = Math.min(maxWidth, Math.max(height * 1.6, ...title.lines.map((line) => textWidth(line, title.size) + 130), textWidth(under, height * 0.15) + 130))
  const x = left ?? cx - width / 2
  const tall = title.lines.length * title.size * 1.1 + (under ? height * 0.23 : 0)
  return `${pasted(p, x, y, width, height)}
    ${block(title, x + width / 2, y + (height - tall) / 2 + title.size * 0.88, { ...serif, anchor: 'middle', fill: p.key }, 1.1)}
    ${under ? text(under, x + width / 2, y + (height + tall) / 2 - height * 0.04, height * 0.15, { ...serif, anchor: 'middle', fill: p.key }) : ''}`
}

const numerals = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function back(album: Details, p: Press): string {
  const type = getCaseType(album)
  const [width, height] = backSize(album)
  const discs = discsOf(album)
  const mark = `data-cd-back="washi" data-case="${type}"`
  const many = discs.reduce((sum, disc) => sum + disc.tracks.length, 0) > 30
  const list = (wide: number, heights: number[], maxColumns = 3) => listWithin(discs, wide, heights, {
    max: 29, min: 14, maxColumns: discs.length > 3 ? 4 : maxColumns, maxColumnWidth: wide < 1100 ? wide : 620, gap: 44, font: MINCHO, fill: p.key, accent: p.seal, columnPerDisc: discs.length > 1 && discs.length <= 4,
    heading: (disc, i) => `${numerals[i] ?? i + 1}　${disc.title?.trim() || getDiscFormatShort(disc)}`,
  }, 24)
  // a single column stands in the middle of its paper
  const middle = (set: TrackList, x: number, wide: number) => (set.columns === 1 ? x + (wide - set.width) / 2 : x)
  const foot = (x: number, right: number, y: number) => text(clip(facts(album), 22, right - x - 80), x, y, 22, { ...serif, fill: p.key }) + seal(p, album, right - 60, y - 44, 60)

  if (type === 'digipak') {
    // patterned board all round, one large sheet pasted on it
    const [x, y] = [92, 84]
    const [w, h] = [width - x * 2, height - y * 2]
    const title = fit(album.title, w - 140, { max: 74, min: 36, lines: 2 })
    const top = y + 62 + title.lines.length * title.size * 1.1
    const set = list(w - 140, [h - (top - y) - 250 + 90])
    return sheet(album, 'washi', mark, width, height, `${paper(p, 0, 0, width, height, { size: 100 })}${pasted(p, x, y, w, h, 16)}
      ${block(title, x + 68, y + 56 + title.size * 0.8, { ...serif, fill: p.key }, 1.1)}${text(clip(album.artist, 32, w - 140), x + 70, top + 36, 32, { ...serif, fill: p.key })}
      <path d="M${x + 70} ${top + 64}H${x + w - 70}" stroke="${p.key}" stroke-width="2"/>${moved(set, middle(set, x + 70, w - 140), top + 92)}${foot(x + 70, x + w - 62, y + h - 58)}`)
  }

  // The title stands on a band at the right, where such a book opens, or lies on one at the top.
  if (p.upright && type !== 'sleeve') {
    const band = type === 'slim' ? 560 : many ? 250 : 340
    const slip = Math.min(190, band - 90)
    const measure = width - band - 64 - 50
    const set = list(measure, [height - 260], type === 'slim' ? 2 : 3)
    return sheet(album, 'washi', mark, width, height, `${solid(0, 0, width, height, p.slip)}${paper(p, width - band, 0, band, height)}<path d="M${width - band} 0V${height}" stroke="${p.key}" stroke-width="3"/>
      ${uprightSlip(p, album, width - band / 2 - slip / 2, 90, slip, height - 180, false)}
      ${block(fit(album.artist, measure, { max: 44, min: 24, lines: 1 }), 64, 98, { ...serif, fill: p.key })}<path d="M64 128H${64 + measure}" stroke="${p.key}" stroke-width="2"/>
      ${moved(set, 64, 158)}${foot(64, 64 + measure, height - 56)}`)
  }
  const tight = many ? 210 : type === 'sleeve' ? 470 : type === 'slim' ? 520 : 330
  const set = list(width - 128, [height - tight - 210])
  return sheet(album, 'washi', mark, width, height, `${solid(0, 0, width, height, p.slip)}${paper(p, 0, 0, width, tight)}<path d="M0 ${tight}H${width}" stroke="${p.key}" stroke-width="3"/>
    ${acrossSlip(p, album, width / 2, tight / 2 - Math.min(tight - 50, 230) / 2, width - 160, Math.min(tight - 50, 230))}
    ${moved(set, middle(set, 64, width - 128), tight + 56)}${foot(64, width - 64, height - 56)}`)
}

function front(album: Details, p: Press): string {
  const [width, height] = frontSize(album)
  return sheet(album, 'washi', 'data-cd-cover="washi"', width, height, `${paper(p, 0, 0, width, height, { size: 120 })}
    ${p.upright ? uprightSlip(p, album, 90, 90, 230, 800) : acrossSlip(p, album, width / 2, height * 0.38, width - 200, 290)}
    ${p.upright ? seal(p, album, 165, 920, 80) : seal(p, album, width / 2 - 40, height * 0.38 + 320, 80)}`)
}

function inner(album: Details, p: Press, side: 'booklet' | 'back'): string {
  const type = getCaseType(album)
  const { width, height, left, top, disc: [cx, cy] } = insideArea(album, side)
  const mark = `data-cd-inside="${side}" data-case="${type}"`
  if (side === 'back') {
    const plastic = type === 'jewel' || type === 'slim' || type === 'fatbox'
    const reach = cx - Math.sqrt(606 ** 2 - (cy - 76) ** 2) - 40
    const line = clip(copyright(album), 18, reach - 40)
    // the paper of the lid runs on; a plain round where the disc lies
    return sheet(album, 'washi', mark, width, height, `${paper(p, 0, 0, width, height, { size: 100, at: [-left, -top] })}
      <circle cx="${cx}" cy="${cy}" r="560" fill="${p.ground}"/><circle cx="${cx}" cy="${cy}" r="536" fill="none" stroke="${p.line}" stroke-width="5"/>
      ${plastic ? `${pasted(p, 20, 150, 84, height - 300, 9)}${vertical(joinMeta(album.title, album.artist), 62, height / 2, height - 380, { max: 34, min: 18, font: MINCHO, fill: p.key })}`
        : reach > 180 ? `${solid(24, 30, textWidth(line, 18) + 36, 44, p.slip)}${text(line, 42, 59, 18, { ...serif, fill: p.key })}` : ''}`)
  }
  const tall = 210
  const y = type === 'digipak' ? 60 : height - tall - 70
  return sheet(album, 'washi', mark, width, height, `${paper(p, 0, 0, width, height, { size: 100, pale: true, at: [-left, -top] })}
    ${acrossSlip(p, album, 0, y, width - 300, tall, { left: 70 })}${seal(p, album, width - 150, y + tall - 80, 80)}`)
}

function label(album: Details, p: Press, disc: AlbumDisc): string {
  const discs = album.discs ?? []
  const index = discIndex(album, disc)
  const [outer, hole] = [LABEL_OUTER_MM * 5, LABEL_INNER_MM * 5]
  const upper = getCaseType(album) === 'sleeve'
  const number = discs.length > 1 ? numerals[index] ?? String(index + 1) : undefined
  // the papers of a set take turns
  const own = { ...p, ...(index % 2 ? { ground: p.line, line: p.ground } : {}) }
  const upright = p.upright && !upper
  const note = disc.title?.trim() || joinMeta(album.year, album.genre)
  return sheet(album, 'washi', 'data-cd-disc="washi"', 1200, 1200, `<defs><mask id="disc-print"><circle cx="600" cy="600" r="${outer}" fill="white"/><circle cx="600" cy="600" r="${hole}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">${paper(own, 0, 0, 1200, 1200, { size: 92 })}
      ${upright ? `${uprightSlip(p, album, 790, 250, 160, 700, true)}${seal(p, album, 262, 560, 80, number)}`
        : `${acrossSlip(p, album, 600, 170, 760, 230)}${seal(p, album, 218, 560, 80, number)}`}
      ${upright || upper || !note ? '' : `${solid(600 - textWidth(clip(note, 26, 560), 26) / 2 - 24, 890, textWidth(clip(note, 26, 560), 26) + 48, 54, p.slip)}${text(clip(note, 26, 560), 600, 926, 26, { ...serif, anchor: 'middle', fill: p.key })}`}
      <circle cx="600" cy="600" r="${hole + 24}" fill="none" stroke="${p.slip}" stroke-width="48"/>
      <circle cx="600" cy="600" r="${outer - 5}" fill="none" stroke="${p.slip}" stroke-width="10"/>
    </g>`)
}

function obi(album: Details, p: Press): string {
  const { rear, depth, front: face, height, width } = stripSize(album)
  const slip = (x: number, wide: number, value: string, second: string, share = 0.72) => {
    const across = Math.max(wide * share, Math.min(wide - 8, 40))
    const [left, tall] = [x + (wide - across) / 2, height - 130]
    const both = second && across > 130
    const size = Math.min(92, across * (both ? 0.4 : 0.56))
    return `${across > 60 ? pasted(p, left, 60, across, tall, Math.min(12, across * 0.08)) : solid(f(left), 60, f(across), tall, p.slip)}
      ${vertical(value, left + across * (both ? 0.62 : 0.5), 110, tall - 100, { max: size, min: size * 0.34, align: 'start', fill: p.key, font: MINCHO })}
      ${both ? vertical(second, left + across * 0.24, 60 + tall - 50, tall * 0.7, { max: Math.min(38, across * 0.16), min: Math.min(17, across * 0.16), align: 'end', fill: p.key, font: MINCHO }) : ''}`
  }
  return sheet(album, 'washi', 'data-cd-obi="washi"', width, height, `${paper(p, 0, 0, width, height, { size: 74 })}
    <g data-obi-panel="back">${slip(0, rear, album.artist, joinMeta(album.year, getDiscCountLabel(album.discs ?? []), album.genre), 0.6)}</g>
    <g data-obi-panel="spine">${solid(rear, 0, f(depth), height, p.ground)}${slip(rear, depth, joinMeta(album.title, album.artist), '', 0.74)}</g>
    <g data-obi-panel="front">${slip(rear + depth, face, album.title, joinMeta(album.artist, album.obiText))}</g>`)
}

export const washiPrints: PrintStyle = (album) => {
  const p = press(album)
  return {
    front: () => front(album, p),
    back: () => back(album, p),
    inner: (side) => inner(album, p, side),
    disc: (disc) => label(album, p, disc),
    obi: () => obi(album, p),
    spine: {
      color: p.slip, ink: p.key,
      ground: (width, height) => `${paper(p, 0, 0, width, height, { size: Math.min(80, width * 0.9) })}${solid(f(width * 0.12), f(height * 0.05), f(width * 0.76), f(height * 0.9), p.slip)}`,
    },
  }
}
