// The "halftone" print style: the album's own cover, screened into dots, lines
// or rings and printed in two spot colours on tinted paper, with sans-serif type
// on a grid. Outsides are ink on paper, insides paper showing through solid ink,
// and the disc is silk-screened straight onto the bare metal.
//
// Layouts follow what is there: the picture takes the room the track list
// leaves. Sheets are drawn at the size they really have, 10 units = 1 mm.
import { getCaseSpec, getCaseType } from './album'
import { coverTone, drawScreen, inventedTone, seedOf, type CoverScreen, type Tone } from './coverScreen'
import { DISC_FORMAT_MARK, getDiscCountLabel, getDiscFormat, getDiscFormatShort, LABEL_INNER_MM, LABEL_OUTER_MM } from './disc'
import { blend, contrast, getArtworkPalette, getPackagingStyle, readableOn, type ArtworkDetails } from './motifs'
import { getObiLayout } from './obi'
import type { Album, AlbumDisc, ArtworkScreen } from './types'
import { block, clip, escapeXml, fit, joinMeta, textRoot, svgUrl, text, textWidth, trackList, vertical, type TrackList, type TrackListOptions } from './typeset'

export const artworkScreens = ['dots', 'lines', 'rings'] as const satisfies readonly ArtworkScreen[]

type Details = ArtworkDetails & Partial<Pick<Album, 'tracks'>>

export interface Inks {
  /** the paper */
  stock: string
  /** text, the darkest */
  key: string
  /** the main colour: pictures and solid areas */
  tone: string
  /** second colour, for marks and the second disc */
  spot: string
}

const HEX = /^#[\da-f]{6}$/i
const channels = (color: string) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16))
const chroma = (color: string) => Math.max(...channels(color)) - Math.min(...channels(color))
const apart = (a: string, b: string) => Math.hypot(...channels(a).map((value, i) => value - channels(b)[i]))

/** Two printable colours and a paper from whatever colours the album has. */
export function spotInks(album: ArtworkDetails, screen?: CoverScreen | null): Inks {
  const base = HEX.test(album.color) ? album.color : '#536f78'
  const { accent } = getPackagingStyle(album)
  const chosen = !!getArtworkPalette(album.artworkPalette, album.coverSwatches)
  // pale album colours make poor ink: take the accent or the text colour then
  const tone = [base, accent, album.ink].find((color) => HEX.test(color) && contrast(color, '#ffffff') >= 2.6) ?? blend(base, '#000000', 0.45)
  const stock = blend('#faf9f6', tone, 0.06)
  let key = tone
  for (let i = 0; i < 12 && contrast(key, stock) < 10; i++) key = blend(key, '#000000', 0.16)
  const second = [...(chosen ? [accent, album.ink, base] : [...(screen?.swatches ?? [])].sort((a, b) => chroma(b) - chroma(a)).concat(accent))]
    .find((color) => HEX.test(color) && apart(color, tone) > 70 && contrast(color, stock) > 1.5)
  return { stock, key, tone, spot: second ?? blend(tone, stock, 0.45) }
}

interface Press extends Inks {
  kind: ArtworkScreen
  /** absent while the cover is still being read: the sheets come without their picture then */
  tones?: Tone
  focus: [number, number]
}

function press(album: ArtworkDetails, screen: CoverScreen | null | undefined): Press {
  const seed = seedOf(album.title + '\n' + album.artist)
  return {
    ...spotInks(album, screen),
    kind: artworkScreens.find((kind) => kind === album.artworkScreen) ?? artworkScreens[(seed >>> 9) % artworkScreens.length],
    tones: screen ? coverTone(screen) : screen === null ? inventedTone(seed) : undefined,
    focus: screen?.focus ?? [0.5, 0.5],
  }
}

const PITCH: Record<ArtworkScreen, number> = { dots: 25, lines: 21, rings: 22 }

interface Picture {
  x: number; y: number; width: number; height: number
  /** size at which the whole cover would be printed */
  scale: number
  color: string
  negative?: boolean
  /** relative coarseness */
  coarse?: number
  centre?: [number, number]
  /** where the picture's focus goes, when it runs on from another sheet */
  origin?: [number, number]
}

