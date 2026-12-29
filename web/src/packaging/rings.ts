// The "rings" print style: a ring for every track, as on a tree. A disc is read
// from the inside out, so the first song is the innermost ring, and the area of a
// ring is the length of its song. Titles run along their own rings on the disc.
import { getCaseType } from './album'
import { DISC_FORMAT_MARK, getDiscFormat, getDiscFormatShort, LABEL_INNER_MM, LABEL_OUTER_MM } from './disc'
import { blend, contrast, getPackagingStyle, readableOn } from './motifs'
import { against, apart, backSize, baseColor, copyright, discIndex, discsOf, facts, frontSize, HEX, insideArea, seconds, sheet, solid, stripSize, type Details, type PrintStyle } from './prints'
import type { AlbumDisc } from './types'
import { block, clip, escapeXml, fit, joinMeta, text, textWidth, trackList, vertical } from './typeset'

interface Press { ground: string; light: string; from: string; to: string }

function press(album: Details): Press {
  const base = baseColor(album)
  const light = '#f6f0e4'
  let ground = blend(base, '#000000', 0.3)
  for (let i = 0; i < 12 && contrast(ground, light) < 11; i++) ground = blend(ground, '#000000', 0.18)
  const { accent } = getPackagingStyle(album)
  const from = against(base, ground, 2.4)
  const second = [accent, album.ink].find((color) => HEX.test(color) && apart(color, from) > 110 && contrast(color, ground) > 4)
  return { ground, light, from, to: second ?? blend(from, light, 0.72) }
}

/** Part of the whole each track takes; equal parts when a length is unknown. */
function shares(disc: AlbumDisc): number[] {
  // before the track list is there, rings of an ordinary album
  if (!disc.tracks.length) return Array.from({ length: 10 }, () => 0.1)
  const all = disc.tracks.map((track) => seconds(track.duration))
  if (all.includes(0)) return all.map(() => 1 / all.length)
  const total = all.reduce((a, b) => a + b, 0)
  return all.map((value) => value / total)
}

const hue = (p: Press, index: number, count: number) => blend(p.from, p.to, count > 1 ? index / (count - 1) : 0.5)
/** every second disc of a set runs through the colours the other way */
const facing = (p: Press, disc: number): Press => (disc % 2 ? { ...p, from: p.to, to: p.from } : p)

interface Ring { radius: number; width: number; color: string }

/** Rings between two radii, their areas (or widths, when flat) as the lengths of the tracks. */
function ringsOf(p: Press, disc: AlbumDisc, inside: number, outside: number, { flat = false, gap = 5 } = {}): Ring[] {
  const parts = shares(disc)
  const edge = (share: number) => flat ? inside + (outside - inside) * share : Math.sqrt(inside ** 2 + (outside ** 2 - inside ** 2) * share)
  let sum = 0
  return parts.map((part, i) => {
    const [a, b] = [edge(sum), edge(sum += part)]
    const space = Math.min(gap, (b - a) * 0.25)
    return { radius: (a + b) / 2, width: b - a - space, color: hue(p, i, parts.length) }
  })
}
const r2 = (value: number) => Math.round(value * 100) / 100
const draw = (rings: Ring[], cx: number, cy: number, dim = '') => `<g fill="none" data-rings="${rings.length}">${rings.map(({ radius, width, color }) => `<circle cx="${cx}" cy="${cy}" r="${r2(radius)}" stroke="${dim ? blend(color, dim, 0.42) : color}" stroke-width="${r2(width)}"/>`).join('')}</g>`

