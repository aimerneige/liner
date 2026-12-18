// The "geometric" print style on everything but the standard jewel case. Each
// case gets a layout of its own, drawn at the size it really has (5 units = 1 mm):
//   slim     a single: one bleeding motif beside a short list in large type
//   fatbox   a set: a column of the back, and a colour of the label, per disc
//   digipak  printed board: the motif repeated all over, with a pasted label
//   sleeve   a miniature LP: flipped-back edges, a gatefold and a vinyl label
import { getCaseSpec, getCaseType } from './album'
import { DISC_FORMAT_MARK, getDiscCountLabel, getDiscFormat, getDiscFormatShort, LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from './disc'
import { blend, coverDesign, getPackagingStyle, luminance, readableOn, type ArtworkDetails, type CoverStyle } from './motifs'
import { getObiDimensions } from './obi'
import type { Album, AlbumDisc } from './types'
import { block, clip, escapeXml, fit, joinMeta, textRoot, SERIF, svgUrl, text, trackList, wrap } from './typeset'

const UNIT = 5
type Details = ArtworkDetails & Partial<Pick<Album, 'tracks'>>

interface Colours { id: CoverStyle['id']; color: string; ink: string; accent: string }

function colours(album: ArtworkDetails): Colours {
  const { id, accent } = getPackagingStyle(album)
  return { id, color: escapeXml(album.color), ink: escapeXml(album.ink), accent }
}

const discsOf = (album: Details): AlbumDisc[] => album.discs?.length ? album.discs : [{ id: '', tracks: album.tracks ?? [] }]

function sheet(album: ArtworkDetails, mark: string, width: number, height: number, body: string): string {
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" ${mark} width="${width * 2}" height="${height * 2}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist)}><title>${escapeXml(joinMeta(album.artist, album.title))}</title>${body}</svg>`)
}

/** a solid motif, `size` units across, centred on x, y */
const motif = (c: Colours, x: number, y: number, size: number) =>
  `<g transform="translate(${x} ${y}) scale(${size / 380}) translate(-300 -285)">${coverDesign(c)}</g>`
/** the same beside text: motifs that run off a cover are cut to a square */
const emblem = (c: Colours, x: number, y: number, size: number) =>
  `<svg x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" viewBox="100 85 400 400">${coverDesign(c)}</svg>`

/** the motif as an all-over print, rows set off by half a repeat */
function allOver(c: Colours, width: number, height: number, repeat = 96): string {
  const quiet = { ...c, ink: blend(c.color, c.accent, 0.7), accent: blend(c.color, c.accent, 0.42) }
  return `<defs><pattern id="all-over" width="${repeat}" height="${repeat * 1.6}" patternUnits="userSpaceOnUse">
      ${emblem(quiet, repeat / 2, repeat * 0.4, repeat * 0.68)}${emblem(quiet, 0, repeat * 1.2, repeat * 0.68)}${emblem(quiet, repeat, repeat * 1.2, repeat * 0.68)}
    </pattern></defs><rect width="${width}" height="${height}" fill="${c.color}"/><rect width="${width}" height="${height}" fill="url(#all-over)"/>`
}

const facts = (album: Details) => joinMeta(album.year, getDiscCountLabel(album.discs ?? []), album.genre)

// ---------- outside back ----------