/** Part of the cover around its focus, kept within the cover's edges where it is large enough. */
function picture(p: Press, { x, y, width, height, scale, color, negative, coarse = 1, centre, origin }: Picture): string {
  if (!p.tones || width < 20 || height < 20) return ''
  const start = (length: number, focus: number) => {
    const half = length / 2 / scale
    return (half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, focus))) - half
  }
  const [u0, v0] = origin ?? [start(width, p.focus[0]), start(height, p.focus[1])]
  const id = `cut-${Math.round(x)}-${Math.round(y)}-${Math.round(width)}`
  return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${width}" height="${height}"/></clipPath><g clip-path="url(#${id})" data-screen="${p.kind}">${
    drawScreen(p.kind, p.tones, { x, y, width, height, pitch: PITCH[p.kind] * coarse, negative, centre, map: (px, py) => [u0 + (px - x) / scale, v0 + (py - y) / scale] }, color)}</g>`
}

function sheet(album: ArtworkDetails, mark: string, width: number, height: number, body: string): string {
  const tracks = album.discs?.map((disc) => disc.tracks.map((track) => track.title).join('')).join('') ?? ''
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" ${mark} data-print="halftone" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist, tracks)}><title>${escapeXml(joinMeta(album.artist, album.title))}</title>${body}</svg>`)
}

const solid = (x: number, y: number, width: number, height: number, fill: string) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"/>`
const discsOf = (album: Details): AlbumDisc[] => album.discs?.length ? album.discs : [{ id: '', tracks: album.tracks ?? [] }]
const facts = (album: Details) => joinMeta(album.year, getDiscCountLabel(album.discs ?? []), album.genre)

/** The list in the least height that keeps it comfortable to read, up to the height there is. */
function listWithin(discs: AlbumDisc[], width: number, heights: number[], options: TrackListOptions, comfortable = 25): TrackList {
  let list = trackList(discs, 0, 0, width, heights[0], options)
  for (const height of heights.slice(1)) {
    if (list.size >= comfortable) break
    list = trackList(discs, 0, 0, width, height, options)
  }
  return list
}
const moved = (list: TrackList, x: number, y: number) => `<g transform="translate(${x} ${y})">${list.svg}</g>`

// ---------- outside ----------

/** The printed front of an album that has no cover at all. */
export function halftoneFront(album: Details): string {
  const p = press(album, null)
  const [width, height] = getCaseSpec(album).coverAspect.map((mm) => mm * 10)
  const title = fit(album.title, width - 120, { max: 150, min: 46, lines: 3, bold: true })
  const foot = title.lines.length * title.size + 170
  return sheet(album, 'data-cd-cover="halftone"', width, height, `${solid(0, 0, width, height, p.stock)}
    ${picture(p, { x: 0, y: 0, width, height: height - foot, scale: width, color: p.tone })}
    ${block(title, 60, height - foot + 50 + title.size * 0.86, { bold: true, fill: p.key }, 1)}
    ${text(clip(album.artist, 40, width - 420), 60, height - 58, 40, { fill: p.key })}
    ${text(joinMeta(album.year, album.genre), width - 60, height - 58, 30, { anchor: 'end', fill: p.key })}`)
}

