export interface Track {
  id: string
  title: string
  duration?: string
  audio?: Blob
  audioName?: string
}
export type DiscFormat = 'cd' | 'dvd' | 'bd'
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
}
export type ArtworkTheme = 'dusk' | 'orbit' | 'arch' | 'waves' | 'tiles' | 'sunburst' | 'grid' | 'stripes' | 'bloom' | 'horizon' | 'monolith'
export type ArtworkPalette = 'cream' | 'clay' | 'forest' | 'ocean' | 'midnight' | 'mustard' | 'rose' | 'sage' | 'charcoal' | 'coverLight' | 'coverDark'
/** Liner: where a cabinet album comes from, used to save edits back. */
export interface LinerSource {
  /** full detail loaded (discs, tracks, packaging artwork, booklet) */
  detailed: boolean
  /** Navidrome's cover, used when no cover is uploaded or generated */
  navidromeCoverUrl: string
  original: { title: string; artist: string; year?: number; genre?: string }
  notes: string
  obiText: string
  /** uploaded assets by slot: cover, back, spine, spine_right, back_inside, booklet_back, obi, disc:N */
  assets: Record<string, { id: number; url: string }>
  /** Navidrome disc number of each disc, in order */
  discNos: number[]
  canEdit: boolean
}
export interface Album {
  /** Liner source data; absent only in tests and samples */
  liner?: LinerSource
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
  spineWidthMm?: number
  caseThicknessMm?: number
  obiUrl?: string
  obiEnabled?: boolean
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
