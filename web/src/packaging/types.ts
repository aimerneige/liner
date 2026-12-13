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
export interface TrayConfig {
  trayType: TrayType
  trayColor: string
}

export interface AlbumDisc {
  id: string
  title?: string
  /** 光盘类型，缺省为 CD。 */
  format?: DiscFormat
  labelUrl?: string
  tracks: Track[]
}
export interface BookletPage {
  id: string
  title: string
  text: string
  imageUrl?: string
}
export type BookletFormat = 'booklet' | 'sheet'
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
export interface Album extends Partial<TrayConfig> {
  id: string
  title: string
  artist: string
  artists?: string[]
  year: number
  genre: string
  coverUrl: string
  bookletBackUrl?: string
  bookletPages?: BookletPage[]
  /** 'booklet' 为骑马钉小册子（默认），'sheet' 为只有正反两面的单张插页。 */
  bookletFormat?: BookletFormat
  backCoverUrl?: string
  backInsideUrl?: string
  spineUrl?: string
  rightSpineUrl?: string
  caseType?: CaseType
  spineWidthMm?: number
  caseThicknessMm?: number
  obiUrl?: string
  obiEnabled?: boolean
  obiText?: string
  obiDimensions?: ObiDimensions
  color: string
  ink: string
  artworkTheme?: ArtworkTheme
  artworkPalette?: ArtworkPalette
  /** 从上传封面取出的三个主要色调，供“封面浅色/深色”配色使用。 */
  coverSwatches?: string[]
  shelfId: string
  order: number
  tracks: Track[]
  discs?: AlbumDisc[]
}
