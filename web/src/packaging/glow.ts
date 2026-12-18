// The "glow" print style: nothing but light in the colours of the cover, and
// quiet centred type. The light comes from where the disc lies: it shines round
// its edge and over onto the lid.
import { getCaseType } from './album'
import { seedOf, type CoverScreen } from './coverScreen'
import { DISC_FORMAT_MARK, getDiscFormat, getDiscFormatShort, LABEL_INNER_MM, LABEL_OUTER_MM } from './disc'
import { blend, contrast, getArtworkPalette, getPackagingStyle, luminance } from './motifs'
import { apart, backSize, baseColor, channels, chroma, copyright, discIndex, discsOf, facts, frontSize, HEX, insideArea, moved, sheet, solid, stripSize, type Details, type PrintStyle } from './prints'
import type { AlbumDisc } from './types'
import { block, clip, escapeXml, fit, joinMeta, SANS, text, textWidth, trackList, vertical } from './typeset'

/** The colour with its hue turned, and at least some strength. */
export function turned(color: string, degrees: number, strength = 0.35): string {
  const [r, g, b] = channels(color).map((value) => value / 255)
  const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)]
  const range = high - low
  const light = (high + low) / 2
  const hue = range === 0 ? 215 : 60 * (high === r ? ((g - b) / range + 6) % 6 : high === g ? (b - r) / range + 2 : (r - g) / range + 4)
  const saturation = Math.max(strength, range === 0 ? 0 : range / (1 - Math.abs(2 * light - 1)))
  const at = (n: number) => {
    const k = (n + (hue + degrees + 360) / 30) % 12
    return light - saturation * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return '#' + [0, 8, 4].map((n) => Math.round(Math.min(1, Math.max(0, at(n))) * 255).toString(16).padStart(2, '0')).join('')
}

interface Press { ground: string; ink: string; fields: string[]; sun: string; seed: number }

function press(album: Details, screen?: CoverScreen | null): Press {
  const base = baseColor(album)
  const dark = luminance(base) < 0.42
  const ink = dark ? '#fffaf2' : blend(base, '#14110f', 0.88)
  // type lies on all of them
  const tame = (color: string, ratio = 5) => {
    let out = color
    for (let i = 0; i < 20 && contrast(out, ink) < ratio; i++) out = blend(out, dark ? '#000000' : '#ffffff', 0.1)
    return out
  }
  const chosen = !!getArtworkPalette(album.artworkPalette, album.coverSwatches)
  const { accent } = getPackagingStyle(album)
  const own = [...(chosen ? [accent] : screen?.swatches ?? album.coverSwatches ?? []), accent]
    .filter((color) => HEX.test(color) && chroma(color) > 24 && apart(color, base) > 60).sort((a, b) => chroma(b) - chroma(a))
  // light has no browns and greys: every colour gets some strength
  const fields = [own[0] ?? turned(base, 48), own.find((color) => own[0] && apart(color, own[0]) > 80) ?? turned(base, -42), turned(base, 18)].map((color) => turned(color, 0, 0.55))
  const warm = turned(own[0] ?? fields[0], 0, 0.8)
  return { ground: tame(base, 6), ink, fields: fields.map((color) => tame(color)), sun: dark ? blend(warm, '#ffe9bd', 0.62) : blend(warm, '#ff9a6b', 0.45), seed: seedOf(album.title + '\n' + album.artist) }
}

const f = (value: number) => Math.round(value * 10) / 10
interface Light { x: number; y: number; radius: number; color: string; power?: number; /** 0-1: how far out it stays at full strength */ core?: number; squash?: number }

