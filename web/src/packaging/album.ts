import type { Album, AlbumDisc, CaseType } from './types'

export const MIN_SPINE_WIDTH_MM = 2
export const MAX_SPINE_WIDTH_MM = 60
export const MIN_CASE_THICKNESS_MM = 2
export const MAX_CASE_THICKNESS_MM = 60
export const SPINE_HEIGHT_MM = 118
// Printed title size, independent of the plastic housing and visible fold width.
export const SPINE_TYPE_MM = 7.5 * 25.4 / 72
export const DEFAULT_SPINE_WIDTH_MM = 6.5
export const STANDARD_CASE_THICKNESS_MM = 10.4
// Front-facing raised strip, independent of the folded spine paper.
export const TRAY_SPINE_MM = 13
// The four half-round tabs and the tray notches share the disc centre.
export const BOOKLET_TAB_OFFSET_MM = 40
export const BOOKLET_TAB_DIAMETER_MM = 10
export const LID_WALL_MM = 1.15
export const LID_CLEARANCE_MM = .15

/**
 * The layers of a moulded lid in mm, from its front inwards. The front panel and
 * the back of the base are equally thick. The gap behind the panel holds the
 * booklet and is as deep as the relief slots through the side walls: the core
 * that leaves a slot also shapes the underside of the tab next to it.
 */
export function lidProfile(thicknessMm: number) {
  const flangeMm = thicknessMm * .91
  return {
    flangeMm,
    rimMm: Math.min(1.4, flangeMm * .14),
    slotMm: Math.min(1.7, thicknessMm * .155),
    tabMm: Math.min(.85, thicknessMm * .085),
  }
}

/** How thick a booklet lies in the lid: two pages to a leaf, never more than fits under the tabs. */
export function bookletThicknessMm(thicknessMm: number, pages: number) {
  const { slotMm } = lidProfile(thicknessMm)
  return Math.max(Math.min(.35, slotMm * .6), Math.min(slotMm * .94, pages / 2 * .14))
}

/**
 * Flip trays and the raised spine they hang on, in mm: x from the left edge of
 * the case, depths from its front. The axis runs inside that spine, just under
 * its top and close to its inner edge. Each tray reaches it with an arm at
 * either end, through a slot in the spine (EP 0923079, figs. 5 to 14). A turned
 * tray therefore comes to lie on top of the spine, and one axis serves them all:
 * the further back a tray, the higher it ends up on the pile.
 */
export function flipTrayProfile(thicknessMm: number, trays: number, baseDisc: boolean, paper = false) {
  const { rimMm, slotMm, tabMm } = lidProfile(thicknessMm)
  const scale = Math.min(1, thicknessMm / 10.4)
  // the trays fill the room between the lid tabs and the back card, or the odd disc in the base
  const frontMm = rimMm + slotMm + tabMm + .15
  const floorMm = thicknessMm - rimMm - .35
  const pitchMm = Math.min(4.3, (floorMm - (baseDisc ? Math.min(2.8, thicknessMm * .2) : 0) - frontMm) / trays)
  // a paper case has no spine of plastic: there the trays bring a narrow one
  const topMm = paper ? thicknessMm * .1 : 0
  const leftMm = paper ? .5 : LID_WALL_MM
  const edgeMm = paper ? 5.4 : TRAY_SPINE_MM - .4
  const slope = paper ? .15 : Math.min(.303, 2.9 / (floorMm - topMm))
  return {
    pitchMm,
    trayMm: pitchMm * .94,
    /** depth of the front of the first tray; the others follow behind it */
    frontMm,
    floorMm,
    scale,
    axisX: edgeMm - 1.25 * scale,
    axisDepth: Math.min(topMm + 1.8 * scale, (frontMm + topMm) / 2 - .1),
    spine: {
      leftMm,
      topMm,
      /** its top ends here, and the side towards the disc leans out by `slope` */
      edgeMm,
      slope,
    },
  }
}

// 纸张的 118 mm 对应 300 场景单位，盒体和内部纸张共用此换算比例。
export const SCENE_UNITS_PER_MM = 300 / SPINE_HEIGHT_MM
export const CASE_WIDTH = 142 * SCENE_UNITS_PER_MM
export const CASE_HEIGHT = 125 * SCENE_UNITS_PER_MM
export const STANDARD_CASE_DEPTH = STANDARD_CASE_THICKNESS_MM * SCENE_UNITS_PER_MM

export interface CaseSpec {
  type: CaseType
  widthMm: number
  heightMm: number
  defaultThicknessMm: number
  defaultSpinePaperMm: number
  spineHeightMm: number
  coverAspect: readonly [number, number]
  backAspect: readonly [number, number]
  /** 是否有透明亚克力/聚苯乙烯外壳（纸盒 Digipak 与纸套 Sleeve 为纯卡纸外封） */
  hasPlasticShell: boolean
  /** 正面左侧是否有独立的托盘凸脊 */
  hasHinge: boolean
}

