// What every print style has in common: the sheets it has to deliver, their real
// sizes (10 units = 1 mm), and what a case hides of them.
import { getCaseSpec, getCaseType } from './album'
import type { CoverScreen } from './coverScreen'
import { getDiscCountLabel } from './disc'
import { blend, contrast, type ArtworkDetails } from './motifs'
import { getObiLayout } from './obi'
import type { Album, AlbumDisc, ArtworkStyle } from './types'
import { escapeXml, joinMeta, svgUrl, textRoot, trackList, type TrackList, type TrackListOptions } from './typeset'

export type Details = ArtworkDetails & Partial<Pick<Album, 'tracks'>>

/** One album's generated sheets in one style; uploaded scans are dealt with in caseArt.ts. */
export interface StylePrints {
  /** for an album without any cover */
  front: () => string
  back: () => string
  inner: (side: 'booklet' | 'back') => string
  disc: (disc: AlbumDisc) => string
  obi: () => string
  spine: SpineDesign
}

/** The title of a spine is set by the page (SpinePaper.tsx); the style prints what is under it. */
export interface SpineDesign {
  color: string
  ink: string
  /** SVG markup for a spine of the given size */
  ground?: (width: number, height: number) => string
}

/** `screen` is the sampled cover, null when there is none, undefined until it is known. */
export type PrintStyle = (album: Details, screen?: CoverScreen | null) => StylePrints

export const HEX = /^#[\da-f]{6}$/i
export const channels = (color: string) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16))
export const chroma = (color: string) => Math.max(...channels(color)) - Math.min(...channels(color))
export const apart = (a: string, b: string) => Math.hypot(...channels(a).map((value, i) => value - channels(b)[i]))
export const baseColor = (album: Pick<Album, 'color'>) => (HEX.test(album.color) ? album.color : '#536f78')

/** The colour, moved towards black or white until it stands out enough from the ground. */
export function against(color: string, ground: string, ratio: number): string {
  const end = contrast(ground, '#000000') > contrast(ground, '#ffffff') ? '#000000' : '#ffffff'
  let out = color
  for (let i = 0; i < 16 && contrast(out, ground) < ratio; i++) out = blend(out, end, 0.14)
  return out
}

export function sheet(album: ArtworkDetails, style: ArtworkStyle, mark: string, width: number, height: number, body: string): string {
  const tracks = album.discs?.map((disc) => disc.tracks.map((track) => track.title).join('')).join('') ?? ''
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" ${mark} data-print="${style}" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist, tracks)}><title>${escapeXml(joinMeta(album.artist, album.title))}</title>${body}</svg>`)
}

export const solid = (x: number, y: number, width: number, height: number, fill: string) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"/>`
export const discsOf = (album: Details): AlbumDisc[] => album.discs?.length ? album.discs : [{ id: '', tracks: album.tracks ?? [] }]
export const facts = (album: Details) => joinMeta(album.year, getDiscCountLabel(album.discs ?? []), album.genre)
export const copyright = (album: ArtworkDetails) => ['℗ & ©', album.year || '', album.artist.trim()].filter(Boolean).join(' ')
export const discIndex = (album: ArtworkDetails, disc: AlbumDisc) => Math.max(0, (album.discs ?? []).findIndex((item) => item.id === disc.id))

/** The list in the least height that keeps it comfortable to read, up to the height there is. */
export function listWithin(discs: AlbumDisc[], width: number, heights: number[], options: TrackListOptions, comfortable = 25): TrackList {
  let list = trackList(discs, 0, 0, width, heights[0], options)
  for (const height of heights.slice(1)) {
    if (list.size >= comfortable) break
    list = trackList(discs, 0, 0, width, height, options)
  }
  return list
}
export const moved = (list: { svg: string }, x: number, y: number) => `<g transform="translate(${x} ${y})">${list.svg}</g>`

/** "3:24" or "1:02:03" in seconds */
export const seconds = (duration?: string) => (duration ?? '').split(':').reduce((sum, part) => sum * 60 + (Number(part) || 0), 0)
/** playing time of some discs, or '' when it is not known of every track */
export function playingTime(discs: AlbumDisc[]): string {
  const all = discs.flatMap((disc) => disc.tracks.map((track) => seconds(track.duration)))
  if (!all.length || all.includes(0)) return ''
  const total = all.reduce((a, b) => a + b, 0)
  const pad = (value: number) => String(value).padStart(2, '0')
  return total >= 3600 ? `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}` : `${Math.floor(total / 60)}:${pad(total % 60)}`
}

/** millimetres × 10 of a back insert or the back of a paper case */
export const backSize = (album: ArtworkDetails) => getCaseSpec(album).backAspect.map((mm) => mm * 10) as [number, number]
export const frontSize = (album: ArtworkDetails) => getCaseSpec(album).coverAspect.map((mm) => mm * 10) as [number, number]

export interface InsideArea {
  width: number
  height: number
  /** where the sheet lies in the open case, lid and tray side by side */
  left: number
  top: number
  spread: number
  /** middle of the disc, in the sheet's own units; on the lid's sheet it lies beyond the right edge */
  disc: [number, number]
}

/** The two inside sheets as they lie in the open case. */
export function insideArea(album: ArtworkDetails, side: 'booklet' | 'back'): InsideArea {
  const type = getCaseType(album)
  const [backWidth, backHeight] = backSize(album)
  const lid = getCaseSpec(album).coverAspect[0] * 10
  // the digipak holds a 126 × 115 mm card in the middle of its panel
  const [width, height, left, top] = side === 'back' ? [backWidth, backHeight, lid, 0]
    : type === 'digipak' ? [1260, 1150, 70, 50] : type === 'sleeve' ? [1250, 1250, 0, 0] : [1200, 1200, 0, 0]
  const disc = [lid + (type === 'digipak' ? 700 : type === 'sleeve' ? 625 : 774), backHeight / 2]
  return { width, height, left, top, spread: lid + backWidth, disc: [disc[0] - left, disc[1] - top] }
}

/** The unfolded strip at 10 units a millimetre. */
export function stripSize(album: ArtworkDetails) {
  const layout = getObiLayout(album)
  const scale = 10 / (300 / 118)
  const [rear, depth, front, height] = [layout.backWidth, layout.depth, layout.frontWidth, layout.height].map((value) => value * scale)
  return { rear, depth, front, height, width: rear + depth + front }
}