function back(album: Details, p: Press): string {
  const type = getCaseType(album)
  const [width, height] = getCaseSpec(album).backAspect.map((mm) => mm * 10)
  const mark = `data-cd-back="halftone" data-case="${type}"`
  const discs = discsOf(album)
  const edge = 64

  if (type === 'slim') {
    // a single: half picture, half type
    const cut = 600
    const measure = width - cut - edge - 56
    const title = fit(album.title, measure, { max: 104, min: 40, lines: 3, bold: true })
    const top = 64 + title.lines.length * title.size + 34 + 40
    const list = trackList(discs, cut + 56, top + 74, measure, height - top - 74 - 130, { max: 36, min: 14, maxColumns: 3, gap: 36, fill: p.key })
    return sheet(album, mark, width, height, `${solid(0, 0, width, height, p.stock)}${solid(0, 0, cut, height, p.tone)}
      ${picture(p, { x: 0, y: 0, width: cut, height, scale: height, color: p.stock, negative: true })}
      ${block(title, cut + 54, 60 + title.size * 0.8, { bold: true, fill: p.key }, 1)}
      ${text(clip(album.artist, 40, measure), cut + 56, top, 40, { fill: p.key })}
      ${list.svg}
      ${text(facts(album), cut + 56, height - edge, 24, { fill: p.key })}`)
  }

  if (type === 'fatbox' && discs.length > 1) {
    // a set: one strip of the picture per disc, in the colour of that disc, over its tracks
    const count = Math.min(5, discs.length)
    const gap = 40
    const column = (width - edge * 2 - gap * (count - 1)) / count
    const title = fit(album.title, width - edge * 2, { max: 76, min: 38, lines: 2, bold: true })
    const top = 54 + title.lines.length * title.size
    const list = listWithin(discs, width - edge * 2, [430, 560, 700].map((h) => Math.min(h, height - top - 260)), {
      max: 27, min: 15, maxColumns: 5, gap, columnPerDisc: discs.length <= 5, fill: p.key,
      heading: (disc, i) => `${i + 1}  ${disc.title?.trim() || getDiscFormatShort(disc)}`,
    }, 21)
    const listTop = height - 110 - list.height
    const [from, to] = [top + 74, listTop - 34]
    const strips = Array.from({ length: count }, (_, i) => {
      const x = edge + i * (column + gap)
      // too little room for a picture: a bar in the colour of the disc
      if (to - from < 130) return solid(x, to - 14, column, 14, discInk(p, i))
      const scale = Math.max(width - edge * 2, to - from)
      return picture(p, {
        x, y: from, width: column, height: to - from, scale, color: discInk(p, i), centre: [width / 2, (from + to) / 2],
        origin: [(x - edge) / scale, Math.min(1 - (to - from) / scale, Math.max(0, p.focus[1] - (to - from) / scale / 2))],
      })
    }).join('')
    return sheet(album, mark, width, height, `${solid(0, 0, width, height, p.stock)}
      ${block(title, edge - 2, 50 + title.size * 0.8, { bold: true, fill: p.key }, 1)}
      ${text(clip(album.artist, 34, width - edge * 2), edge, top + 34, 34, { fill: p.key })}
      ${strips}${moved(list, edge, listTop)}
      ${text(facts(album), edge, height - 50, 23, { fill: p.key })}`)
  }

  if (type === 'digipak') {
    // solid ink over the whole board, the type in a clear corner of the picture
    const light = readableOn(p.tone, p.stock, p.key)
    const inner = 880
    const title = fit(album.title, inner, { max: 92, min: 40, lines: 2, bold: true })
    const head = 60 + title.lines.length * title.size + 76
    const list = listWithin(discs, inner, [460, 620, 800].map((h) => Math.min(h, height - head - 150)), { max: 29, min: 15.5, maxColumns: 3, maxColumnWidth: 640, gap: 40, fill: light })
    const tall = Math.min(height, head + list.height + 140)
    return sheet(album, mark, width, height, `${solid(0, 0, width, height, p.tone)}
      ${picture(p, { x: 0, y: 0, width, height, scale: Math.max(width, height) * 1.02, color: light, negative: light === p.stock })}
      ${solid(0, height - tall, inner + edge + 56, tall, p.tone)}
      ${block(title, edge - 2, height - tall + 52 + title.size * 0.8, { bold: true, fill: light }, 1)}
      ${text(clip(album.artist, 36, inner), edge, height - tall + head - 24, 36, { fill: light })}
      ${moved(list, edge, height - tall + head + 20)}
      ${text(facts(album), edge, height - 52, 23, { fill: light })}`)
  }

  if (type === 'sleeve') {
    // the back of an LP: the title right across, the list in columns, the picture below
    const measure = width - edge * 2
    const title = fit(album.title, measure, { max: 168, min: 56, lines: 2, bold: true })
    const top = 60 + title.lines.length * title.size * 0.98
    const list = listWithin(discs, measure, [330, 460, 620, 760].map((h) => Math.min(h, height - top - 210)), { max: 29, min: 15.5, maxColumns: 3, gap: 48, maxColumnWidth: 560, fill: p.key })
    const listTop = top + 118
    const from = listTop + list.height + 40
    return sheet(album, mark, width, height, `${solid(0, 0, width, height, p.stock)}
      ${picture(p, { x: 0, y: from, width, height: height - from, scale: width, color: p.tone })}
      ${block(title, edge - 6, 52 + title.size * 0.8, { bold: true, fill: p.tone }, 0.98)}
      ${solid(edge, top + 24, measure, 5, p.key)}
      ${text(clip(album.artist, 32, measure * 0.62), edge, top + 74, 32, { bold: true, fill: p.key })}
      ${text(facts(album), width - edge, top + 74, 24, { anchor: 'end', fill: p.key })}
      ${moved(list, edge, listTop)}`)
  }

  // jewel case (and a fatbox with one disc): picture above, title and tracks in two columns below
  const side = 350
  const measure = width - edge * 2 - side - 50
  const title = fit(album.title, side, { max: 62, min: 32, lines: 4, bold: true })
  const list = listWithin(discs, measure, [420, 560, 720, 900, height - 130], { max: 29, min: 15.5, maxColumns: 3, maxColumnWidth: 640, gap: 40, fill: p.key })
  const titled = title.lines.length * title.size * 1.02
  const tall = Math.max(list.height, titled + 150)
  const cut = height - tall - 120
  return sheet(album, mark, width, height, `${solid(0, 0, width, height, p.stock)}
    ${picture(p, { x: 0, y: 0, width, height: cut, scale: width, color: p.tone })}
    ${block(title, edge - 2, cut + 60 + title.size * 0.78, { bold: true, fill: p.key }, 1.02)}
    ${block({ size: 30, lines: fit(album.artist, side, { max: 30, min: 24, lines: 2 }).lines }, edge, cut + 60 + titled + 34, { fill: p.key })}
    ${text(facts(album), edge, height - 60, 22, { fill: p.key })}
    ${moved(list, edge + side + 50, cut + 60)}`)
}

