// Every printed part of a jewel case for one album: the uploaded scan where
// there is one, generated artwork in the album's colours where there is not.
import { getSpineWidthMm, SCENE_UNITS_PER_MM, STANDARD_CASE_THICKNESS_MM } from './album'
import { getBackCoverArtwork, getDiscArtwork, getInnerArtwork, getObiArtwork, getSpineArtwork } from './generatedCover'
import { getObiLayout } from './obi'
import type { Album as PackAlbum } from './types'

export interface ObiArt {
  url: string
  /** millimetres of the unfolded strip: back flap | spine | front flap */
  backMm: number
  depthMm: number
  frontMm: number
  heightMm: number
}

export interface CaseArt {
  cover: string
  back: string
  spine: string
  spineRight: string
  /** spine paper width as a fraction of the case thickness (may exceed 1) */
  spinePaper: number
  /** uploaded spine scans; without one the spine is set as text (SVG vertical text mangles mixed scripts) */
  spineUpload?: string
  spineRightUpload?: string
  artist: string
  title: string
  disc: string
  /** every disc's label, in order (multi-disc cases hold them on flip trays) */
  discs: string[]
  backInside: string
  bookletBack: string
  obi?: ObiArt
  color: string
  ink: string
}

const mm = (units: number) => units / SCENE_UNITS_PER_MM

export function caseArt(album: PackAlbum, discIndex = 0): CaseArt {
  const discs = album.discs?.length ? album.discs : [{ id: album.id, tracks: [] }]
  const disc = discs[Math.min(discIndex, discs.length - 1)]
  let obi: ObiArt | undefined
  if (album.obiEnabled) {
    const l = getObiLayout(album)
    obi = { url: getObiArtwork(album), backMm: mm(l.backWidth), depthMm: mm(l.depth), frontMm: mm(l.frontWidth), heightMm: mm(l.height) }
  }
  return {
    cover: album.coverUrl,
    back: getBackCoverArtwork(album),
    spine: getSpineArtwork(album, 'left'),
    spineRight: getSpineArtwork(album, 'right'),
    spinePaper: getSpineWidthMm(album) / STANDARD_CASE_THICKNESS_MM,
    spineUpload: album.spineUrl,
    spineRightUpload: album.rightSpineUrl,
    artist: album.artist,
    title: album.title,
    disc: getDiscArtwork(album, disc),
    discs: discs.map((d) => getDiscArtwork(album, d)),
    backInside: getInnerArtwork(album, 'back'),
    bookletBack: getInnerArtwork(album, 'booklet'),
    obi,
    color: album.color,
    ink: album.ink,
  }
}
