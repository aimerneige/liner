// Every printed part of an album case: the uploaded scan where there is one,
// generated artwork in the album's colours where there is not, plus physical
// case geometry (caseType, outer mm dimensions, tray material, disc formats).
import { bookletThicknessMm, getCaseSpec, getCaseThicknessMm, getCaseType, getSpineWidthMm, isSpineWidthMm, lidProfile, SCENE_UNITS_PER_MM } from './album'
import { bookletBackTurn } from './booklet'
import { getDiscFormat } from './disc'
import { seedOf, type CoverScreen } from './coverScreen'
import { getSpineArtwork } from './generatedCover'
import { blend } from './motifs'
import { getObiLayout } from './obi'
import { stylePrints } from './styles'
import { estimateLines, getSheet, layoutWidthMm, SLIPCASE_WALL_MM } from './sheets'
import { svgUrl } from './typeset'
import type { Album as PackAlbum, AlbumArtwork, ArtworkStyle, CaseType, DiscArtwork, DiscFormat, JewelCaseConfig, TrayConfig } from './types'

export interface ObiArt {
  url: string
  /** millimetres of the unfolded strip: back flap | spine | front flap */
  backMm: number
  depthMm: number
  frontMm: number
  heightMm: number
  /** around the right edge, the front flap on the back of the case; the left spine stays bare */
  reversed?: boolean
}

/** a paper case around the whole case, open on the right: back | spine | front */
export interface SlipcaseArt {
  /** the unfolded scan; without one the cover, spine and back are repeated on it */
  url?: string
  folds: [number, number]
  wallMm: number
  /** scans of the sides above and below; without one they are plain paper in `color` */
  top?: string
  bottom?: string
  color: string
}