// ---------- inside ----------

/** One picture runs across the open case, from the lid over the tray. */
function inner(album: ArtworkDetails, p: Press, side: 'booklet' | 'back'): string {
  const type = getCaseType(album)
  const spec = getCaseSpec(album)
  const [backWidth, height] = spec.backAspect.map((mm) => mm * 10)
  const lid = spec.coverAspect[0] * 10
  const spread = lid + backWidth
  // the digipak holds a 126 × 115 mm card in the middle of its panel
  const [width, tall, left, top] = side === 'back' ? [backWidth, height, lid, 0] : type === 'digipak' ? [1260, 1150, 70, 50] : type === 'sleeve' ? [1250, 1250, 0, 0] : [1200, 1200, 0, 0]
  const ground = side === 'booklet' && type === 'digipak' ? p.stock : p.tone
  const print = ground === p.stock ? p.key : readableOn(p.tone, p.stock, p.key)
  const negative = ground !== p.stock && print === p.stock
  const v0 = Math.min(1 - height / spread, Math.max(0, p.focus[1] - height / spread / 2))
  // rings spread from the middle of the disc
  const disc: [number, number] = [lid + (type === 'digipak' ? 700 : type === 'sleeve' ? 625 : 774), height / 2]
  const art = picture(p, {
    x: 0, y: 0, width, height: tall, scale: spread, color: ground === p.stock ? p.tone : print, negative, coarse: 1.35,
    centre: [disc[0] - left, disc[1] - top], origin: [left / spread, v0 + top / spread],
  })
  const mark = `data-cd-inside="${side}" data-case="${type}"`
  if (side === 'back') {
    const copyright = clip(['℗ & ©', album.year || '', album.artist.trim()].filter(Boolean).join(' '), 19, 420)
    const y = type === 'sleeve' ? 0 : height - 58
    return sheet(album, mark, width, tall, `${solid(0, 0, width, tall, ground)}${art}${solid(0, y, 480, 58, ground)}${text(copyright, 36, y + 37, 19, { fill: print })}`)
  }
  const title = fit(album.title, width - 360, { max: 54, min: 28, lines: 2, bold: true })
  const box = title.lines.length * title.size + 92
  // the lower part of a digipak's card stands in the pocket of the lid
  const boxTop = type === 'digipak' ? 50 : tall - box - 50
  return sheet(album, mark, width, tall, `${solid(0, 0, width, tall, ground)}${art}
    ${solid(0, boxTop, width - 280, box, ground)}
    ${block(title, 60, boxTop + 20 + title.size * 0.84, { bold: true, fill: print }, 1)}
    ${text(clip(joinMeta(album.artist, album.year), 28, width - 360), 60, boxTop + box - 26, 28, { fill: print })}`)
}

