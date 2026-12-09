// Every printed part of a jewel case for one album: the uploaded scan where
// there is one, generated artwork in the album's colours where there is not.
import { SCENE_UNITS_PER_MM } from './album'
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
  disc: string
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
    disc: getDiscArtwork(album, disc),
    backInside: getInnerArtwork(album, 'back'),
    bookletBack: getInnerArtwork(album, 'booklet'),
    obi,
    color: album.color,
    ink: album.ink,
  }
}