export const CASE_TYPES: readonly CaseType[] = ['jewel', 'slim', 'fatbox', 'digipak', 'sleeve'] as const

export const CASE_SPECS: Record<CaseType, CaseSpec> = {
  jewel: {
    type: 'jewel',
    widthMm: 142,
    heightMm: 125,
    defaultThicknessMm: STANDARD_CASE_THICKNESS_MM,
    defaultSpinePaperMm: DEFAULT_SPINE_WIDTH_MM,
    spineHeightMm: 118,
    coverAspect: [120, 120],
    backAspect: [138, 118],
    hasPlasticShell: true,
    hasHinge: true,
  },
  slim: {
    type: 'slim',
    widthMm: 142,
    heightMm: 125,
    defaultThicknessMm: 5.2,
    defaultSpinePaperMm: 4.2,
    spineHeightMm: 118,
    coverAspect: [120, 120],
    backAspect: [138, 118],
    hasPlasticShell: true,
    hasHinge: true,
  },
  fatbox: {
    type: 'fatbox',
    widthMm: 142,
    heightMm: 125,
    defaultThicknessMm: 24.0,
    defaultSpinePaperMm: 21.0,
    spineHeightMm: 118,
    coverAspect: [120, 120],
    backAspect: [138, 118],
    hasPlasticShell: true,
    hasHinge: true,
  },
  digipak: {
    type: 'digipak',
    widthMm: 140,
    heightMm: 125,
    defaultThicknessMm: 8.0,
    defaultSpinePaperMm: 8.0,
    spineHeightMm: 125,
    coverAspect: [140, 125],
    backAspect: [140, 125],
    hasPlasticShell: false,
    hasHinge: false,
  },
  sleeve: {
    type: 'sleeve',
    widthMm: 125,
    heightMm: 125,
    defaultThicknessMm: 4.0,
    defaultSpinePaperMm: 4.0,
    spineHeightMm: 125,
    coverAspect: [125, 125],
    backAspect: [125, 125],
    hasPlasticShell: false,
    hasHinge: false,
  },
}

export interface ThicknessPreset {
  id: string
  label: string
  mm: number
  hint: string
}

export const THICKNESS_PRESETS: readonly ThicknessPreset[] = [
  { id: 'sleeve', label: '纸套 4.0', mm: 4.0, hint: 'Mini-LP / 单张卡纸封套' },
  { id: 'slim', label: '薄盒 5.2', mm: 5.2, hint: 'Slim 单曲薄盒' },
  { id: 'jcard', label: '单曲 7.0', mm: 7.0, hint: 'J-Card Maxi 单曲盒' },
  { id: 'digipak', label: '纸盒 8.0', mm: 8.0, hint: '常见单碟 Digipak' },
  { id: 'standard', label: '标准 10.4', mm: 10.4, hint: '标准 1–2CD 宝丽盒' },
  { id: 'deluxe', label: '限定 15.0', mm: 15.0, hint: '初回 CD+DVD/BD 厚装' },
  { id: 'fatbox', label: 'Fatbox 24.0', mm: 24.0, hint: '经典 2–4CD 双腔厚盒' },
  { id: 'boxset', label: '礼盒 36.0', mm: 36.0, hint: '多碟 Box Set 收纳盒' },
] as const

export function hasObi(album: Pick<Album, 'obiEnabled' | 'obiUrl'>): boolean {
  return album.obiEnabled ?? Boolean(album.obiUrl)
}

export function getCaseType(album: Pick<Album, 'caseType'>): CaseType {
  return album.caseType && (CASE_TYPES as readonly string[]).includes(album.caseType) ? album.caseType : 'jewel'
}

export function getCaseSpec(album: Pick<Album, 'caseType'>): CaseSpec {
  return CASE_SPECS[getCaseType(album)]
}

/** The back sheet is centred in the whole case, the disc only in the tray. */
export function discCenterOnInlayMm(album: Pick<Album, 'caseType'>): number {
  const { backAspect, hasHinge } = getCaseSpec(album)
  return (backAspect[0] + (hasHinge ? TRAY_SPINE_MM : 0)) / 2
}

export function getSpineHeightMm(album: Pick<Album, 'caseType'>): number {
  return getCaseSpec(album).spineHeightMm
}

export function isSpineWidthMm(width: unknown): width is number {
  return typeof width === 'number' && Number.isFinite(width) && width >= MIN_SPINE_WIDTH_MM && width <= MAX_SPINE_WIDTH_MM
}

