// Every printed part of an album case: the uploaded scan where there is one,
// generated artwork in the album's colours where there is not, plus physical
// case geometry (caseType, outer mm dimensions, tray material, disc formats).
import { getCaseSpec, getCaseThicknessMm, getCaseType, getSpineWidthMm, SCENE_UNITS_PER_MM } from './album'
import { getDiscFormat } from './disc'
import { getBackCoverArtwork, getDiscArtwork, getInnerArtwork, getObiArtwork, getSpineArtwork } from './generatedCover'
import { getObiLayout } from './obi'
import type { Album as PackAlbum, CaseType, DiscFormat, TrayConfig } from './types'

export interface ObiArt {
  url: string
  /** millimetres of the unfolded strip: back flap | spine | front flap */
  backMm: number
  depthMm: number
  frontMm: number
  heightMm: number
}

export interface CaseArt extends TrayConfig {
  caseType: CaseType
  hasPlasticShell: boolean
  hasHinge: boolean
  widthMm: number
  heightMm: number
  thicknessMm: number
  spineWidthMm: number
  cover: string
  back: string
  spine: string
  spineRight: string
  /** spine paper width as a fraction of the outer case thickness (clamped to <= 1) */
  spinePaper: number
  /** uploaded spine scans; without one the spine is set as text (SVG vertical text mangles mixed scripts) */
  spineUpload?: string
  spineRightUpload?: string
  year: number
  artist: string
  title: string
  disc: string
  /** every disc's label, in order (multi-disc cases hold them on flip trays) */
  discs: string[]
  /** every disc's optical format ('cd' | 'dvd' | 'bd'), matching discs[] */
  discFormats: DiscFormat[]
  backInside: string
  hasBackInsideUpload: boolean
  bookletBack: string
  obi?: ObiArt
  color: string
  ink: string
}

const mm = (units: number) => units / SCENE_UNITS_PER_MM

export const DEFAULT_TRAY_COLOR = '#1a1a1a'

// An alpha channel or an invalid CSS colour would break the opaque material.
export function isTrayColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

export function resolveTray({ trayType, trayColor }: Partial<TrayConfig>): TrayConfig {
  return {
    trayType: trayType === 'solid' ? 'solid' : 'clear',
    trayColor: isTrayColor(trayColor) ? trayColor : DEFAULT_TRAY_COLOR,
  }
}

/** Only resolve the parts visible on a shelf. Disc and insert SVGs can wait until the case is opened. */
export function spineArt(album: PackAlbum) {
  const caseType = getCaseType(album)
  const spec = getCaseSpec(album)
  const thicknessMm = getCaseThicknessMm(album)
  const spineWidthMm = getSpineWidthMm(album)
  let obi: ObiArt | undefined
  if (album.obiEnabled) {
    const l = getObiLayout(album)
    obi = { url: getObiArtwork(album), backMm: mm(l.backWidth), depthMm: mm(l.depth), frontMm: mm(l.frontWidth), heightMm: mm(l.height) }
  }
  return {
    caseType,
    hasPlasticShell: spec.hasPlasticShell,
    hasHinge: spec.hasHinge,
    widthMm: spec.widthMm,
    heightMm: spec.heightMm,
    thicknessMm,
    spineWidthMm,
    spinePaper: spec.hasPlasticShell ? Math.min(1, spineWidthMm / Math.max(0.1, thicknessMm)) : 1,
    spineUpload: album.spineUrl,
    spineRightUpload: album.rightSpineUrl,
    year: album.year,
    artist: album.artist,
    title: album.title,
    obi,
    color: album.color,
    ink: album.ink,
  }
}

export function caseArt(album: PackAlbum, discIndex = 0): CaseArt {
  const discs = album.discs?.length ? album.discs : [{ id: album.id, tracks: [] }]
  const labels = discs.map((disc) => getDiscArtwork(album, disc))
  return {
    ...spineArt(album),
    ...resolveTray(album),
    cover: album.coverUrl,
    back: getBackCoverArtwork(album),
    spine: getSpineArtwork(album, 'left'),
    spineRight: getSpineArtwork(album, 'right'),
    disc: labels[Math.min(discIndex, labels.length - 1)],
    discs: labels,
    discFormats: discs.map((d) => getDiscFormat(d)),
    backInside: getInnerArtwork(album, 'back'),
    hasBackInsideUpload: Boolean(album.backInsideUrl),
    bookletBack: getInnerArtwork(album, 'booklet'),
  }
}