export function caseBack(album: Details): string | undefined {
  const type = getCaseType(album)
  if (type === 'jewel') return undefined
  const c = colours(album)
  const [width, height] = getCaseSpec(album).backAspect.map((mm) => mm * UNIT)
  const mark = `data-cd-back="custom" data-case="${type}"`
  const discs = discsOf(album)

  if (type === 'slim') {
    const left = 262
    const measure = width - left - 36
    const title = fit(album.title, measure, { max: 46, min: 20, lines: 3 })
    const top = 84 + title.lines.length * title.size * 1.1
    const list = trackList(discs, left, top + 34, measure, height - 70 - top - 34, { max: 18, min: 7, maxColumns: 3, gap: 20 })
    return sheet(album, mark, width, height, `<rect width="${width}" height="${height}" fill="${c.color}"/>
      <clipPath id="panel"><rect width="230" height="${height}"/></clipPath>
      <g clip-path="url(#panel)"><rect width="230" height="${height}" fill="${c.accent}"/>${motif({ ...c, color: c.accent, accent: c.color }, 115, height / 2, 560)}</g>
      <g fill="${c.ink}">
        ${text(clip(album.artist, 18, measure), left, 58, 18)}
        ${block(title, left, 62 + title.size, { font: SERIF }, 1.1)}
        ${list.svg}
        ${text(facts(album), left, height - 36, 11)}
      </g>`)
  }

  if (type === 'fatbox') {
    const ground = readableOn(c.accent, c.color, c.ink)
    const marks = Math.min(6, discs.length)
    const step = 66
    const title = fit(album.title, width - 76 - marks * step, { max: 34, min: 17, lines: 2 })
    const list = trackList(discs, 36, 162, width - 72, height - 162 - 54, {
      max: 13.5, min: 7.5, maxColumns: 4, gap: 24, columnPerDisc: discs.length <= 4, headFont: SERIF,
      heading: (disc, i) => `${i + 1}  ${disc.title?.trim() || getDiscFormatShort(disc)}`,
    })
    return sheet(album, mark, width, height, `<rect width="${width}" height="${height}" fill="${c.color}"/>
      <rect width="${width}" height="130" fill="${c.accent}"/>
      ${Array.from({ length: marks }, (_, i) => emblem({ ...c, color: c.accent, accent: c.color }, width - 36 - step / 2 - (marks - 1 - i) * step, 65, step * 0.82)).join('')}
      <g fill="${ground}">
        ${block(title, 36, title.lines.length > 1 ? 46 : 64, { font: SERIF }, 1.06)}
        ${text(clip(album.artist, 15, width - 76 - marks * step), 36, 110, 15)}
      </g>
      <g fill="${c.ink}">${list.svg}${text(facts(album), 36, height - 26, 11)}</g>
      <path d="M36 ${height - 46}H${width - 36}" stroke="${c.ink}" opacity=".3"/>`)
  }

  if (type === 'digipak') {
    // a paper label pasted on the printed board, as large as its text needs
    const paper = c.ink
    const print = c.color
    const inner = 430
    const title = fit(album.title, inner, { max: 36, min: 18, lines: 2 })
    const head = 56 + title.lines.length * title.size * 1.14
    const list = trackList(discs, 0, 0, inner, height - 110 - head - 60, { max: 14, min: 7.5, maxColumns: 3, gap: 22, fill: print })
    const tall = Math.max(300, head + list.height + 70)
    const wide = inner + 60
    // centred in what an OBI leaves uncovered
    const free = width - (album.obiEnabled ? Math.min(width - wide - 20, getObiDimensions(album).backWidthMm * UNIT) : 0)
    const [x, y] = [(free - wide) / 2, (height - tall) / 2]
    const at = trackList(discs, x + 30, y + head + 12, inner, height - 110 - head - 60, { max: 14, min: 7.5, maxColumns: 3, gap: 22, fill: print })
    return sheet(album, mark, width, height, `${allOver(c, width, height)}
      <rect x="${x}" y="${y + 2}" width="${wide}" height="${tall}" fill="#000" opacity=".22"/>
      <rect x="${x}" y="${y}" width="${wide}" height="${tall}" fill="${paper}"/>
      <rect x="${x + 9}" y="${y + 9}" width="${wide - 18}" height="${tall - 18}" fill="none" stroke="${print}" stroke-width="1.2"/>
      <g fill="${print}">
        ${text(clip(album.artist, 15, inner), x + 30, y + 42, 15)}
        ${block(title, x + 30, y + 48 + title.size, { font: SERIF })}
        ${at.svg}
        ${text(facts(album), x + 30, y + tall - 26, 11)}
      </g>`)
  }

  // sleeve: the front's board is folded over and glued on the back, as on 1960s LPs
  const [light, dark] = album.color.startsWith('#') && album.ink.startsWith('#') && luminance(album.color) > luminance(album.ink) ? [c.color, c.ink] : [c.ink, c.color]
  const tab = 44
  const measure = width - 2 * tab - 36
  const left = tab
  const title = fit(album.title, measure, { max: 58, min: 22, lines: 2 })
  const top = tab + 62 + title.lines.length * title.size * 1.06
  const list = trackList(discs, left, top + 34, measure, height - tab - 60 - top - 34, { max: 15.5, min: 7.5, maxColumns: 3, gap: 26, maxColumnWidth: 340, fill: dark })
  const room = measure - list.width
  return sheet(album, mark, width, height, `<rect width="${width}" height="${height}" fill="${light}"/>
    <g fill="${blend(dark, light, 0.06)}">
      <path d="M0 0H${width}L${width - tab * 0.62} ${tab * 0.62}H${tab * 0.62}Z"/>
      <path d="M0 ${height}H${width}L${width - tab * 0.62} ${height - tab * 0.62}H${tab * 0.62}Z"/>
      <path d="M0 0L${tab * 0.62} ${tab * 0.62}V${height - tab * 0.62}L0 ${height}Z"/>
    </g>
    ${room > 130 ? emblem({ id: c.id, color: light, ink: dark, accent: c.accent }, left + list.width + 26 + (room - 26) / 2, Math.min(height - tab - 70, (top + height - tab) / 2), Math.min(room - 36, 190)) : ''}
    <g fill="${dark}">
      ${text(clip(album.artist, 19, measure), left, tab + 36, 19)}
      ${block(title, left - 2, tab + 46 + title.size, { font: SERIF }, 1.06)}
      ${list.svg}
      ${text(facts(album), left, height - tab - 12, 11)}
    </g>
    <path d="M${left} ${height - tab - 34}H${width - tab}" stroke="${dark}" opacity=".35"/>`)
}