// ---------- disc ----------

const discInk = (p: Inks, index: number) => [p.tone, p.spot, p.key][index % 3]

/** One colour on bare metal: what is light in the picture stays unprinted. */
function label(album: ArtworkDetails, p: Press, disc: AlbumDisc): string {
  const discs = album.discs ?? []
  const index = Math.max(0, discs.findIndex((item) => item.id === disc.id))
  const ink = discInk(p, index)
  const light = readableOn(ink, p.stock, p.key)
  const [outer, hole] = [LABEL_OUTER_MM * 5, LABEL_INNER_MM * 5]
  const kind = disc.title?.trim() || DISC_FORMAT_MARK[getDiscFormat(disc)]
  const title = fit(album.title, discs.length > 1 ? 690 : 800, { max: 70, min: 32, lines: 2, bold: true })
  // The pocket of a sleeve hides the lower part of the disc: there the type goes to the top.
  const upper = getCaseType(album) === 'sleeve'
  const cut = upper ? 414 : 786
  const base = upper ? cut - 36 - (title.lines.length - 1) * title.size : cut + 34 + title.size * 0.8
  const below = base + (title.lines.length - 1) * title.size
  // smaller lines follow the title, towards the rim
  const lines: [string, number, number][] = upper
    ? [[album.artist, base - title.size * 0.8 - 22, 34], [kind, base - title.size * 0.8 - 68, 23], [joinMeta(album.year, album.genre), base - title.size * 0.8 - 100, 23]]
    : [[album.artist, below + 48, 34], [kind, below + 88, 23], [joinMeta(album.year, album.genre), below + 120, 23]]
  // one left edge for all of them: where the last still clears the rim
  const chord = (y: number) => Math.sqrt(Math.max(0, (outer - 40) ** 2 - (y - 600) ** 2))
  const x = 600 - Math.min(420, chord(lines[2][1]))
  return sheet(album, 'data-cd-disc="halftone"', 1200, 1200, `<defs><mask id="disc-print"><circle cx="600" cy="600" r="${outer}" fill="white"/><circle cx="600" cy="600" r="${hole}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">
      ${picture(p, { x: 20, y: upper ? cut : 20, width: 1160, height: upper ? 1180 - cut : cut - 20, scale: 1160, color: ink, coarse: 1.1, centre: [600, 600] })}
      ${upper ? solid(0, 0, 1200, cut, ink) : solid(0, cut, 1200, 1200 - cut, ink)}
      <circle cx="600" cy="600" r="${outer - 4}" fill="none" stroke="${ink}" stroke-width="8"/>
      <circle cx="600" cy="600" r="${hole + 26}" fill="none" stroke="${ink}" stroke-width="52"/>
      ${block(title, x, base, { bold: true, fill: light }, 1)}
      ${discs.length > 1 ? text(String(index + 1), 1012, upper ? cut - 36 : cut + 34 + 92, 116, { anchor: 'end', bold: true, fill: light }) : ''}
      ${lines.map(([value, y, size]) => text(clip(value, size, 600 - x + chord(y)), x, y, size, { fill: light })).join('')}
    </g>`)
}

// ---------- OBI ----------