export interface CaseArt extends JewelCaseConfig, AlbumArtwork {
  trayColor: string
  caseType: CaseType
  blankPanels: string[]
  hasPlasticShell: boolean
  hasHinge: boolean
  hasFlipTray: boolean
  /** Lateral play under the lid tabs, as seen from the closed front. */
  bookletSeat: -1 | 0 | 1
  /** Thickness of the closed booklet in the lid; 0 in a paper case. */
  bookletMm: number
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
  /** Visible fraction of the side, independent of the unfolded scan template. */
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
  discLabel: DiscArtwork
  /** every disc's label, in order (multi-disc cases hold them on flip trays) */
  discLabels: DiscArtwork[]
  /** every disc's optical format ('cd' | 'dvd' | 'bd'), matching discLabels[] */
  discFormats: DiscFormat[]
  obiStrip?: string
  obi?: ObiArt
  slipcase?: SlipcaseArt
  color: string
  ink: string
  /** how a spine without a scan is set, and the picture printed under its type */
  spinePrint: { style: ArtworkStyle; ground?: string }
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

/** The paper of an outer case nobody chose a colour for: the case's colour, a little paler. */
export const slipcasePaper = (caseColor: string) => (isTrayColor(caseColor) ? blend(caseColor, '#e8e2d5', 0.12) : '#e8e2d5')

function slipcaseArt(album: PackAlbum, caseColor: string): SlipcaseArt | undefined {
  if (!album.slipcaseEnabled) return undefined
  const rest = {
    url: album.slipcaseUrl,
    wallMm: SLIPCASE_WALL_MM,
    top: album.slipcaseTopUrl,
    bottom: album.slipcaseBottomUrl,
    color: isTrayColor(album.slipcaseColor) ? album.slipcaseColor : slipcasePaper(caseColor),
  }
  const [a, b] = album.slipcaseFolds ?? []
  if (a !== undefined && b !== undefined && a > 0 && b > a && b < 1) return { ...rest, folds: [a, b] }
  const { layouts, heightMm } = getSheet('slipcase', album)
  const lines = estimateLines(layouts[0], layoutWidthMm(layouts[0]) / heightMm, heightMm)
  return { ...rest, folds: [lines[1], lines[2]] }
}

/**
 * Only resolve the parts visible on a shelf. Disc and insert SVGs can wait until the case is opened.
 * `screen` is the sampled cover some styles print; the spine itself needs none.
 */
export function spineArt(album: PackAlbum, screen?: CoverScreen | null) {
  const prints = stylePrints(album, screen)
  const caseType = getCaseType(album)
  const spec = getCaseSpec(album)
  const thicknessMm = getCaseThicknessMm(album)
  const spineWidthMm = getSpineWidthMm(album)
  let obi: ObiArt | undefined
  const blankPanels = album.blankPanels ?? []
  if (album.obiEnabled) {
    const l = getObiLayout(album)
    obi = { url: album.obiUrl || prints.obi(), backMm: mm(l.backWidth), depthMm: mm(l.depth), frontMm: mm(l.frontWidth), heightMm: mm(l.height), reversed: album.obiReversed }
  }
  const { spine } = prints
  // The fold stands between two panels of equal thickness. Automatic artwork
  // fills that room; a fold of a given width is centred in it.
  const roomMm = thicknessMm - 2 * lidProfile(thicknessMm).rimMm
  const visibleMm = !spec.hasPlasticShell ? thicknessMm
    : isSpineWidthMm(album.spineWidthMm) ? Math.min(spineWidthMm, roomMm)
    : roomMm
  const [paperWidth, paperHeight] = [visibleMm * 10, spec.spineHeightMm * 10]
  const ground = spine.ground?.(paperWidth, paperHeight)
  return {
    caseType,
    blankPanels,
    hasPlasticShell: spec.hasPlasticShell,
    hasHinge: spec.hasHinge,
    widthMm: spec.widthMm,
    heightMm: spec.heightMm,
    thicknessMm,
    spineWidthMm,
    spinePaper: visibleMm / thicknessMm,
    spineUpload: album.spineUrl,
    spineRightUpload: album.rightSpineUrl,
    year: album.year,
    artist: album.artist,
    title: album.title,
    obi,
    slipcase: slipcaseArt(album, spine.color),
    color: spine.color,
    ink: spine.ink,
    spinePrint: {
      style: album.artworkStyle ?? 'geometric',
      ground: ground && svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${paperWidth}" height="${paperHeight}" viewBox="0 0 ${paperWidth} ${paperHeight}" preserveAspectRatio="none">${ground}</svg>`),
    } satisfies CaseArt['spinePrint'],
  }
}

/** Covers included. A folded poster is thin; a booklet nobody has scanned gets an ordinary number of pages. */
function bookletPages({ bookletFormat, bookletPageCount = 0 }: PackAlbum) {
  if (bookletFormat === 'sheet') return Math.max(4, bookletPageCount)
  return bookletPageCount ? bookletPageCount + 2 : 12
}

export function caseArt(album: PackAlbum, discIndex = 0, screen?: CoverScreen | null): CaseArt {
  const prints = stylePrints(album, screen)
  const discs = album.discs?.length ? album.discs : [{ id: album.id, tracks: [] }]
  const spine = spineArt(album, screen)
  const discLabels = discs.map((disc, i) => {
    if (album.blankDiscs?.includes(disc.no ?? i + 1) && getDiscFormat(disc) === 'cd') {
      return { recordable: true as const, no: discs.length > 1 ? disc.no ?? i + 1 : undefined }
    }
    return disc.labelUrl || prints.disc(disc)
  })
  const spineSheet = (side: 'left' | 'right') => getSpineArtwork({ ...album, color: spine.color, ink: spine.ink }, side, prints.spine.ground)
  return {
    ...spine,
    ...resolveTray(album),
    hasFlipTray: discLabels.length > 1,
    // Keep one physical position through page turns, edits and view changes.
    bookletSeat: spine.hasPlasticShell ? ([-1, 0, 1] as const)[seedOf(album.id) % 3] : 0,
    bookletMm: spine.hasPlasticShell ? bookletThicknessMm(spine.thicknessMm, bookletPages(album)) : 0,
    frontCover: spine.blankPanels.includes('front') ? '' : album.frontCoverUrl || album.coverUrl || prints.front(),
    insideFrontCover: spine.blankPanels.includes('booklet_back') ? '' : album.bookletBackUrl || prints.inner('booklet'),
    insideFrontCoverTurn: getCaseSpec(album).hasPlasticShell ? bookletBackTurn(album) : 0,
    backInlay: spine.blankPanels.includes('back') ? '' : album.backCoverUrl || prints.back(),
    innerInlay: spine.blankPanels.includes('back_inside') ? '' : album.backInsideUrl || prints.inner('back'),
    hasInnerInlayUpload: Boolean(album.backInsideUrl),
    spineInlay: spine.blankPanels.includes('spine') ? '' : spineSheet('left'),
    rightSpineInlay: spine.blankPanels.includes('spine_right') ? '' : spineSheet('right'),
    spineInsideUpload: album.spineInsideUrl,
    spineRightInsideUpload: album.rightSpineInsideUrl,
    obiStrip: spine.obi?.url,
    discLabel: discLabels[Math.min(discIndex, discLabels.length - 1)],
    discLabels,
    discFormats: discs.map((d) => getDiscFormat(d)),
  }
}