// ---------- inside ----------

export function caseInner(album: ArtworkDetails, side: 'booklet' | 'back'): string | undefined {
  const type = getCaseType(album)
  if (type === 'jewel') return undefined
  const c = colours(album)
  const mark = `data-cd-inside="${side}" data-case="${type}"`
  const copyright = ['℗ & ©', album.year || '', album.artist.trim()].filter(Boolean).join(' ')

  if (type === 'sleeve') {
    // one motif across the whole gatefold, half of it on either side
    const size = 125 * UNIT
    const soft = { ...c, ink: blend(c.color, c.accent, 0.75), accent: blend(c.color, c.accent, 0.5) }
    const spread = `<rect width="${size}" height="${size}" fill="${c.color}"/>${motif(soft, side === 'booklet' ? size : 0, size * 0.48, size * 1.5)}`
    if (side === 'back') return sheet(album, mark, size, size, `${spread}<g fill="${c.ink}">${text(clip(copyright, 10, 400), size - 26, 34, 10, { anchor: 'end' })}</g>`)
    const title = fit(album.title, size - 80, { max: 30, min: 16, lines: 2 })
    return sheet(album, mark, size, size, `${spread}<g fill="${c.ink}">
      ${text(clip(album.artist, 15, size - 80), 40, 56, 15)}
      ${block(title, 40, 64 + title.size, { font: SERIF })}
      ${text(joinMeta(album.year, album.genre), 40, size - 36, 11)}</g>`)
  }

  if (side === 'booklet') {
    // the digipak holds a 126 × 115 mm card, the plastic cases a square booklet
    const [width, height] = type === 'digipak' ? [126 * UNIT, 115 * UNIT] : [120 * UNIT, 120 * UNIT]
    const title = fit(album.title, width - 120, { max: 26, min: 15, lines: 2 })
    const base = height - 62 - (title.lines.length - 1) * title.size * 1.14
    const lines = `${block(title, width / 2, base, { font: SERIF, anchor: 'middle' })}${text(clip(joinMeta(album.artist, album.year), 13, width - 120), width / 2, height - 36, 13, { anchor: 'middle' })}`
    // its lower part stands in the pocket of the lid: the title goes to the top
    if (type === 'digipak') return sheet(album, mark, width, height, `<rect width="${width}" height="${height}" fill="${c.ink}"/>
      <rect x="14" y="14" width="${width - 28}" height="${height - 28}" fill="none" stroke="${c.color}" stroke-width="1.5"/>
      <g fill="${c.color}">${block(title, width / 2, 44 + title.size, { font: SERIF, anchor: 'middle' })}${text(clip(joinMeta(album.artist, album.year), 13, width - 120), width / 2, 66 + title.lines.length * title.size * 1.14, 13, { anchor: 'middle' })}</g>
      ${motif({ ...c, color: c.ink, ink: c.color }, width / 2, height * 0.56, height * 0.6)}`)
    if (type === 'fatbox') return sheet(album, mark, width, height, `${allOver(c, width, height, 120)}
      <rect y="${base - title.size - 22}" width="${width}" height="${height}" fill="${c.color}"/><g fill="${c.ink}">${lines}</g>`)
    const ground = c.accent
    return sheet(album, mark, width, height, `<rect width="${width}" height="${height}" fill="${ground}"/>
      ${motif({ ...c, color: ground, accent: c.color }, width / 2, height / 2, 980)}`)
  }

  // behind the disc only the corners and a margin can be seen
  const [width, height] = getCaseSpec(album).backAspect.map((mm) => mm * UNIT)
  const small = `${text(clip(copyright, 9, 200), 26, height - 20, 9)}${text(DISC_FORMAT_MARK[getDiscFormat(album.discs?.[0] ?? {})], width - 26, height - 20, 8, { anchor: 'end' })}`
  if (type === 'slim') return sheet(album, mark, width, height, `<rect width="${width}" height="${height}" fill="${c.color}"/>
    ${motif({ ...c, ink: blend(c.color, c.accent, 0.5) }, 387, height / 2, 1150)}<g fill="${c.ink}">${small}</g>`)
  return sheet(album, mark, width, height, `${allOver(c, width, height, type === 'fatbox' ? 120 : 96)}
    <g fill="${c.ink}"><rect y="${height - 38}" width="${width}" height="38" fill="${c.color}"/>${small}</g>`)
}