function back(album: Details, p: Press): string {
  const type = getCaseType(album)
  const [width, height] = backSize(album)
  const discs = discsOf(album)
  const edge = 64
  const numberFill = (disc: number, track: number) => against(hue(facing(p, disc), track, discs[disc].tracks.length), p.ground, 4.5)
  const mark = `data-cd-back="rings" data-case="${type}"`
  const list = (x: number, y: number, wide: number, tall: number, maxColumns: number) => trackList(discs, x, y, wide, tall, {
    max: 29, min: 13, maxColumns, gap: 40, maxColumnWidth: 640, fill: p.light, numberFill, columnPerDisc: discs.length > 1 && discs.length <= 4 && maxColumns > 2,
    heading: (disc, i) => `${i + 1}  ${disc.title?.trim() || getDiscFormatShort(disc)}`,
  })
  const paper = (body: string) => sheet(album, 'rings', mark, width, height, solid(0, 0, width, height, p.ground) + body)

  // One disc and not too many tracks: the rings are as large as the case allows.
  if (discs.length === 1) {
    if (type === 'sleeve') {
      const title = fit(album.title, width - edge * 2, { max: 92, min: 42, lines: 2, bold: true })
      const top = 600 + title.lines.length * title.size
      const set = list(edge, top + 80, width - edge * 2, height - top - 190, 2)
      if (set.size >= 19) return paper(`${draw(ringsOf(p, discs[0], 110, 540), width / 2, 0)}
        ${block(title, edge - 3, 585 + title.size * 0.8, { bold: true, fill: p.light }, 1)}${text(clip(album.artist, 34, width - edge * 2), edge, top + 28, 34, { fill: p.light })}
        ${set.svg}${text(facts(album), edge, height - 52, 23, { fill: p.light })}`)
    } else {
      const [cx, cy, inside, outside, left, measure] = type === 'slim' ? [60, height / 2, 130, 560, 690, width - 690 - edge]
        : type === 'digipak' ? [width, height, 170, 820, edge, 660] : [width - 120, height * 0.46, 120, 560, edge, 600]
      const title = fit(album.title, measure, { max: 92, min: 38, lines: 3, bold: true })
      const top = 56 + title.lines.length * title.size
      const set = list(left, top + 84, measure, height - top - 84 - 120, 1)
      // a long list pushes the rings back into their corner
      const room = Math.hypot(cx - left - measure, cy - top - 84 - set.height) - 40
      if (set.size >= 19) return paper(`${draw(ringsOf(p, discs[0], inside, type === 'digipak' ? Math.min(outside, room) : outside), cx, cy)}
        ${block(title, left - 3, 50 + title.size * 0.8, { bold: true, fill: p.light }, 1)}${text(clip(album.artist, 34, measure), left, top + 32, 34, { fill: p.light })}
        ${set.svg}${text(clip(facts(album), 23, measure), left, height - 56, 23, { fill: p.light })}`)
    }
  }

  // A set, or a long list: one small disc each beside the title, the list right across.
  const count = Math.min(6, discs.length)
  const row = Math.min(width * 0.42, count * 240)
  const radius = (row + 24) / count / 2 - 12
  const measure = width - edge * 2 - row - 50
  const title = fit(album.title, measure, { max: 80, min: 36, lines: 2, bold: true })
  const titled = 56 + title.lines.length * title.size + 46
  const top = Math.max(titled, edge + radius * 2) + 46
  return paper(`${discs.slice(0, count).map((disc, i) => draw(ringsOf(facing(p, i), disc, radius * 0.2, radius, { gap: 3 }), width - edge - row + radius + i * (radius * 2 + 24), edge + radius)).join('')}
    ${block(title, edge - 2, 50 + title.size * 0.8, { bold: true, fill: p.light }, 1)}${text(clip(album.artist, 32, measure), edge, titled - 14, 32, { fill: p.light })}
    ${list(edge, top, width - edge * 2, height - top - 110, discs.length > 3 ? 4 : 3).svg}${text(facts(album), edge, height - 52, 23, { fill: p.light })}`)
}

function front(album: Details, p: Press): string {
  const [width, height] = frontSize(album)
  const title = fit(album.title, width - 120, { max: 104, min: 44, lines: 2, bold: true })
  const foot = height - title.lines.length * title.size - 130
  return sheet(album, 'rings', 'data-cd-cover="rings"', width, height, `${solid(0, 0, width, height, p.ground)}${draw(ringsOf(p, discsOf(album)[0], 110, foot * 0.62), width * 0.62, foot * 0.46)}
    ${block(title, 56, foot + 20 + title.size * 0.8, { bold: true, fill: p.light }, 1)}${text(clip(album.artist, 38, width - 420), 60, height - 56, 38, { fill: p.light })}
    ${text(joinMeta(album.year, album.genre), width - 60, height - 56, 28, { anchor: 'end', fill: p.light })}`)
}