export function clampSpineWidthMm(width: number): number {
  return Math.max(MIN_SPINE_WIDTH_MM, Math.min(MAX_SPINE_WIDTH_MM, Math.round(width * 10) / 10))
}

export function isCaseThicknessMm(thickness: unknown): thickness is number {
  return typeof thickness === 'number' && Number.isFinite(thickness) && thickness >= MIN_CASE_THICKNESS_MM && thickness <= MAX_CASE_THICKNESS_MM
}

export function clampCaseThicknessMm(thickness: number): number {
  return Math.max(MIN_CASE_THICKNESS_MM, Math.min(MAX_CASE_THICKNESS_MM, Math.round(thickness * 10) / 10))
}

export function getAlbumDiscs(album: Album): AlbumDisc[] {
  return album.discs?.length
    ? album.discs
    : [{ id: `${album.id}-disc-1`, tracks: album.tracks }]
}

export function getDefaultCaseThicknessMm(album: Pick<Album, 'caseType' | 'discs'>): number {
  const spec = getCaseSpec(album)
  const discCount = album.discs?.length ?? 1
  if (spec.type === 'digipak') {
    return discCount >= 3 ? 14.0 : discCount === 2 ? 10.5 : spec.defaultThicknessMm
  }
  if (spec.type === 'sleeve') {
    return discCount >= 2 ? 6.0 : spec.defaultThicknessMm
  }
  if (spec.type === 'fatbox') {
    return discCount >= 5 ? 30.0 : spec.defaultThicknessMm
  }
  return spec.defaultThicknessMm
}

export function getCaseThicknessMm(album: Pick<Album, 'caseType' | 'discs' | 'caseThicknessMm' | 'spineWidthMm'>): number {
  if (isCaseThicknessMm(album.caseThicknessMm)) {
    return clampCaseThicknessMm(album.caseThicknessMm)
  }
  const spec = getCaseSpec(album)
  const base = getDefaultCaseThicknessMm(album)
  if (!spec.hasPlasticShell) {
    // 纸盒与纸套没有独立塑料外壳，侧脊宽度即整盒厚度。
    return isSpineWidthMm(album.spineWidthMm) ? clampCaseThicknessMm(album.spineWidthMm) : base
  }
  // 塑料盒未显式指定外盒厚度时，若上传或设置了更宽的侧脊纸，自动撑开外壳避免侧脊被截断。
  if (isSpineWidthMm(album.spineWidthMm) && album.spineWidthMm > base) {
    return clampCaseThicknessMm(album.spineWidthMm)
  }
  return base
}

export function getCaseDepth(album: Pick<Album, 'caseType' | 'discs' | 'caseThicknessMm' | 'spineWidthMm'>): number {
  return getCaseThicknessMm(album) * SCENE_UNITS_PER_MM
}

export function getSpineWidthMm(album: Pick<Album, 'caseType' | 'discs' | 'spineWidthMm' | 'caseThicknessMm'>): number {
  const spec = getCaseSpec(album)
  if (isSpineWidthMm(album.spineWidthMm)) {
    return clampSpineWidthMm(album.spineWidthMm)
  }
  if (!spec.hasPlasticShell) {
    return getCaseThicknessMm(album)
  }
  if (isCaseThicknessMm(album.caseThicknessMm)) {
    const t = clampCaseThicknessMm(album.caseThicknessMm)
    if (t >= 14) return clampSpineWidthMm(t - 2.5)
    if (t <= 7.5) return clampSpineWidthMm(Math.max(MIN_SPINE_WIDTH_MM, t - 1))
  }
  return spec.defaultSpinePaperMm
}

export function getSpineDepth(album: Pick<Album, 'caseType' | 'discs' | 'spineWidthMm' | 'caseThicknessMm'>): number {
  return getSpineWidthMm(album) * SCENE_UNITS_PER_MM
}

export function withDiscCount(album: Album, count: number): Album {
  const previous = getAlbumDiscs(album)
  if (previous.length === count) return album
  const discs = resizeDiscs(previous, album.id, count)
  return { ...album, discs, tracks: discs.flatMap((disc) => disc.tracks) }
}

export function resizeDiscs(previous: AlbumDisc[], albumId: string, count: number): AlbumDisc[] {
  if (previous.length === count) return previous
  const discs = Array.from({ length: count }, (_, index) => ({
    ...previous[index],
    id: previous[index]?.id ?? `${albumId}-disc-${index + 1}`,
    tracks: previous[index]?.tracks ?? [],
  }))
  if (count < previous.length) {
    discs[count - 1] = {
      ...discs[count - 1],
      tracks: [
        ...discs[count - 1].tracks,
        ...previous.slice(count).flatMap((disc) => disc.tracks),
      ],
    }
  }
  return discs
}