/** Lights of different colours running into each other. */
function lights(p: Press, id: string, x: number, y: number, width: number, height: number, all: Light[]): string {
  return `<defs>${all.map(({ x: cx, y: cy, radius, color, power = 1, core = 0, squash = 1 }, i) => `<radialGradient id="${id}${i}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${f(radius)}" gradientTransform="translate(${f(cx)} ${f(cy)}) scale(1 ${squash})">${
    [[0, 1], [0.3, 0.82], [0.6, 0.36], [0.82, 0.09], [1, 0]].map(([at, share]) => `<stop offset="${f((core + (1 - core) * at) * 100)}%" stop-color="${color}" stop-opacity="${f(share * power * 100) / 100}"/>`).join('')}</radialGradient>`).join('')}</defs>
    ${solid(x, y, width, height, p.ground)}${all.map((_, i) => solid(x, y, width, height, `url(#${id}${i})`)).join('')}`
}

/** The colours spread over a sheet, differently for every album. */
function weather(p: Press, width: number, height: number, turn = 0): Light[] {
  const start = (p.seed % 360) * Math.PI / 180 + turn
  return p.fields.map((color, i) => {
    const angle = start + i * 2.2
    return { x: width * (0.5 + Math.cos(angle) * 0.46), y: height * (0.5 + Math.sin(angle) * 0.46), radius: Math.max(width, height) * (0.72 - i * 0.08), color, power: 0.95 }
  })
}
/** a sun with a soft edge, and the light round it */
const sun = (p: Press, x: number, y: number, radius: number, color = p.sun): Light[] => [
  { x, y, radius: radius * 2.3, color, power: 0.42 }, { x, y, radius: radius * 1.12, color, core: 0.72 },
]

const quiet = { anchor: 'middle' } as const

function back(album: Details, p: Press): string {
  const type = getCaseType(album)
  const [width, height] = backSize(album)
  const discs = discsOf(album)
  const mark = `data-cd-back="glow" data-case="${type}"`
  const count = discs.reduce((sum, disc) => sum + disc.tracks.length, 0)
  const paper = (all: Light[], body: string) => sheet(album, 'glow', mark, width, height, lights(p, 'g', 0, 0, width, height, all) + `<g fill="${p.ink}">${body}</g>`)
  const sky = weather(p, width, height)
  const options = { max: 28, min: 14, gap: 44, fill: p.ink, maxColumnWidth: 620, columnPerDisc: discs.length > 1 && discs.length <= 4, heading: (disc: AlbumDisc, i: number) => `${i + 1}  ${disc.title?.trim() || getDiscFormatShort(disc)}` }

  if (type === 'slim' || type === 'digipak') {
    // the sun at one side, the type at the other
    const slim = type === 'slim'
    const measure = count > 16 || discs.length > 1 ? width - 140 : slim ? 660 : 700
    const left = slim && measure < 700 ? width - measure - 70 : 70
    const title = fit(album.title, measure, { max: 84, min: 36, lines: 3 })
    const top = 66 + title.lines.length * title.size * 1.08
    const list = trackList(discs, left, top + 96, measure, height - top - 96 - 130, { ...options, maxColumns: measure > 700 ? 4 : 1 })
    const round = measure > 700 ? [] : slim ? sun(p, 300, height * 0.52, 215) : sun(p, width - 290, height * 0.64, 230)
    return paper([...sky, ...round], `${block(title, left - 2, 60 + title.size * 0.8, {}, 1.08)}${text(clip(album.artist, 32, measure), left, top + 36, 32, { opacity: 0.85 })}
      ${list.svg}${text(clip(facts(album), 22, measure), left, height - 60, 22, { opacity: 0.85 })}`)
  }

  const open = type === 'sleeve' && count <= 12 && discs.length === 1 ? 400 : 0
  const title = fit(album.title, width - 240, { max: 72, min: 36, lines: 2 })
  const top = 74 + open + title.lines.length * title.size * 1.1
  const room = height - top - 100 - 110
  const simple = discs.length === 1 && count <= 14
  const size = Math.min(30, room / Math.max(1, count) / 1.5)
  const centred = simple && size >= 21 && discs[0].tracks.every((track) => textWidth(track.title, size) < width - 420)
  const wide = trackList(discs, 0, 0, width - 140, room, { ...options, maxColumns: discs.length > 3 ? 5 : 3 })
  const list = centred
    ? `<g data-tracks="${count}">${discs[0].tracks.map((track, i) => {
      const y = top + 100 + size + i * Math.min(size * 1.9, room / count) + Math.max(0, (room - count * size * 1.9) * 0.3)
      return `<text x="${width / 2}" y="${f(y)}" font-size="${f(size)}" font-family="${SANS}" text-anchor="middle">${escapeXml(track.title)}${track.duration ? `<tspan dx="${f(size * 0.7)}" font-size="${f(size * 0.74)}" opacity=".8">${escapeXml(track.duration)}</tspan>` : ''}</text>`
    }).join('')}</g>`
    : moved(wide, wide.columns === 1 ? (width - wide.width) / 2 : 70, top + 96)
  const round = open ? sun(p, width / 2, 250, 170) : []
  return paper([...sky, ...round], `${block(title, width / 2, 66 + open + title.size * 0.8, quiet, 1.1)}${text(clip(album.artist, 30, width - 240), width / 2, top + 32, 30, { ...quiet, opacity: 0.85 })}
    ${list}${text(facts(album), width / 2, height - 54, 21, { ...quiet, opacity: 0.85 })}`)
}

function front(album: Details, p: Press): string {
  const [width, height] = frontSize(album)
  const title = fit(album.title, width - 200, { max: 92, min: 42, lines: 2 })
  const y = height - 130 - title.lines.length * title.size * 1.1
  return sheet(album, 'glow', 'data-cd-cover="glow"', width, height, `${lights(p, 'g', 0, 0, width, height, [...weather(p, width, height), ...sun(p, width / 2, height * 0.38, height * 0.21)])}
    <g fill="${p.ink}">${block(title, width / 2, y + title.size * 0.8, quiet, 1.1)}${text(clip(album.artist, 36, width - 200), width / 2, height - 90, 36, { ...quiet, opacity: 0.85 })}</g>`)
}

/** An eclipse: light from behind the disc, round its edge and over onto the lid. */
function inner(album: Details, p: Press, side: 'booklet' | 'back'): string {
  const type = getCaseType(album)
  const { width, height, left, spread, disc: [cx, cy] } = insideArea(album, side)
  const mark = `data-cd-inside="${side}" data-case="${type}"`
  const dim = blend(p.ground, '#000000', p.ink === '#fffaf2' ? 0.35 : 0)
  const all: Light[] = [
    ...weather(p, spread, height).map((light) => ({ ...light, x: light.x - left, radius: light.radius * 0.75 })),
    { x: cx, y: cy, radius: 1900, color: p.fields[0], power: 0.85 },
    { x: cx, y: cy, radius: 1150, color: p.sun, core: 0.46, power: side === 'back' ? 1 : 0.8 },
    { x: cx, y: cy, radius: 610, color: dim, core: 0.9 },
  ]
  if (side === 'back') {
    return sheet(album, 'glow', mark, width, height, `${lights(p, 'g', 0, 0, width, height, all)}`)
  }
  const title = fit(album.title, width - 300, { max: 60, min: 30, lines: 2 })
  const y = type === 'digipak' ? 80 : height - 130 - title.lines.length * title.size * 1.1
  return sheet(album, 'glow', mark, width, height, `${lights(p, 'g', 0, 0, width, height, all)}<g fill="${p.ink}">
    ${block(title, 68, y + title.size * 0.8, {}, 1.1)}${text(clip(album.artist, 30, width - 300), 70, y + title.lines.length * title.size * 1.1 + 34, 30, { opacity: 0.85 })}
    ${type === 'digipak' ? '' : text(clip(copyright(album), 18, width - 300), 70, height - 52, 18, { opacity: 0.8 })}</g>`)
}

function label(album: Details, p: Press, disc: AlbumDisc): string {
  const discs = album.discs ?? []
  const index = discIndex(album, disc)
  const [outer, hole] = [LABEL_OUTER_MM * 5, LABEL_INNER_MM * 5]
  // the pocket of a sleeve hides the lower part
  const upper = getCaseType(album) === 'sleeve'
  // every disc of a set leads with another of the colours
  const own = { ...p, fields: p.fields.map((_, i) => p.fields[(i + index) % p.fields.length]) }
  const title = fit(album.title, 760, { max: 66, min: 30, lines: 2 })
  const base = (upper ? 270 : 300) - (title.lines.length - 1) * title.size * 1.08
  const kind = joinMeta(discs.length > 1 ? `${index + 1}/${discs.length}` : '', disc.title?.trim() || DISC_FORMAT_MARK[getDiscFormat(disc)].split(' · ')[0], album.year)
  return sheet(album, 'glow', 'data-cd-disc="glow"', 1200, 1200, `<defs><mask id="disc-print"><circle cx="600" cy="600" r="${outer}" fill="white"/><circle cx="600" cy="600" r="${hole}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">${lights(own, 'g', 0, 0, 1200, 1200, [...weather(own, 1200, 1200), { x: 600, y: 600, radius: 300, color: p.sun, core: 0.4, power: 0.9 }])}
      <g fill="${p.ink}">${block(title, 600, base, quiet, 1.08)}
        ${upper ? text(clip(album.artist, 32, 800), 600, 326, 32, { ...quiet, opacity: 0.85 }) : text(clip(album.artist, 36, 760), 600, 926, 36, quiet) + text(clip(kind, 23, 640), 600, 976, 23, { ...quiet, opacity: 0.85 })}</g>
    </g>`)
}

function obi(album: Details, p: Press): string {
  const { rear, depth, front: face, height, width } = stripSize(album)
  const message = album.obiText?.trim() || DISC_FORMAT_MARK[getDiscFormat(discsOf(album)[0])].split(' · ')[0]
  const centre = rear + depth + face / 2
  const note = (value: string, x: number, y: number, wide: number, size: number) => block(fit(value, wide, { max: size, min: size * 0.55, lines: 2 }), x, y, quiet)
  const length = height * 0.6
  return sheet(album, 'glow', 'data-cd-obi="glow"', width, height, `${lights(p, 'g', 0, 0, width, height, [...weather(p, width, height), ...sun(p, centre, height * 0.84, Math.min(110, face * 0.32))])}<g fill="${p.ink}">
    <g data-obi-panel="back">${rear > 120 ? note(album.artist, rear / 2, 90, rear - 40, 32) + note(album.title, rear / 2, 190, rear - 40, 26) + note(facts(album), rear / 2, height - 90, rear - 40, 20) : ''}</g>
    <g data-obi-panel="spine">${vertical(album.title, rear + depth / 2, 56, height * 0.58, { max: Math.min(62, depth * 0.58), min: Math.min(16, depth * 0.58), align: 'start' })}
      ${vertical(album.artist, rear + depth / 2, height - 50, height * 0.26, { max: Math.min(38, depth * 0.42), min: Math.min(14, depth * 0.42), align: 'end', opacity: 0.85 })}</g>
    <g data-obi-panel="front">${face > 100 ? note(message, centre, 70, face - 40, 28) : ''}
      ${vertical(album.title, centre + (face > 160 ? face * 0.1 : 0), 140, length - 40, { max: Math.min(88, face * 0.32), min: Math.min(22, face * 0.32), align: 'start' })}
      ${face > 160 ? vertical(album.artist, centre - face * 0.26, 140, length - 40, { max: Math.min(36, face * 0.13), min: Math.min(17, face * 0.13), align: 'start', opacity: 0.85 }) : ''}</g></g>`)
}

export const glowPrints: PrintStyle = (album, screen) => {
  const p = press(album, screen)
  // the shelf has not sampled the cover: spine and strip are the same with and without it
  const plain = press(album)
  return {
    front: () => front(album, p),
    back: () => back(album, p),
    inner: (side) => inner(album, p, side),
    disc: (disc) => label(album, p, disc),
    obi: () => obi(album, plain),
    spine: {
      color: plain.ground, ink: plain.ink,
      ground: (width, height) => lights(plain, 's', 0, 0, width, height, plain.fields.map((color, i) => ({ x: width / 2, y: height * [0.04, 0.96, 0.5][i], radius: height * 0.42, color, power: i === 2 ? 0.5 : 0.95 }))),
    },
  }
}