/** The rings go on around the disc: across the tray and over the lid. */
function inner(album: Details, p: Press, side: 'booklet' | 'back'): string {
  const type = getCaseType(album)
  const { width, height, disc: [cx, cy] } = insideArea(album, side)
  const mark = `data-cd-inside="${side}" data-case="${type}"`
  const lid = insideArea(album, 'booklet').disc[0]
  const art = draw(ringsOf(p, discsOf(album)[0], 612, lid + 60, { flat: true, gap: 8 }), cx, cy, p.ground)
  if (side === 'back') {
    const reach = cx - Math.sqrt(606 ** 2 - (cy - 60) ** 2) - 36
    const y = type === 'sleeve' ? 44 : height - 36
    const line = clip(copyright(album), 18, Math.min(reach, 420))
    return sheet(album, 'rings', mark, width, height, `${solid(0, 0, width, height, p.ground)}${art}<circle cx="${cx}" cy="${cy}" r="300" fill="none" stroke="${blend(p.ground, p.light, 0.2)}" stroke-width="2"/>
      ${solid(0, y - 34, textWidth(line, 18) + 56, 52, p.ground)}${text(line, 28, y, 18, { fill: p.light })}`)
  }
  const title = fit(album.title, width - 380, { max: 56, min: 28, lines: 2, bold: true })
  const box = title.lines.length * title.size + 96
  const top = type === 'digipak' ? 50 : height - box - 50
  return sheet(album, 'rings', mark, width, height, `${solid(0, 0, width, height, p.ground)}${art}${solid(0, top, width - 280, box, p.ground)}
    ${block(title, 58, top + 22 + title.size * 0.84, { bold: true, fill: p.light }, 1)}${text(clip(joinMeta(album.artist, album.year), 28, width - 380), 60, top + box - 28, 28, { fill: p.light })}`)
}

function label(album: Details, p: Press, disc: AlbumDisc): string {
  const discs = album.discs ?? []
  const index = discIndex(album, disc)
  const [outer, hole] = [LABEL_OUTER_MM * 5, LABEL_INNER_MM * 5]
  // clockwise from nine o'clock, over the top: a sleeve hides the rest
  const path = (id: string, radius: number) => `<path id="${id}" fill="none" d="M${r2(600 - radius)} 600A${r2(radius)} ${r2(radius)} 0 1 1 600 ${r2(600 + radius)}"/>`
  const along = (id: string, value: string, radius: number, size: number, fill: string, { middle = false, bold = false } = {}) => {
    const length = radius * Math.PI * (middle ? 0.94 : 1.2)
    let set = size
    while (set > size * 0.6 && textWidth(value, set, bold) * 1.04 > length) set *= 0.95
    return `${path(id, radius - set * 0.35)}<text font-family="Helvetica Neue,Helvetica,Arial,sans-serif" font-size="${r2(set)}"${bold ? ' font-weight="700"' : ''} fill="${fill}"${middle ? ' text-anchor="middle"' : ''}><textPath href="#${id}" startOffset="${middle ? r2((radius - set * 0.35) * Math.PI / 2) : 14}">${escapeXml(clip(value, set, length / 1.04, bold))}</textPath></text>`
  }
  const rings = ringsOf(facing(p, index), disc, 236, 500)
  const names = rings.map(({ radius, width, color }, i) => {
    const size = Math.min(27, width * 0.66)
    return size >= 12 && disc.tracks[i]?.title.trim() ? along(`ring-${i}`, disc.tracks[i].title, radius, size, readableOn(color, p.ground, p.light)) : ''
  }).join('')
  const kind = joinMeta(discs.length > 1 ? `${index + 1}/${discs.length}` : '', disc.title?.trim() || DISC_FORMAT_MARK[getDiscFormat(disc)].split(' · ')[0], album.year)
  return sheet(album, 'rings', 'data-cd-disc="rings"', 1200, 1200, `<defs><mask id="disc-print"><circle cx="600" cy="600" r="${outer}" fill="white"/><circle cx="600" cy="600" r="${hole}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">${solid(0, 0, 1200, 1200, p.ground)}${draw(rings, 600, 600)}${names}
      ${along('rim', joinMeta(album.artist, album.title), 540, 44, p.light, { middle: true, bold: true })}
      ${along('hub', kind, 186, 26, p.light, { middle: true })}
      ${discs.length > 1 ? `<circle cx="600" cy="600" r="${hole + 14}" fill="none" stroke="${hue(p, index, discs.length)}" stroke-width="28"/>` : ''}
    </g>`)
}