function obi(album: ArtworkDetails, p: Press): string {
  const layout = getObiLayout(album)
  const scale = 10 / (300 / 118)
  const [rear, depth, front, height] = [layout.backWidth, layout.depth, layout.frontWidth, layout.height].map((value) => value * scale)
  const band = p.spot
  const onBand = readableOn(band, p.key, p.stock)
  const onTone = readableOn(p.tone, p.stock, p.key)
  const line = (value: string, x: number, y: number, width: number, size: number, fill: string, bold = false) => {
    const one = fit(value, width, { max: size, min: size * 0.7, bold })
    const set = one.lines[0]?.endsWith('…') ? fit(value, width, { max: size, min: size * 0.55, lines: 2, bold }) : one
    return block(set, x, y + set.size * 0.8, { fill, bold })
  }
  const cut = height * 0.66
  const flap = (x: number, width: number) => picture(p, { x, y: cut, width, height: height - cut, scale: Math.max(height - cut, width) * 1.5, color: p.tone, coarse: 0.9 })
  const message = album.obiText?.trim() || DISC_FORMAT_MARK[getDiscFormat(album.discs?.[0] ?? {})].split(' · ')[0]
  const [pad, top] = [26, 150]
  const length = cut - top - 30
  const mainSize = Math.max(18, Math.min(104, front * 0.36, length / textWidth(album.title, 1, true)))
  return sheet(album, 'data-cd-obi="halftone"', rear + depth + front, height, `${solid(0, 0, rear + depth + front, height, p.stock)}
    <g data-obi-panel="back">
      ${solid(0, 0, rear, 118, band)}
      ${flap(0, rear)}
      ${rear > 120 ? line(album.artist, pad, top, rear - pad * 2, 34, p.key, true) + line(album.title, pad, top + 92, rear - pad * 2, 28, p.key)
        + line(joinMeta(album.year, album.genre), pad, top + 186, rear - pad * 2, 22, p.key) + line(getDiscCountLabel(album.discs ?? []), pad, top + 222, rear - pad * 2, 22, p.key) : ''}
    </g>
    <g data-obi-panel="spine">
      ${solid(rear, 0, depth, height, p.tone)}${solid(rear, 0, depth, 118, band)}
      ${vertical(album.title, rear + depth / 2, 160, height * 0.56, { max: Math.min(72, depth * 0.62), min: Math.min(16, depth * 0.62), align: 'start', bold: true, fill: onTone })}
      ${vertical(album.artist, rear + depth / 2, height - 44, height * 0.24, { max: Math.min(44, depth * 0.46), min: Math.min(15, depth * 0.46), align: 'end', fill: onTone })}
    </g>
    <g data-obi-panel="front">
      ${solid(rear + depth, 0, front, 118, band)}
      ${front > 100 ? line(message, rear + depth + pad, 28, front - pad * 2, 38, onBand, true) : ''}
      ${flap(rear + depth, front)}
      ${vertical(album.title, rear + depth + front - Math.max(44, mainSize * 0.78), top, length, { max: mainSize, min: mainSize, align: 'start', bold: true, fill: p.key })}
      ${front > 160 ? vertical(album.artist, rear + depth + front * 0.22, top, length, { max: Math.min(42, front * 0.15, mainSize * 0.8), min: Math.min(18, mainSize * 0.8), align: 'start', fill: p.key }) : ''}
    </g>`)
}

/**
 * Everything the style prints for an album. `screen` is the sampled cover
 * (coverScreen.ts), null when there is none to sample, or undefined until it is
 * known. Uploaded scans always win.
 */
export function halftonePrints(album: Details & Pick<Album, 'backCoverUrl' | 'backInsideUrl' | 'bookletBackUrl' | 'obiUrl'>, screen?: CoverScreen | null) {
  const p = press(album, screen)
  return {
    inks: { stock: p.stock, key: p.key, tone: p.tone, spot: p.spot } as Inks,
    back: () => album.backCoverUrl || back(album, p),
    inner: (side: 'booklet' | 'back') => (side === 'booklet' ? album.bookletBackUrl : album.backInsideUrl) || inner(album, p, side),
    disc: (disc: AlbumDisc) => disc.labelUrl || label(album, p, disc),
    obi: () => album.obiUrl || obi(album, p),
  }
}
