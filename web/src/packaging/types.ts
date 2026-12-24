export interface Track {
  id: string
  title: string
  duration?: string
  audio?: Blob
  audioName?: string
}
export type DiscFormat = 'cd' | 'dvd' | 'bd'
export type CaseType = 'jewel' | 'slim' | 'fatbox' | 'digipak' | 'sleeve'
export type TrayType = 'clear' | 'solid'

export interface JewelCaseConfig {
  /** 'clear' = Clear Tray + Smooth Clear Spine; 'solid' = Solid Tray + Ribbed Spine */
  trayType: TrayType
  /** 仅 trayType === 'solid' 时生效，如 '#1a1a1a' */
  trayColor?: string
  /** 是否为 2CD / 多碟翻页托盘 */
  hasFlipTray?: boolean
}

export interface TrayConfig {
  trayType: TrayType
  trayColor: string
}

export type DiscArtwork = string | { recordable: true; no?: number }

export interface AlbumArtwork {
  /** 盒子正面印刷 (Booklet 正面)，缺省为专辑封面 */
  frontCover: string
  /** 前盖内侧 (Booklet 背面) */
  insideFrontCover?: string
  /** 封底背卡外侧 (Tray Card) */
  backInlay: string
  /** 封底背卡内侧 (透明托盘底图) */
  innerInlay?: string
  /** 侧脊印刷面 */
  spineInlay?: string
  /** 侧标/腰封 (可选) */
  obiStrip?: string
  /** 光盘盘面贴图数组 */
  discLabels: DiscArtwork[]
}

export interface AlbumDisc {
  no?: number
  id: string
  title?: string
  /** 光盘类型，缺省为 CD。 */
  format?: DiscFormat
  labelUrl?: string
  tracks: Track[]
}
export type BookletFormat = 'booklet' | 'accordion' | 'sheet'
/** 'side': bound / folded at a vertical edge (default); 'top': pages turn up, panels unfold downward */
export type BookletOpening = 'side' | 'top'
export interface ObiDimensions {
  frontWidthMm?: number
  backWidthMm?: number
  /** OBI 侧脊折面宽度（mm）；缺省跟随专辑外盒实际厚度。 */
  spineWidthMm?: number
  /** OBI 高度（mm）；宝丽盒缺省 121 mm，纸盒/纸套缺省 125 mm。 */
  heightMm?: number
}
export type ArtworkTheme = 'dusk' | 'orbit' | 'arch' | 'waves' | 'tiles' | 'sunburst' | 'grid' | 'stripes' | 'bloom' | 'horizon' | 'monolith'
export type ArtworkPalette = 'cream' | 'clay' | 'forest' | 'ocean' | 'midnight' | 'mustard' | 'rose' | 'sage' | 'charcoal' | 'coverLight' | 'coverDark'
/**
 * how missing sheets are designed: 'geometric' motifs; the cover itself screened
 * in spot colours; a studio's track sheet; a ring for every track; traditional
 * patterned paper; or soft light in the colours of the cover
 */
export const ARTWORK_STYLES = ['geometric', 'halftone', 'tape', 'rings', 'washi', 'glow'] as const
export type ArtworkStyle = (typeof ARTWORK_STYLES)[number]
/** what the halftone style breaks the picture into */
export type ArtworkScreen = 'dots' | 'lines' | 'rings'
/** the paper of the washi style */
export type ArtworkPattern = 'seigaiha' | 'asanoha' | 'shippo' | 'yagasuri' | 'ichimatsu' | 'kikko'
export interface Album extends Partial<TrayConfig> {
  id: string
  title: string
  artist: string
  artists?: string[]
  year: number
  genre: string
  coverUrl: string
  /** the printed front of the case (booklet front); without one coverUrl is printed there */
  frontCoverUrl?: string
  bookletBackUrl?: string
  /** scanned pages between the covers */
  bookletPageCount?: number
  /** 'booklet' 为骑马钉小册子（默认），'sheet' 为折叠海报。 */
  bookletFormat?: BookletFormat
  bookletOpens?: BookletOpening
  /** degrees the booklet's back is turned inside the lid; absent: see bookletBackTurn */
  bookletBackTurn?: number
  backCoverUrl?: string
  backInsideUrl?: string
  spineUrl?: string
  rightSpineUrl?: string
  /** inside faces of the back insert's spines, seen in the open case */
  spineInsideUrl?: string
  rightSpineInsideUrl?: string
  caseType?: CaseType
  spineWidthMm?: number
  caseThicknessMm?: number
  obiUrl?: string
  obiEnabled?: boolean
  /** put on the other way round: over the opening edge, its front on the back of the case */
  obiReversed?: boolean
  obiText?: string
  obiDimensions?: ObiDimensions
  slipcaseEnabled?: boolean
  slipcaseUrl?: string
  slipcaseFolds?: [number, number]
  slipcaseTopUrl?: string
  slipcaseBottomUrl?: string
  slipcaseColor?: string
  color: string
  ink: string
  artworkStyle?: ArtworkStyle
  artworkScreen?: ArtworkScreen
  artworkPattern?: ArtworkPattern
  blankPanels?: string[]
  blankDiscs?: number[]
  artworkTheme?: ArtworkTheme
  artworkPalette?: ArtworkPalette
  /** 从上传封面取出的三个主要色调，供“封面浅色/深色”配色使用。 */
  coverSwatches?: string[]
  shelfId: string
  order: number
  tracks: Track[]
  discs?: AlbumDisc[]
}