function obi(album: Details, p: Press): string {
  const { rear, depth, front: face, height, width } = stripSize(album)
  const parts = shares(discsOf(album)[0])
  const cut = height * 0.66
  let y = height
  // the same rings, unrolled: the first track at the foot
  const bars = parts.map((part, i) => {
    const tall = part * (height - cut)
    y -= tall
    const space = Math.min(5, tall * 0.25)
    return `<rect x="0" y="${r2(y + space)}" width="${r2(width)}" height="${r2(tall - space)}" fill="${hue(p, i, parts.length)}"/>`
  }).join('')
  const message = album.obiText?.trim() || DISC_FORMAT_MARK[getDiscFormat(discsOf(album)[0])].split(' · ')[0]
  const note = (value: string, x: number, at: number, wide: number, size: number, bold = false) => block(fit(value, wide, { max: size, min: size * 0.55, lines: 2, bold }), x, at, { fill: p.light, bold })
  const length = cut - 150 - 36
  const pad = Math.min(26, face * 0.1)
  return sheet(album, 'rings', 'data-cd-obi="rings"', width, height, `${solid(0, 0, width, height, p.ground)}${bars}
    <g data-obi-panel="back">${rear > 120 ? note(album.artist, 26, 72, rear - 52, 34, true) + note(album.title, 26, 170, rear - 52, 27) + note(joinMeta(album.year, album.genre), 26, 262, rear - 52, 22) : ''}</g>
    <g data-obi-panel="spine">${solid(rear, 0, depth, height, blend(p.ground, p.light, 0.08))}
      ${vertical(album.title, rear + depth / 2, 44, height * 0.6, { max: Math.min(68, depth * 0.62), min: Math.min(16, depth * 0.62), align: 'start', bold: true, fill: p.light })}
      ${vertical(album.artist, rear + depth / 2, height - 40, height * 0.28, { max: Math.min(42, depth * 0.46), min: Math.min(15, depth * 0.46), align: 'end', fill: p.light })}</g>
    <g data-obi-panel="front">${face > 100 ? note(message, rear + depth + pad, 72, face - pad * 2, 34, true) : ''}
      ${vertical(album.title, rear + depth + face * (face > 160 ? 0.68 : 0.5), 150, length, { max: Math.min(98, face * 0.35), min: Math.min(face > 160 ? 24 : 19, face * 0.35), align: 'start', bold: true, fill: p.light })}
      ${face > 160 ? vertical(album.artist, rear + depth + face * 0.22, 150, length, { max: Math.min(42, face * 0.15), min: Math.min(18, face * 0.15), align: 'start', fill: p.light }) : ''}</g>`)
}

export const ringPrints: PrintStyle = (album) => {
  const p = press(album)
  return {
    front: () => front(album, p),
    back: () => back(album, p),
    inner: (side) => inner(album, p, side),
    disc: (disc) => label(album, p, disc),
    obi: () => obi(album, p),
    spine: {
      color: p.ground, ink: p.light,
      // the shelf knows no track lengths: a few even rings at the foot
      ground: (width, height) => `${solid(0, 0, width, height, p.ground)}${Array.from({ length: 6 }, (_, i) => solid(0, height * (0.985 - i * 0.014), width, height * 0.0105, hue(p, i, 6))).join('')}`,
    },
  }
}