// ---------- disc labels ----------

export function caseDisc(album: ArtworkDetails, disc: AlbumDisc): string | undefined {
  const type = getCaseType(album)
  if (type === 'jewel') return undefined
  const c = colours(album)
  const index = Math.max(0, album.discs?.findIndex((item) => item.id === disc.id) ?? 0)
  const several = (album.discs?.length ?? 1) > 1
  const [inner, outer] = [LABEL_INNER_RATIO * 300, LABEL_OUTER_RATIO * 300]
  const ring = (body: string) => `<defs><mask id="disc-print"><circle cx="300" cy="300" r="${outer}" fill="white"/><circle cx="300" cy="300" r="${inner}" fill="black"/></mask></defs><g mask="url(#disc-print)">${body}</g>`
  const mark = `data-cd-disc="custom" data-case="${type}"`
  const kind = disc.title?.trim() || DISC_FORMAT_MARK[getDiscFormat(disc)]
  const middle = { anchor: 'middle' } as const

  if (type === 'sleeve') {
    // the black disc of a miniature LP: grooves, a gap between tracks, a paper label
    const label = 158
    const gaps = disc.tracks.length > 1 ? disc.tracks.slice(1).map((_, i) => label + 14 + (outer - label - 24) * ((i + 1) / disc.tracks.length)) : []
    const title = fit(album.title, 205, { max: 20, min: 10, lines: 2 })
    const base = 216 - (title.lines.length - 1) * title.size * 1.14
    return sheet(album, mark, 600, 600, ring(`<circle cx="300" cy="300" r="${outer}" fill="#17171a"/>
      <g fill="none" stroke="#fff">${Array.from({ length: 30 }, (_, i) => `<circle cx="300" cy="300" r="${label + 10 + i * 4}" opacity="${i % 3 ? 0.045 : 0.09}"/>`).join('')}</g>
      <g fill="none" stroke="#08080a" stroke-width="3">${gaps.map((r) => `<circle cx="300" cy="300" r="${r.toFixed(1)}"/>`).join('')}</g>
      <circle cx="300" cy="300" r="${label}" fill="${c.color}"/>
      <circle cx="300" cy="300" r="${label - 8}" fill="none" stroke="${c.accent}" stroke-width="2"/>
      <g fill="${c.ink}">
        ${block(title, 300, base, { font: SERIF, ...middle })}
        ${text(clip(album.artist, 12, 200), 300, 384, 12, middle)}
        ${text(clip(several ? `${index + 1} · ${kind}` : joinMeta(album.year, album.genre), 9, 170), 300, 404, 9, middle)}
        ${text(clip(kind, 6.5, 130), 300, 422, 6.5, middle)}
      </g>`))
  }

  // every disc of a set is told apart by its ground
  const grounds = [c.color, c.accent, c.ink]
  const ground = several ? grounds[index % 3] : type === 'digipak' ? c.ink : c.color
  const print = readableOn(ground, c.ink, c.color)
  const accent = ground === c.accent ? c.color : c.accent
  const title = fit(album.title, 330, { max: 30, min: 15, lines: 2 })
  const numeral = several ? text(String(index + 1), 118, 336, 104, { font: SERIF, ...middle }) : ''
  const base = 196 - (title.lines.length - 1) * title.size * 1.14
  const pattern = type === 'digipak'
    ? `<clipPath id="band"><path d="M0 0H600V128H0ZM0 392H600V600H0Z"/></clipPath><g clip-path="url(#band)">${allOver(c, 600, 600)}</g><path d="M0 128H600M0 392H600" stroke="${print}" stroke-width="1.5"/>`
    : motif({ id: c.id, color: ground, ink: blend(ground, accent, 0.4), accent: blend(ground, accent, 0.25) }, 300, 300, type === 'slim' ? 720 : 560)
  return sheet(album, mark, 600, 600, ring(`<circle cx="300" cy="300" r="${outer}" fill="${ground}"/>${pattern}
    <g fill="${print}">
      ${text(clip(album.artist, 16, 300), 300, base - title.size - 9, 16, middle)}
      ${block(title, 300, base, { font: SERIF, ...middle })}
      ${numeral}
      ${type === 'digipak'
        ? block({ size: 11, lines: wrap(kind.replace(' · ', ' '), 11, 130, 3) }, 480, 288, middle, 1.3)
        : text(clip(kind, 13, 330), 300, 430, 13, middle) + text(clip(joinMeta(album.year, album.genre), 12, 260), 300, 456, 12, middle)}
    </g>`))
}
