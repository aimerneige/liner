// Every printed part of an album case: the uploaded scan where there is one,
// generated artwork in the album's colours where there is not, plus physical
// case geometry (caseType, outer mm dimensions, tray finish, disc formats).
import { getCaseSpec, getCaseThicknessMm, getCaseType, getSpineWidthMm, SCENE_UNITS_PER_MM } from './album'
import { getDiscFormat } from './disc'
import { getBackCoverArtwork, getDiscArtwork, getInnerArtwork, getObiArtwork, getSpineArtwork } from './generatedCover'
import { getObiLayout } from './obi'
import type { Album as PackAlbum, CaseType, DiscFormat, TrayStyle } from './types'

export interface ObiArt {
  url: string
  /** millimetres of the unfolded strip: back flap | spine | front flap */
  backMm: number
  depthMm: number
  frontMm: number
  heightMm: number
}

export interface CaseArt {
  caseType: CaseType
  /** resolved tray material: 'clear' | 'dark' | 'white' | 'colored' */
  trayFinish: Exclude<TrayStyle, 'auto'>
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

export function resolveTrayFinish(album: Pick<PackAlbum, 'trayStyle' | 'backInsideUrl' | 'caseType'>): Exclude<TrayStyle, 'auto'> {
  if (album.trayStyle && album.trayStyle !== 'auto') return album.trayStyle
  if (album.backInsideUrl) return 'clear'
  // Modern standard jewel & digipak trays default to translucent smoky-clear so
  // generated/uploaded tray cards show through; classic slim/fatbox look great too.
  return 'clear'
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
    trayFinish: resolveTrayFinish(album),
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
