// Every printed part of an album case: the uploaded scan where there is one,
// generated artwork in the album's colours where there is not, plus physical
// case geometry (caseType, outer mm dimensions, tray material, disc formats).
import { getCaseSpec, getCaseThicknessMm, getCaseType, getSpineWidthMm, SCENE_UNITS_PER_MM } from './album'
import { bookletBackTurn } from './booklet'
import { getDiscFormat } from './disc'
import type { CoverScreen } from './coverScreen'
import { generateCover, getBackCoverArtwork, getDiscArtwork, getInnerArtwork, getObiArtwork, getSpineArtwork } from './generatedCover'
import { halftoneFront, halftonePrints, spotInks } from './halftone'
import { getPackagingStyle, readableOn } from './motifs'
import { getObiLayout } from './obi'
import { estimateLines, getSheet, layoutWidthMm, SLIPCASE_WALL_MM } from './sheets'
import type { Album as PackAlbum, AlbumDisc, AlbumArtwork, ArtworkStyle, CaseType, DiscFormat, JewelCaseConfig, TrayConfig } from './types'

export interface ObiArt {
  url: string
  /** millimetres of the unfolded strip: back flap | spine | front flap */
  backMm: number
  depthMm: number
  frontMm: number
  heightMm: number
}

/** a paper case around the whole case, open on the right: back | spine | front */
export interface SlipcaseArt {
  /** the unfolded scan; without one the cover, spine and back are repeated on it */
  url?: string
  folds: [number, number]
  wallMm: number
}

export interface CaseArt extends JewelCaseConfig, AlbumArtwork {
  trayColor: string
  caseType: CaseType
  hasPlasticShell: boolean
  hasHinge: boolean
  hasFlipTray: boolean
  widthMm: number
  heightMm: number
  thicknessMm: number
  spineWidthMm: number
  frontCover: string
  insideFrontCover: string
  /** clockwise degrees insideFrontCover is turned in the lid (a booklet's back; paper cases: 0) */
  insideFrontCoverTurn: number
  backInlay: string
  innerInlay: string
  hasInnerInlayUpload: boolean
  spineInlay: string
  rightSpineInlay: string
  /** spine paper width as a fraction of the outer case thickness (clamped to <= 1) */
  spinePaper: number
  /** uploaded spine scans; without one the spine is set as text (SVG vertical text mangles mixed scripts) */
  spineUpload?: string
  spineRightUpload?: string
  /** inside faces of the back insert's spines, seen through the open case's tray */
  spineInsideUpload?: string
  spineRightInsideUpload?: string
  year: number
  artist: string
  title: string
  /** currently selected disc's label artwork */
  discLabel: string
  /** every disc's label, in order (multi-disc cases hold them on flip trays) */
  discLabels: string[]
  /** every disc's optical format ('cd' | 'dvd' | 'bd'), matching discLabels[] */
  discFormats: DiscFormat[]
  obiStrip?: string
  obi?: ObiArt
  slipcase?: SlipcaseArt
  color: string
  ink: string
  /** how a spine without a scan is set; `mark` is the halftone style's coloured head */
  spinePrint: { style: ArtworkStyle; mark?: string; markInk?: string }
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

function slipcaseArt(album: PackAlbum): SlipcaseArt | undefined {
  if (!album.slipcaseEnabled) return undefined
  const [a, b] = album.slipcaseFolds ?? []
  if (a !== undefined && b !== undefined && a > 0 && b > a && b < 1) return { url: album.slipcaseUrl, folds: [a, b], wallMm: SLIPCASE_WALL_MM }
  const { layouts, heightMm } = getSheet('slipcase', album)
  const lines = estimateLines(layouts[0], layoutWidthMm(layouts[0]) / heightMm, heightMm)
  return { url: album.slipcaseUrl, folds: [lines[1], lines[2]], wallMm: SLIPCASE_WALL_MM }
}

/**
 * Only resolve the parts visible on a shelf. Disc and insert SVGs can wait until the case is opened.
 * `screen` is the sampled cover of the halftone style; the spine itself needs none.
 */
export function spineArt(album: PackAlbum, screen?: CoverScreen | null) {
  const halftone = album.artworkStyle === 'halftone'
  const caseType = getCaseType(album)
  const spec = getCaseSpec(album)
  const thicknessMm = getCaseThicknessMm(album)
  const spineWidthMm = getSpineWidthMm(album)
  let obi: ObiArt | undefined
  if (album.obiEnabled) {
    const l = getObiLayout(album)
    obi = { url: halftone ? halftonePrints(album, screen).obi() : getObiArtwork(album), backMm: mm(l.backWidth), depthMm: mm(l.depth), frontMm: mm(l.frontWidth), heightMm: mm(l.height) }
  }
  const inks = halftone ? spotInks(album, screen) : undefined
  const spinePrint: CaseArt['spinePrint'] = inks
    ? { style: 'halftone', mark: inks.spot, markInk: readableOn(inks.spot, inks.key, inks.stock) }
    : { style: 'geometric' }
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
    slipcase: slipcaseArt(album),
    color: inks?.tone ?? album.color,
    ink: inks ? readableOn(inks.tone, inks.stock, inks.key) : album.ink,
    spinePrint,
  }
}

/** The front of an album without any cover. */
function generatedFront(album: PackAlbum): string {
  if (album.artworkStyle === 'halftone') return halftoneFront(album)
  return generateCover(album, { id: getPackagingStyle(album).id, color: album.color, ink: album.ink, accent: getPackagingStyle(album).accent })
}

export function caseArt(album: PackAlbum, discIndex = 0, screen?: CoverScreen | null): CaseArt {
  const prints = album.artworkStyle === 'halftone' ? halftonePrints(album, screen) : {
    back: () => getBackCoverArtwork(album),
    inner: (side: 'booklet' | 'back') => getInnerArtwork(album, side),
    disc: (disc: AlbumDisc) => getDiscArtwork(album, disc),
  }
  const discs = album.discs?.length ? album.discs : [{ id: album.id, tracks: [] }]
  const discLabels = discs.map((disc) => prints.disc(disc))
  const spine = spineArt(album, screen)
  return {
    ...spine,
    ...resolveTray(album),
    hasFlipTray: discLabels.length > 1,
    frontCover: album.frontCoverUrl || album.coverUrl || generatedFront(album),
    insideFrontCover: prints.inner('booklet'),
    insideFrontCoverTurn: getCaseSpec(album).hasPlasticShell ? bookletBackTurn(album) : 0,
    backInlay: prints.back(),
    innerInlay: prints.inner('back'),
    hasInnerInlayUpload: Boolean(album.backInsideUrl),
    spineInlay: getSpineArtwork({ ...album, color: spine.color, ink: spine.ink }, 'left'),
    rightSpineInlay: getSpineArtwork({ ...album, color: spine.color, ink: spine.ink }, 'right'),
    spineInsideUpload: album.spineInsideUrl,
    spineRightInsideUpload: album.rightSpineInsideUrl,
    obiStrip: spine.obi?.url,
    discLabel: discLabels[Math.min(discIndex, discLabels.length - 1)],
    discLabels,
    discFormats: discs.map((d) => getDiscFormat(d)),
  }
}
