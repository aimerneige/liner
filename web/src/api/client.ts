import type { BookletFormat, BookletOpening, TrayConfig } from '../packaging/types'
import type { PictureCut } from '../packaging/pictureCut'
import { serverErrorMessage } from '../i18n'

export interface Me {
  username: string
  avatarUrl?: string
  /** may change server settings and other users' access */
  isAdmin: boolean
  canEdit: boolean
  fanart?: boolean
  netease: boolean
  /** the lyric source set to go first; '' = by score alone */
  lyricsFirst?: LyricsSource | ''
  /** Now Playing looks for the lyrics of a song without any */
  autoLyrics?: boolean
  /** editors may keep Cover Art Archive scans on the server */
  scanArchive?: boolean
  /** the discs owned and wanted are kept track of */
  collection?: boolean
  /** Liner can read the music files */
  musicFolder?: boolean
  /** a Navidrome account is configured; without one there is no library */
  connected: boolean
  /** of the server: 1.2.3, or dev-<commit> when it was built from the source */
  version: string
}

export type Role = 'admin' | 'readonly'

/** a file in the server's font folder */
export interface ServerFontFace {
  id: string
  file: string
  family: string
  /** Chinese, Japanese or Korean name, when the file has one besides the English */
  localFamily?: string
  weight: number
  /** set for a variable font: weight..weightMax */
  weightMax?: number
  italic: boolean
  /** what the font is made for: zh-Hans, zh-Hant, ja, ko, latin or other */
  lang: string
  format: string
  size: number
}

/** a server font file; the id changes with the file, so it may be cached for good */
export const fontUrl = (id: string) => `/api/fonts/${encodeURIComponent(id)}`

/** a lyric font that Liner does not ship but the server can download */
export interface WebFont {
  id: string
  family: string
  /** bytes, all weights together */
  size: number
  /** URLs of its stylesheets; none until it is downloaded */
  sheets: string[]
}

export interface WebFontJob {
  running: boolean
  /** ids still to come, the one being downloaded first */
  queue: string[]
  /** bytes, all fonts of the job together */
  loaded: number
  total: number
  /** code of what ended it early */
  error?: string
}

export interface WebFontStatus {
  fonts: WebFont[]
  job: WebFontJob | null
}

/** an open Liner page and what it plays, see lib/remote.ts */
export interface PlayingDevice {
  id: string
  name: string
  mobile: boolean
  playing: boolean
  song: { id: string; title: string; artist: string; album: string; albumId: string } | null
  volume: number
}
export type DeviceCommand = 'play' | 'pause' | 'next' | 'previous' | 'volume' | 'rename'

/** what a token may do: read the library or the listening history, see what plays, control it */
export type TokenScope = 'library' | 'history' | 'playback' | 'control'

/** lets a program or device use the public API; the token itself is only told once */
export interface ApiToken {
  id: string
  name: string
  scopes: TokenScope[]
  createdAt: string
  /** a few minutes exact; missing until it is used */
  lastUsedAt?: string
}

/** a browser the user is logged in with */
export interface LoginSession {
  id: string
  /** empty when not known */
  userAgent: string
  createdAt: string
  /** a few minutes exact */
  lastSeenAt: string
  current: boolean
}

export interface User {
  username: string
  role: Role
  avatarUrl?: string
  /** false: cannot log in until an administrator sets a password */
  hasPassword: boolean
  lastLoginAt?: string
}

export interface ServerSwitch {
  value: boolean
  /** from the server's environment (compose / .env) */
  default: boolean
  /** saved in the database, which wins over the environment */
  saved: boolean
}

export interface NavidromeConnection {
  url: string
  username: string
  saved: boolean
  defaultUrl: string
  defaultUsername: string
}

export type LyricsSource = 'lrclib' | 'netease'

export interface ServerSettings {
  fanart: { saved: boolean; project: boolean; personal: boolean }
  navidrome: NavidromeConnection
  netease: ServerSwitch
  autoLyrics: ServerSwitch
  /** the lyric source whose reliable matches go first; '' = by score alone */
  lyricsFirst: LyricsSource | ''
  artistImages: ServerSwitch
  albumCovers: ServerSwitch
  musicbrainz: ServerSwitch
  vgmdb: ServerSwitch
  scanArchive: ServerSwitch
  collection: ServerSwitch
  llm: LLMSettings
  /** the models that restore scans */
  images: LLMSettings
}

/** The LLMs that translate lyrics. Every one has a key, which stays on the server. */
export interface LLMSettings {
  ready: boolean
  /** id of the one used unless another is chosen; empty when there is none */
  default: string
  models: LLMModel[]
}
export interface LLMModel {
  id: string
  endpoint: string
  model: string
  /** from the environment: cannot be changed here */
  env: boolean
  /** how many requests it gets at once */
  concurrency: number
  /** an image model that can also just enlarge a scan */
  upscale?: boolean
}

/** a song's lyric status in the lyrics manager; no lyric text */
export interface LibraryLyricSong {
  id: string
  albumId: string
  title: string
  artist: string
  disc: number
  track: number
  duration: number
  /** what Liner saved; none when it has nothing (the file may still embed lyrics) */
  lyrics?: { source: string; format: string; instrumental?: boolean; romaji?: boolean; offsetMs?: number; updatedAt: string }
  translations?: { lang: string; ai?: boolean }[]
  kind?: SongKind
}

/** an album and the MusicBrainz release it is linked to */
export interface ReleaseAlbum {
  id: string
  name: string
  artist: string
  year?: number
  coverUrl: string
  releaseId?: string
  /** the release its files' tags name */
  taggedReleaseId?: string
  /** how many images Fanart.tv is known to have */
  fanart?: { cover?: number; disc?: number }
}

export interface ReleaseLibrary {
  /** MusicBrainz is turned on in the settings */
  enabled: boolean
  albums: ReleaseAlbum[]
}

export interface LyricsLibrary {
  albums: { id: string; name: string; artist: string; year?: number }[]
  songs: LibraryLyricSong[]
}

/** How Liner's data of one kind fares when Navidrome's ids change. */
export interface LinkTally {
  same: number
  linked: number
  /** has candidates, somebody has to choose */
  review: number
  missing: number
}

export interface LinkPreview {
  albums: LinkTally
  songs: LinkTally
  artists: LinkTally
}

export type LinkKind = 'album' | 'song' | 'artist'

/** Something in Navidrome that lost data may belong to. */
export interface LinkTarget {
  id: string
  name: string
  artist?: string
  album?: string
  year?: number
  disc?: number
  track?: number
  duration?: number
  /** of an album: how many songs it has, and how many of them fit */
  songs?: number
  matched?: number
  /** has data of its own, which a link would replace */
  occupied: boolean
}

export interface LostSong {
  id: string
  name: string
  artist: string
  disc: number
  track: number
  duration: number
  data: { lyrics?: boolean; title?: boolean; kind?: boolean; accompaniment?: boolean; booklet?: boolean }
  candidates: LinkTarget[]
}

export interface LostAlbum {
  id: string
  name: string
  artist: string
  year?: number
  /** false: the album is there, only songs are lost */
  gone: boolean
  data: { details?: boolean; images?: number; pages?: number }
  candidates: LinkTarget[]
  songs: LostSong[]
}

export interface LostArtist {
  id: string
  name: string
  candidates: LinkTarget[]
}

export interface LinkGroup {
  id: number
  at: string
  /** unset: linked automatically */
  by?: string
  undone: boolean
  /** deleted: marked as deleted rather than moved */
  links: { kind: LinkKind; fromName: string; fromDetail: string; toName: string; toDetail: string; deleted?: boolean }[]
}

export interface LibraryLinks {
  status: { syncedAt: string | null; problem?: string }
  lost: { albums: LostAlbum[]; artists: LostArtist[] }
  history: LinkGroup[]
}

export interface Song {
  id: string
  title: string
  /** Navidrome title, present only when overridden in Liner. */
  originalTitle?: string
  /** titles given in Liner by language, shown or not ("und": of no stated one) */
  titles?: Record<string, string>
  /** language of the one shown; unset while that is the file's */
  titleLang?: string
  album: string
  albumId: string
  artist: string
  artistId?: string
  track: number
  discNumber: number
  year?: number
  duration: number
  coverUrl: string
  suffix?: string
  bitRate?: number
  sampleRate?: number
  bitDepth?: number
  contentType?: string
  starred: boolean
  hasLyrics: boolean
  accompanimentSongId?: string
  accompanimentOffsetMs?: number
  isAccompaniment?: boolean
  /** for an accompaniment: the song it is bound to */
  vocalSongId?: string
  /** the link's "show lyrics while the accompaniment plays" switch */
  accompanimentShowLyrics?: boolean
  vocalShowLyrics?: boolean
  /** hand-set mark; a marked song shows no lyrics */
  kind?: SongKind
  genre?: string
  /** recording codes; the first two letters name the country */
  isrc?: string[]
  /** hand-set language (zh-Hans, zh-Hant, ja, ko, en): the song's own or its album's */
  language?: string
  languageSource?: 'song' | 'album'
  /** from the file's tags: dB, and the loudest sample (1 = full scale) */
  replayGain?: { albumGain?: number; albumPeak?: number; trackGain?: number; trackPeak?: number }
}

/** the user's own account at a service plays are sent to */
export interface ScrobbleAccount {
  /** of the account there; none when not linked */
  name?: string
  /** it has to be linked again */
  refused?: boolean
  /** plays not sent yet */
  waiting?: number
}
export interface ScrobbleAccounts {
  listenbrainz: ScrobbleAccount
  /** ready: an administrator has entered an API key */
  lastfm: ScrobbleAccount & { ready?: boolean }
}

export type SongKind = 'accompaniment' | 'instrumental'


/** an artist named in an album's credit; without an id it has no page */
export interface ArtistRef {
  id?: string
  name: string
}

export interface Album {
  id: string
  name: string
  artist: string
  artistId?: string
  /** the artists `artist` names: more than one for a joint credit */
  artists?: ArtistRef[]
  /** when the album first came out */
  year?: number
  /** when this edition did: YYYY, YYYY-MM or YYYY-MM-DD, as much as is known */
  releaseDate?: string
  /** only released online, with no physical edition (marked by hand) */
  digital?: boolean
  /** somebody has the disc */
  owned?: boolean
  /** the label that tells it from another edition of the album, given in Liner */
  edition?: string
  genre?: string
  songCount: number
  duration: number
  created?: string
  starred: boolean
  coverUrl: string
  /** the uploaded printed front of the case (booklet front); without one the case shows coverUrl */
  caseCoverUrl?: string
  /** Navidrome's own cover (coverUrl may be an uploaded replacement) */
  sourceCoverUrl: string
  /** Outer folds in scan order. On plastic cases the right fold faces the shelf. */
  spineUrl?: string
  rightSpineUrl?: string
  obiUrl?: string
  /** paper outer case, unfolded */
  slipcaseUrl?: string
  /** uploaded label of the first disc */
  discUrl?: string
  color?: string
  ink?: string
  /** cd-cabinet packaging settings saved by editors */
  packaging?: Packaging
  /** position in the cabinet, when arranged */
  shelfOrder?: number
  /** lies on its side in the cabinet; flat neighbours form a pile */
  shelfFlat?: boolean
  /** hand-set language of the album's songs */
  language?: string
}

/** what is known of the disc somebody owns; all of it may be missing */
export interface OwnedCopy {
  /** YYYY, YYYY-MM or YYYY-MM-DD */
  purchased?: string
  /** a decimal number, with the currency's ISO code */
  price?: string
  currency?: string
  shop?: string
  condition?: string
  location?: string
  note?: string
}

/** a record that is not in the library yet, on the list of those wanted */
export interface Wish {
  id: number
  /** the MusicBrainz release; none for one typed in */
  releaseId?: string
  title: string
  artist: string
  date?: string
  country?: string
  catalogNo?: string
  barcode?: string
  format?: string
  /** for editors only */
  note?: string
  /** when its files went into the music folder; the library does not have it yet */
  uploadedAt?: string
  /** it waits for its files, and is not on the list of those wanted */
  awaiting?: boolean
}

/** the tags an uploaded file may keep although MusicBrainz has others */
export type AskedTag = 'TITLE' | 'ARTIST' | 'ALBUM' | 'ALBUMARTIST' | 'ORIGINALDATE' | 'DATE'

export interface IncomingFile {
  path: string
  /** seconds, 0 when not known */
  length: number
  /** the track it was matched with ("disc-track"), '' for none */
  track: string
  tags: Partial<Record<AskedTag, string>>
}

/** uploaded files beside the tracks of the album they are for */
export interface IncomingMatch {
  files: IncomingFile[]
  /** what MusicBrainz says of each track */
  tracks: Record<string, Partial<Record<AskedTag, string>>>
  /** there is a CUE sheet, so the files keep their names */
  cue: boolean
  ignored: number
  problems: ImportPlan['problems']
}

/** A partition in the cabinet; pos shares the albums' shelfOrder positions. */
export interface ShelfDivider {
  id: number
  pos: number
  label: string
  /** what follows starts on the next shelf */
  newShelf: boolean
}

/** A box set in the cabinet: the cases of several albums in one box. They stay albums of their own. */
export interface ShelfBox {
  id: string
  name: string
  /** the album in it whose cover is printed on the box; absent = the first */
  cover?: string
  /** a picture of its own, printed on the box instead of a cover; not saved with the shelf */
  image?: string
  /** the scan `image` is cut from */
  original?: string
  /** in their order in the box; may name albums Navidrome does not have at the moment */
  albums: string[]
}

/** One place in the cabinet, as saved. */
export type ShelfItem = { album: string; flat?: boolean } | { divider: { label: string; newShelf: boolean } }

export type PackagingCaseType = 'jewel' | 'slim' | 'fatbox' | 'digipak' | 'sleeve'

export interface Packaging extends Partial<TrayConfig> {
  caseType?: PackagingCaseType
  caseThicknessMm?: number
  /** Older albums stored both the material and its colour in this field. */
  trayStyle?: 'auto' | 'clear' | 'dark' | 'white' | 'colored'
  bookletFormat?: BookletFormat
  /** booklet and accordion: which way it opens; absent = 'side' */
  bookletOpens?: BookletOpening
  /** quarter turns of the booklet's back as it lies in the lid, in degrees; absent = automatic */
  bookletBackTurn?: number
  spineWidthMm?: number
  obiEnabled?: boolean
  /** the strip is put on the other way round: over the opening edge, its front on the back of the case */
  obiReversed?: boolean
  obiDimensions?: { frontWidthMm?: number; backWidthMm?: number; spineWidthMm?: number; heightMm?: number }
  /** the case comes in a paper outer case that can be taken off */
  slipcaseEnabled?: boolean
  /** back|spine and spine|front folds, as fractions of the uploaded sheet's width */
  slipcaseFolds?: [number, number]
  /** #rrggbb of its sides above and below where they have no scan; absent: from the case's colour */
  slipcaseColor?: string
  /** one of ARTWORK_STYLES; absent: as set in the browser */
  artworkStyle?: string
  artworkScreen?: string
  artworkPattern?: string
  /** Legacy empty plastic case. New edits store individual omissions. */
  blankCase?: boolean
  blankPanels?: string[]
  blankDiscs?: number[]
  artworkTheme?: string
  artworkPalette?: string
  coverSwatches?: string[]
  /** generated cover chosen instead of the Navidrome/uploaded one */
  coverStyle?: { id: string; color: string; ink: string; accent: string }
  /** disc number → 'dvd' | 'bd' (absent = CD) */
  discFormats?: Record<string, string>
  /** disc number → true when the disc label is filled directly with the album cover */
  discCoverFill?: Record<string, boolean>
  /** discs in the case that Navidrome has no audio for (a bonus DVD / BD) */
  extraDiscs?: ExtraDisc[]
}

/** a disc that exists only in the case: shown and labelled, never played */
export interface ExtraDisc {
  no: number
  format: 'cd' | 'dvd' | 'bd'
  title?: string
}

export interface Asset {
  id: number
  kind:
    | 'cover'
    | 'front'
    | 'back'
    | 'spine'
    | 'spine_right'
    | 'back_inside'
    | 'spine_inside'
    | 'spine_right_inside'
    | 'booklet_back'
    | 'disc'
    | 'obi'
    | 'slipcase'
    | 'slipcase_top'
    | 'slipcase_bottom'
  discNo?: number
  url: string
  width: number
  height: number
  /** the catalogue it was fetched from; unset for uploads */
  source?: CoverSource
  /** the original it is cut from, and how; unset for a picture of its own */
  original?: number
  cut?: PictureCut
  /** that original was made by an image model; it is no scan */
  ai?: boolean
}

/**
 * A scan as it was uploaded or downloaded, or what an image model made of one.
 * The parts of the album are cut from one and do not change it.
 */
export interface Original {
  id: number
  name: string
  url: string
  mime: string
  size: number
  width: number
  height: number
  uses: OriginalUse[]
  /** it is no scan: which model made it, and from which original (which may be gone) */
  ai?: { model: string; from: number; upscaled?: boolean }
  /** an image model works on it */
  restoring?: boolean
  /** why that last failed */
  restoreError?: { error: string; code: string }
}

/** a picture beside the album's music files */
export interface FolderPicture {
  /** in the music folder */
  path: string
  /** the path within the album's folder */
  name: string
  size: number
  /** a small copy */
  url: string
  /** it is among the album's originals */
  added: boolean
}

export interface OriginalUse {
  kind: Asset['kind'] | 'booklet'
  discNo?: number
  /** number of the page, from 1, in the booklet or in this extra */
  page?: number
  extra?: number
}

/** a part of an original */
export interface FromOriginal {
  original: number
  cut: PictureCut
}

export type CoverSource = 'deezer' | 'itunes' | 'fanart'
export const COVER_SOURCES: Record<CoverSource, string> = { deezer: 'Deezer', itunes: 'iTunes', fanart: 'Fanart.tv' }

/** an album in Deezer's or Apple's catalogue whose cover can be used */
export interface CoverCandidate {
  source: CoverSource
  title: string
  artist: string
  year?: number
  tracks?: number
  picture: string
  thumb: string
  /** title and artist are the album's */
  exact: boolean
}

/** a MusicBrainz release that may be the album */
export interface ReleaseCandidate {
  id: string
  title: string
  artist: string
  date?: string
  country?: string
  catalogNo: string[]
  formats: string[]
  tracks: number
  /** scans in the Cover Art Archive */
  images: number
  /** sure: lengths and names fit; name / length: only those do; '': neither */
  match: 'sure' | 'name' | 'length' | ''
}

export type CreditRole = 'composer' | 'lyricist' | 'arranger' | 'vocal' | 'producer'

export interface ReleaseTrack {
  no: number
  title: string
  artist?: string
  length?: number
  credits?: Partial<Record<CreditRole, string[]>>
}

/** a scan in the Cover Art Archive; `thumb` is a name for scanUrl */
export interface ReleaseImage {
  file: string
  thumb: string
  types: string[]
  comment?: string
  /** what it was downloaded as; unset before that */
  original?: Original
}

/** downloading all scans of a release, or those of the whole library */
export interface ScanArchiveJob {
  scope: 'album' | 'library'
  albumId?: string
  releases: number
  /** releases gone through */
  done: number
  saved: number
  /** were there already */
  kept: number
  failed: number
  running: boolean
  stopped?: boolean
  /** an error code, see common.errors */
  error?: string
  /** what went wrong with the request that failed last, in the server's words */
  lastFailure?: string
  startedAt: string
  finishedAt?: string
}

/** looking all albums up in MusicBrainz ahead of time, without linking any */
export interface ReleaseScanJob {
  albums: number
  /** albums gone through */
  done: number
  /** have a release to pick or are linked already; for Fanart.tv, have artwork */
  found: number
  failed: number
  running: boolean
  stopped?: boolean
  /** an error code, see common.errors */
  error?: string
  lastFailure?: string
  startedAt: string
  finishedAt?: string
}

/** finding lyrics for every song that has none */
export interface LyricsScanJob {
  /** the source it prefers, '' to go by score */
  first: LyricsSource | ''
  /** songs without saved lyrics when it began */
  songs: number
  /** songs gone through */
  done: number
  saved: number
  failed: number
  running: boolean
  stopped?: boolean
  /** an error code, see common.errors */
  error?: string
  lastFailure?: string
  startedAt: string
  finishedAt?: string
}

export interface ScanArchiveStatus {
  job: ScanArchiveJob | null
  kept: { releases: number; scans: number; bytes: number }
}

export interface FanartImage {
  id: number
  kind: 'disc' | 'cover' | 'artist' | 'background' | 'logo'
  disc?: number
  copyright?: string
  copyright_link?: string
}

export interface ArtistMatch {
  id: string
  name: string
  country?: string
  disambiguation?: string
}

/** the edition of an album MusicBrainz describes */
export interface Release {
  groupId?: string
  discogs?: string
  id: string
  title: string
  artist: string
  date?: string
  /** when the album first came out, in any edition */
  firstYear?: number
  country?: string
  labels: string[]
  catalogNo: string[]
  barcode?: string
  vgmdb?: string
  /** language of the tracklist, "und" if not stated */
  lang?: string
  media: { no: number; format?: string; title?: string; tracks: ReleaseTrack[] }[]
  /** its tracks by the ids of the album's songs */
  songs: Record<string, ReleaseTrack>
}

/** a disc at VGMdb that may be one of the album's */
export interface TitleDisc {
  album: string
  disc: string
  catalogNo?: string
  title: string
  /** its name is the album's as well */
  named: boolean
}

/** the titles of an album's songs in one language, by song id */
export interface TitleSet {
  lang: string
  source?: string
  titles: Record<string, string>
}

export const scanUrl = (releaseId: string, file: string) => `/api/releases/${releaseId}/scans/${file}`

export interface BookletPage {
  id: number
  position: number
  title: string
  text: string
  songId?: string
  imageUrl?: string
  width?: number
  height?: number
  /** as for an Asset */
  ai?: boolean
}

export type ExtraKind = 'photobook' | 'card' | 'ticket' | 'postcard' | 'sticker' | 'poster' | 'other'
/** how an extra is looked through: bound or folded like a booklet, or as loose cards */
export type ExtraFormat = BookletFormat | 'card'

/** Something that comes with the album besides the booklet: a photo book, cards, a lottery ticket. */
export interface Extra {
  id: number
  kind: ExtraKind
  title: string
  format: ExtraFormat
  opens: BookletOpening
  /** cards: every picture is one; otherwise they come in pairs, front and back */
  singleSided?: boolean
  pages: BookletPage[]
}

/** The answer to a change of a page: the booklet's pages, or the extras when it belongs to one. */
export interface PagesReply {
  booklet?: BookletPage[]
  extras?: Extra[]
}

export interface Disc {
  no: number
  title?: string
  artUrl?: string
  tracks: Song[]
  /** set on discs from packaging.extraDiscs (no audio in Navidrome) */
  extra?: ExtraDisc['format']
}

/**
 * Merge packaging.extraDiscs into the album's disc list, sorted by number.
 * An extra disc whose number Navidrome already uses is left out.
 */
export function withExtraDiscs(a: AlbumDetail): AlbumDetail {
  const audio = a.discs.filter((d) => !d.extra)
  const taken = new Set(audio.map((d) => d.no))
  const extras: Disc[] = (a.packaging?.extraDiscs ?? [])
    .filter((x) => Number.isInteger(x.no) && x.no > 0 && !taken.has(x.no))
    .map((x) => ({
      no: x.no,
      title: x.title || undefined,
      artUrl: a.assets.find((as) => as.kind === 'disc' && as.discNo === x.no)?.url,
      tracks: [],
      extra: x.format,
    }))
  if (!extras.length && audio.length === a.discs.length) return a
  return { ...a, discs: [...audio, ...extras].sort((x, y) => x.no - y.no) }
}

/** the number a newly added extra disc gets: after every disc in the case */
export function nextDiscNo(a: AlbumDetail): number {
  const nos = [...a.discs.map((d) => d.no), ...(a.packaging?.extraDiscs ?? []).map((x) => x.no)]
  return Math.max(1, ...nos) + 1
}

export interface AlbumDetail extends Album {
  original: { name: string; artist: string; year?: number; releaseDate?: string; genre?: string }
  /** the MusicBrainz release the album was matched to */
  releaseId?: string
  notes: string
  obiText: string
  backUrl?: string
  obiUrl?: string
  discs: Disc[]
  assets: Asset[]
  booklet: BookletPage[]
  extras: Extra[]
  /** shown behind the lyrics while the album plays */
  photos: Photo[]
  /** what is known of the disc, for editors */
  copy?: OwnedCopy
  canEdit: boolean
  /** an administrator, and the tag editor is on */
  canEditFiles?: boolean
}

/** The songs of an album by folder, over all its editions. */
export interface Editions {
  /** the album whose id and data the main edition has */
  base: string
  split: boolean
  groups: { album: string; label: string; folder?: string; format: string; songs: string[]; titles: string[] }[]
}

/** `main` labels what stays on the album; each other edition becomes one of its own. */
export interface EditionsInput {
  main: string
  editions: { id?: string; label: string; songs: string[] }[]
}

/** A picture of an album or an artist, shown behind the lyrics. */
export interface Photo {
  id: number
  url: string
  width: number
  height: number
  albumId?: string
  artistId?: string
}

export interface Artist {
  id: string
  name: string
  albumCount: number
  /** has albums, rather than only songs on those of others */
  albumArtist: boolean
  /** songs performed */
  songCount?: number
  /** the other names merged into this artist */
  aliases?: string[]
  /** the joint credits split by hand that name this artist */
  joint?: { id: string; name: string }[]
  coverUrl?: string
  imageUrl?: string
  /** Liner's own picture: uploaded, or fetched from a catalogue; unset = Navidrome's */
  imageSource?: 'upload' | 'deezer' | 'fanart'
  starred: boolean
}

export interface ArtistDetail {
  artwork?: Partial<Record<'background' | 'logo', { id: number; url: string }>>
  artist: Artist
  albums: Album[]
  songs: Song[]
  photos: Photo[]
}

export interface ArtistCandidate {
  name: string
  picture: string
  thumb: string
  fans: number
  exact: boolean
  alias: boolean
}

export interface ArtistImage {
  imageUrl: string
  imageSource: NonNullable<Artist['imageSource']>
}

export interface LyricsPayload {
  found: boolean
  stored: boolean
  source?: string
  sourceId?: string
  format?: string
  content?: string
  /** per language one by people and one by AI, in that order; ordered by tag */
  translations?: LyricTranslation[]
  romaji?: string
  offsetMs: number
  credits?: string
  instrumental: boolean
  /** set when the song is marked: it has no lyrics */
  kind?: SongKind
  /** an accompaniment showing the lyrics of this bound song */
  borrowedFrom?: string
  updatedAt?: string
  updatedBy?: string
}

export interface LyricTranslation {
  /** BCP 47 tag; 'und' when nobody said which language it is */
  lang: string
  /** line-synced LRC, aligned to the lyric by timestamp */
  content: string
  ai?: boolean
  updatedAt?: string
  updatedBy?: string
}

/** what saving lyrics takes: all translations, which replace the song's */
export type LyricsInput = Partial<Omit<LyricsPayload, 'translations'>> & {
  translations?: Pick<LyricTranslation, 'lang' | 'content' | 'ai'>[]
}

export interface VocalLink {
  vocalSongId: string
  offsetMs: number
  showLyrics: boolean
  vocal?: Song
}

/** song kinds by song id, '' for an unmarked song */
export type SongKinds = Record<string, SongKind | ''>

export interface AccompanimentPayload {
  found: boolean
  songId?: string
  accompanimentSongId?: string
  offsetMs: number
  showLyrics?: boolean
  /** set when this song is itself an accompaniment */
  vocalLink?: VocalLink
  accompaniment?: Song
  /** after a change to the links: the kinds the songs have now */
  kinds?: SongKinds
  updatedAt?: string
  updatedBy?: string
}

export interface LyricsCandidate {
  key: string
  provider: LyricsSource
  id: string
  title: string
  artist: string
  album: string
  duration: number
  instrumental: boolean
  synced?: string
  plain?: string
  wordSynced: boolean
  translation?: string
  /** the translation's language, when the provider says */
  translationLang?: string
  romaji?: string
  credits?: string
  score: number
  durationDiff?: number
}

export interface AutoResult {
  songId: string
  title: string
  status: 'saved' | 'exists' | 'skipped' | 'nomatch' | 'error'
  source?: string
  score?: number
  error?: string
}

export type SortOrder = 'asc' | 'desc'

export type AlbumListType =
  | 'newest'
  | 'recent'
  | 'frequent'
  | 'random'
  | 'alphabeticalByName'
  | 'alphabeticalByArtist'
  | 'starred'
  | 'byYear'
  | 'byReleaseDate'
  | 'byPurchase'

/* ---- listening history ---- */

export interface StatsBucket {
  key: string
  plays: number
  seconds: number
}

export interface AlbumStat {
  album: Album
  /** Navidrome no longer has the album: it shows the names it had */
  gone?: boolean
  plays: number
  seconds: number
  whole: number
  last?: string
}

export interface SongStat {
  songId: string
  title: string
  artist: string
  album: string
  albumId?: string
  coverUrl?: string
  plays: number
  seconds: number
}

export interface ArtistStat {
  id?: string
  name: string
  imageUrl?: string
  coverUrl?: string
  plays: number
  seconds: number
}

export interface RecentPlay {
  id: string
  startedAt: string
  endedAt: string
  listened: number
  duration: number
  counted: boolean
  completed: boolean
  endReason: 'finished' | 'skipped' | 'stopped' | 'closed' | 'error'
  source: string
  songId: string
  albumId: string
  title: string
  artist: string
  album: string
  coverUrl?: string
}

export interface LookAlbumStat {
  album: Album
  gone?: boolean
  pulls: number
  opens: number
  booklets: number
  pages: number
  inspects: number
  seconds: number
}

export interface Stats {
  from: string
  to: string
  totals: {
    plays: number
    skips: number
    seconds: number
    completed: number
    songs: number
    albums: number
    artists: number
    wholeAlbums: number
    activeDays: number
    streak: number
    firstPlay: string | null
  }
  days: StatsBucket[]
  hours: StatsBucket[]
  /** 0 = Monday */
  weekdays: StatsBucket[]
  albums: AlbumStat[]
  whole: AlbumStat[]
  songs: SongStat[]
  artists: ArtistStat[]
  genres: StatsBucket[]
  decades: StatsBucket[]
  sources: StatsBucket[]
  recent: RecentPlay[]
  looks: {
    pulls: number
    opens: number
    booklets: number
    pages: number
    bookletSeconds: number
    inspects: number
    inspectSeconds: number
    obis: number
    slipcases: number
    albums: number
  }
  handled: LookAlbumStat[]
}

export interface DustyAlbum {
  album: Album
  /** the last play, or when the album came into the library */
  since?: string
  lastPlayed?: string
  lastLooked?: string
  plays: number
}

export interface DustyShelf {
  albums: DustyAlbum[]
  total: number
  played: number
  never: number
  coverage: number
}

/** what AI wrote about a month (2026-12) or a year (2026) of listening */
export interface Digest {
  period: string
  /** plain text, paragraphs an empty line apart */
  text: string
  picks: { album: Album; gone?: boolean; reason: string }[]
  /** none when the reply was pasted */
  model?: string
  /** the period was not over yet */
  partial: boolean
  createdAt: string
}

export interface DigestList {
  /** those with enough plays to write about, the latest first */
  periods: { period: string; partial: boolean }[]
  digests: Digest[]
}

interface LinesRequest {
  lines: string[]
  reply?: string
  promptOnly?: boolean
  model?: string
  /** answer with a job at once instead of holding the connection until the model is done */
  background?: boolean
}
interface LinesAnswer {
  lines?: string[]
  prompt?: string
  job?: string
  running?: boolean
}

export class ApiError extends Error {
  status: number
  /** machine-readable reason, when the server gives one */
  code?: string
  /** what the server said, when `message` is the translation of its code */
  detail?: string
  constructor(status: number, message: string, code?: string, detail?: string) {
    super(message)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

type Listener = () => void
const unauthorizedListeners = new Set<Listener>()
export const onUnauthorized = (fn: Listener) => {
  unauthorizedListeners.add(fn)
  return () => {
    unauthorizedListeners.delete(fn)
  }
}

/** called when the server refuses an action this client thought was allowed */
/** no answer from the server, or only from the proxy in front of it */
let onUnanswered: Listener = () => {}
export const setOnUnanswered = (fn: Listener) => {
  onUnanswered = fn
}
let onForbidden: Listener = () => {}
export const setOnForbidden = (fn: Listener) => {
  onForbidden = fn
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', signal }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json' }
  }
  const res = await fetch('/api' + path, init).catch((e) => {
    if ((e as Error).name !== 'AbortError') onUnanswered()
    throw e
  })
  if (res.status >= 502 && res.status <= 504) onUnanswered()
  if (res.status === 401 && path !== '/auth/login') unauthorizedListeners.forEach((f) => f())
  if (res.status === 403) onForbidden()
  if (!res.ok) {
    let code: string | undefined
    let msg = `HTTP ${res.status}`
    let detail: string | undefined
    try {
      const j = await res.json()
      if (j?.error) msg = j.error
      code = j?.code
      const translated = serverErrorMessage(code)
      if (translated) [msg, detail] = [translated, j?.error]
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, msg, code, detail)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

const q = (params: Record<string, string | number | boolean | undefined>) => {
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.set(k, String(v))
  const s = u.toString()
  return s ? '?' + s : ''
}

const cutForm = (from: FromOriginal) => {
  const f = new FormData()
  f.set('original', String(from.original))
  f.set('cut', JSON.stringify(from.cut))
  return f
}

/** 1: ask the catalogue again instead of answering from the server's cache; for editors only */
export type Refetch = 1

export const api = {
  login: (username: string, password: string) => request<Me>('POST', '/auth/login', { username, password }),
  logout: () => request<void>('POST', '/auth/logout'),
  me: () => request<Me>('GET', '/auth/me'),
  stats: (r: { from?: string; to?: string; tz?: string }, signal?: AbortSignal) =>
    request<Stats>('GET', '/stats' + q(r), undefined, signal),
  dusty: (limit = 24, signal?: AbortSignal) => request<DustyShelf>('GET', '/stats/dusty' + q({ limit }), undefined, signal),
  digests: (tz: string, signal?: AbortSignal) => request<DigestList>('GET', '/stats/digests' + q({ tz }), undefined, signal),
  /** like translateLines, in the background; the job saves the digest and its one line is the period */
  writeDigest: (body: { period: string; tz: string; lang: string; languageName: string; model?: string; promptOnly?: boolean; reply?: string }) =>
    request<LinesAnswer>('POST', '/stats/digests', body),
  deleteDigest: (period: string) => request<void>('DELETE', '/stats/digests/' + encodeURIComponent(period)),
  uploadAvatar: (file: Blob) => {
    const f = new FormData()
    f.set('file', file, 'avatar')
    return request<Me>('PUT', '/auth/me/avatar', f)
  },
  deleteAvatar: () => request<Me>('DELETE', '/auth/me/avatar'),

  changePassword: (current: string, password: string) => request<void>('PUT', '/auth/me/password', { current, password }),
  /** this browser first, then the last used */
  sessions: () => request<{ sessions: LoginSession[] }>('GET', '/auth/me/sessions').then((r) => r.sessions),
  endSession: (id: string) => request<void>('DELETE', '/auth/me/sessions/' + encodeURIComponent(id)),
  endOtherSessions: () => request<void>('DELETE', '/auth/me/sessions'),
  commandDevice: (id: string, command: DeviceCommand, body: { volume?: number; name?: string } = {}) =>
    request<PlayingDevice>('POST', `/devices/${id}/player/${command}`, body),
  /** `to` goes on with what `from` plays, which stops */
  transferPlayback: (from: string, to: string) => request<PlayingDevice>('POST', `/devices/${to}/transfer`, { from }),
  /** the newest first */
  tokens: () => request<{ tokens: ApiToken[] }>('GET', '/auth/me/tokens').then((r) => r.tokens),
  createToken: (name: string, scopes: TokenScope[]) => request<{ token: string; info: ApiToken }>('POST', '/auth/me/tokens', { name, scopes }),
  deleteToken: (id: string) => request<void>('DELETE', '/auth/me/tokens/' + encodeURIComponent(id)),
  scrobbling: () => request<ScrobbleAccounts>('GET', '/scrobbling'),
  linkListenBrainz: (token: string) => request<ScrobbleAccounts>('PUT', '/scrobbling/listenbrainz', { token }),
  /** the user allows access at the url, then the token links the account */
  askLastFM: () => request<{ token: string; url: string }>('POST', '/scrobbling/lastfm/token'),
  linkLastFM: (token: string) => request<ScrobbleAccounts>('PUT', '/scrobbling/lastfm', { token }),
  unlinkScrobbling: (service: keyof ScrobbleAccounts) => request<ScrobbleAccounts>('DELETE', '/scrobbling/' + service),
  /** the API key all users share; admins only */
  saveLastFMKeys: (key: string, secret: string) => request<ScrobbleAccounts>('PUT', '/settings/lastfm', { key, secret }),
  clearLastFMKeys: () => request<ScrobbleAccounts>('DELETE', '/settings/lastfm'),
  /** whether the first administrator has yet to be created */
  setupRequired: () => request<{ required: boolean }>('GET', '/auth/setup').then((r) => r.required),
  setup: (username: string, password: string) => request<Me>('POST', '/auth/setup', { username, password }),

  /** whether the music is being read, and how many songs were found so far */
  /** the desktop client's music folder, and whether it has gone */
  musicFolder: () => request<{ folder: string; missing: boolean }>('GET', '/desktop/music-folder'),
  scan: (signal?: AbortSignal) => request<{ scanning: boolean; songs: number }>('GET', '/library/scan', undefined, signal),
  /** the fonts in the server's font folder */
  fonts: () => request<{ fonts: ServerFontFace[] }>('GET', '/fonts').then((r) => r.fonts),
  webFonts: () => request<WebFontStatus>('GET', '/webfonts'),
  downloadWebFonts: (ids: string[]) => request<WebFontStatus>('POST', '/webfonts', { ids }),
  stopWebFonts: () => request<WebFontStatus>('DELETE', '/webfonts/job'),
  removeWebFont: (id: string) => request<WebFontStatus>('DELETE', '/webfonts/fonts/' + encodeURIComponent(id)),
  settings: () => request<ServerSettings>('GET', '/settings'),
  /** Omit either key to keep its existing value. */
  saveFanart: (keys: { project?: string; personal?: string }) => request<ServerSettings>('PUT', '/settings/fanart', keys),
  resetFanart: () => request<ServerSettings>('DELETE', '/settings/fanart'),
  fanartArtists: (name: string, refetch?: Refetch) => request<ArtistMatch[]>('GET', '/fanart/artists' + q({ q: name, refetch })),
  fanartImages: (path: string, refetch?: Refetch) => request<FanartImage[]>('GET', '/fanart/' + path + q({ refetch })),
  importFanart: (path: string, owner: string, disc?: number) => request<Asset>('POST', '/fanart/' + path, { owner, disc }),
  /** adds one without an id; an empty key takes the one saved for the same endpoint */
  saveLLM: (c: { id?: string; endpoint: string; model: string; key: string; concurrency: number }) => request<ServerSettings>('PUT', '/settings/llm', c),
  setDefaultLLM: (id: string) => request<ServerSettings>('PUT', '/settings/llm/default', { id }),
  removeLLM: (id: string) => request<ServerSettings>('DELETE', '/settings/llm/' + encodeURIComponent(id)),
  /** the models that restore scans, as above; the test only asks whether the model is there */
  saveImageModel: (c: { id?: string; endpoint: string; model: string; key: string }) => request<ServerSettings>('PUT', '/settings/images', c),
  setDefaultImageModel: (id: string) => request<ServerSettings>('PUT', '/settings/images/default', { id }),
  removeImageModel: (id: string) => request<ServerSettings>('DELETE', '/settings/images/' + encodeURIComponent(id)),
  testImageModel: (id: string) => request<{ ok: boolean }>('POST', `/settings/images/${encodeURIComponent(id)}/test`),
  testLLM: (id: string) => request<{ ok: boolean; reply: string }>('POST', `/settings/llm/${encodeURIComponent(id)}/test`),
  saveSwitch: (key: 'netease' | 'autoLyrics' | 'artistImages' | 'albumCovers' | 'musicbrainz' | 'vgmdb' | 'scanArchive' | 'collection', value: boolean | null) =>
    request<ServerSettings>('PUT', `/settings/switch/${key}`, { value }),
  saveLyricsFirst: (source: LyricsSource | '') => request<ServerSettings>('PUT', '/settings/lyrics-first', { source }),
  connectNavidrome: (c: { url: string; username: string; password: string }) =>
    request<ServerSettings>('PUT', '/settings/navidrome', c),
  /** what connecting there would mean for Liner's data; changes nothing */
  previewNavidrome: (c: { url: string; username: string; password: string }) =>
    request<LinkPreview>('POST', '/settings/navidrome/preview', c),
  /** the same for going back to the compose file / environment's connection */
  previewDefaultNavidrome: () => request<LinkPreview>('POST', '/settings/navidrome/default/preview'),
  libraryLinks: () => request<LibraryLinks>('GET', '/settings/library'),
  checkLibrary: () => request<LibraryLinks>('POST', '/settings/library/check'),
  linkTargets: (kind: LinkKind, text: string, signal?: AbortSignal) =>
    request<{ targets: LinkTarget[] }>('GET', '/settings/library/targets' + q({ kind, q: text }), undefined, signal).then((r) => r.targets),
  link: (l: { kind: LinkKind; from: string; to: string; replace: boolean }) => request<LibraryLinks>('POST', '/settings/library/links', l),
  dismissLost: (l: { kind: LinkKind; id: string }) => request<LibraryLinks>('POST', '/settings/library/dismissed', l),
  unlink: (group: number) => request<LibraryLinks>('DELETE', `/settings/library/links/${group}`),
  resetNavidrome: () => request<ServerSettings>('DELETE', '/settings/navidrome'),
  users: () => request<{ users: User[] }>('GET', '/users'),
  createUser: (u: { username: string; password: string; role: Role }) => request<User>('POST', '/users', u),
  updateUser: (username: string, change: { role?: Role; password?: string }) =>
    request<User>('PATCH', '/users', { username, ...change }),
  deleteUser: (username: string) => request<void>('DELETE', '/users' + q({ username })),

  albums: (type: AlbumListType, size = 60, offset = 0, order?: SortOrder, signal?: AbortSignal, owned?: boolean) =>
    request<{ albums: Album[]; hasMore: boolean }>('GET', '/albums' + q({ type, size, offset, order, owned: owned || undefined }), undefined, signal),
  album: (id: string, signal?: AbortSignal) =>
    request<AlbumDetail>('GET', `/albums/${encodeURIComponent(id)}`, undefined, signal).then(withExtraDiscs),
  editions: (id: string) => request<Editions>('GET', `/albums/${encodeURIComponent(id)}/editions`),
  saveEditions: (id: string, e: EditionsInput) => request<Editions>('PUT', `/albums/${encodeURIComponent(id)}/editions`, e),
  /** a zip of the album: its files tagged with what Liner knows, lyrics, scans and liner.json */
  /** replaces all titles of the songs given; an empty `main` shows the file's */
  saveSongTitles: (id: string, songs: Record<string, { main: string; titles: Record<string, string> }>) =>
    request<AlbumDetail>('PATCH', `/albums/${encodeURIComponent(id)}/song-titles`, { songs }).then(withExtraDiscs),
  vgmdbDiscs: (id: string, no: number, signal?: AbortSignal, refetch?: Refetch) =>
    request<{ discs: TitleDisc[] }>('GET', `/albums/${encodeURIComponent(id)}/titles/vgmdb` + q({ no, refetch }), undefined, signal).then((r) => r.discs),
  vgmdbTitles: (id: string, no: number, d: TitleDisc, signal?: AbortSignal, refetch?: Refetch) =>
    request<{ sets: TitleSet[] }>('GET', `/albums/${encodeURIComponent(id)}/titles/vgmdb/${d.album}/${d.disc}` + q({ no, refetch }), undefined, signal).then((r) => r.sets),
  /** from the other editions of the album's MusicBrainz release */
  releaseTitles: (id: string, signal?: AbortSignal, refetch?: Refetch) =>
    request<{ sets: TitleSet[] }>('GET', `/albums/${encodeURIComponent(id)}/titles/musicbrainz` + q({ refetch }), undefined, signal).then((r) => r.sets),
  artists: () => request<{ artists: Artist[] }>('GET', '/artists'),
  /** `songs` are the artist's on albums other than `albums` */
  artist: (id: string) => request<ArtistDetail>('GET', `/artists/${encodeURIComponent(id)}`),
  /** every name the artist goes by; names left out become artists of their own again */
  saveArtistNames: (id: string, main: string, names: string[]) =>
    request<{ artist: Artist }>('PUT', `/artists/${encodeURIComponent(id)}/names`, { main, names }).then((r) => r.artist),
  /** which artists a joint credit names, none = one artist again; returns those there are now instead */
  splitArtist: (id: string, names: string[]) =>
    request<{ artists: Artist[] }>('PUT', `/artists/${encodeURIComponent(id)}/split`, { names }).then((r) => r.artists),
  /** the album's photos first, then each artist's in the order given */
  photos: (albumIds: string[], artistIds: string[], signal?: AbortSignal) => {
    const u = new URLSearchParams()
    for (const id of albumIds) if (id) u.append('album', id)
    for (const id of artistIds) if (id) u.append('artist', id)
    return request<{ photos: Photo[] }>('GET', '/photos?' + u.toString(), undefined, signal).then((r) => r.photos)
  },
  uploadPhoto: (owner: 'albums' | 'artists', id: string, file: Blob) => {
    const f = new FormData()
    f.set('file', file)
    return request<Photo>('POST', `/${owner}/${encodeURIComponent(id)}/photos`, f)
  },
  search: (query: string, signal?: AbortSignal) =>
    request<{ artists: Artist[]; albums: Album[]; songs: Song[] }>('GET', '/search' + q({ q: query }), undefined, signal),
  star: (id: string, on: boolean) => request<void>('POST', '/star', { id, on }),
  /** `at`: when it was played, for one reported later */
  scrobble: (id: string, submission: boolean, at?: number) =>
    request<void>('POST', `/songs/${encodeURIComponent(id)}/scrobble` + q({ submission, at })),

  lyrics: (songId: string, signal?: AbortSignal) =>
    request<LyricsPayload>('GET', `/songs/${encodeURIComponent(songId)}/lyrics`, undefined, signal),
  saveLyrics: (songId: string, body: LyricsInput) =>
    request<LyricsPayload>('PUT', `/songs/${encodeURIComponent(songId)}/lyrics`, body),
  /** `replaces` is the AI translation the user agreed to overwrite; without it one that exists is a conflict */
  addAITranslation: (songId: string, lang: string, source: LyricsPayload, translation: string, replaces?: string) =>
    request<LyricsPayload>('POST', `/songs/${encodeURIComponent(songId)}/lyrics/translations/${encodeURIComponent(lang)}/ai`, {
      content: source.content, stored: source.stored, translation, replaces,
    }),
  addAIRomaji: (songId: string, source: LyricsPayload, romaji: string, replaces?: string) =>
    request<LyricsPayload>('POST', `/songs/${encodeURIComponent(songId)}/lyrics/romaji/ai`, { content: source.content, stored: source.stored, romaji, replaces }),
  deleteLyrics: (songId: string) => request<void>('DELETE', `/songs/${encodeURIComponent(songId)}/lyrics`),
  accompaniment: (songId: string, signal?: AbortSignal) =>
    request<AccompanimentPayload>('GET', `/songs/${encodeURIComponent(songId)}/accompaniment`, undefined, signal),
  saveAccompaniment: (songId: string, body: { accompanimentSongId: string; offsetMs?: number }) =>
    request<AccompanimentPayload>('PUT', `/songs/${encodeURIComponent(songId)}/accompaniment`, body),
  setAccompanimentShowLyrics: (songId: string, showLyrics: boolean) =>
    request<AccompanimentPayload>('PATCH', `/songs/${encodeURIComponent(songId)}/accompaniment`, { showLyrics }),
  setVocal: (accSongId: string, vocalSongId: string) =>
    request<AccompanimentPayload>('PUT', `/songs/${encodeURIComponent(accSongId)}/vocal`, { vocalSongId }),
  deleteVocal: (accSongId: string) => request<{ kinds: SongKinds }>('DELETE', `/songs/${encodeURIComponent(accSongId)}/vocal`),
  setSongKind: (songId: string, kind: SongKind | '') =>
    request<{ songId: string; kind: SongKind | '' }>('PUT', `/songs/${encodeURIComponent(songId)}/kind`, { kind }),
  setAlbumLanguage: (albumId: string, language: string) =>
    request<{ albumId: string; language: string }>('PUT', `/albums/${encodeURIComponent(albumId)}/language`, { language }),
  setSongLanguage: (songId: string, language: string) =>
    request<{ songId: string; language: string }>('PUT', `/songs/${encodeURIComponent(songId)}/language`, { language }),
  deleteAccompaniment: (songId: string) => request<{ kinds: SongKinds }>('DELETE', `/songs/${encodeURIComponent(songId)}/accompaniment`),
  /** first: the source to prefer this time; without it, the one in the settings */
  searchLyrics: (p: { title: string; artist?: string; album?: string; duration?: number; first?: LyricsSource | 'score' }, signal?: AbortSignal) =>
    request<{ candidates: LyricsCandidate[]; errors?: Record<string, string> }>(
      'GET',
      '/lyrics/search' + q(p),
      undefined,
      signal,
    ),
  song: (id: string, signal?: AbortSignal) => request<Song>('GET', `/songs/${encodeURIComponent(id)}`, undefined, signal),
  lyricsLibrary: (album: string, signal?: AbortSignal) =>
    request<LyricsLibrary>('GET', '/lyrics/library?album=' + encodeURIComponent(album), undefined, signal),
  /**
   * Lyric lines in another language, by the server's LLM, or read from a
   * reply pasted back (`reply`); `promptOnly` gives the prompt to paste. Saves nothing.
   * `model` is the id of the LLM to ask, the default one if left out.
   */
  translateLines: (body: LinesRequest & { lang: string; languageName: string }, signal?: AbortSignal) =>
    request<LinesAnswer>('POST', '/lyrics/translate', body, signal),
  /** lyric lines in Latin letters; otherwise like translateLines */
  romanizeLines: (body: LinesRequest, signal?: AbortSignal) => request<LinesAnswer>('POST', '/lyrics/romanize', body, signal),
  /** how a translation or romanization in the background is doing */
  llmJob: (id: string, signal?: AbortSignal) => request<LinesAnswer>('GET', '/lyrics/jobs/' + encodeURIComponent(id), undefined, signal),
  /** first: the source to prefer this time. With overwrite, saved lyrics are replaced only by those of that source */
  autoLyrics: (songId: string, overwrite = false, first?: LyricsSource | 'score') =>
    request<{ result: AutoResult; lyrics?: LyricsPayload }>(
      'POST',
      `/songs/${encodeURIComponent(songId)}/lyrics/auto` + q({ overwrite, first }),
    ),
  /** the same, unless the song has lyrics of any kind, also in its file */
  fillLyrics: (songId: string) =>
    request<{ result: AutoResult; lyrics?: LyricsPayload }>('POST', `/songs/${encodeURIComponent(songId)}/lyrics/auto?missing=true`),
  autoAlbumLyrics: (albumId: string, overwrite = false, first?: LyricsSource | 'score') =>
    request<{ results: AutoResult[] }>('POST', `/albums/${encodeURIComponent(albumId)}/lyrics/auto` + q({ overwrite, first })),

  saveCopy: (albumId: string, copy: OwnedCopy) => request<OwnedCopy>('PUT', `/albums/${encodeURIComponent(albumId)}/copy`, copy),
  deleteCopy: (albumId: string) => request<void>('DELETE', `/albums/${encodeURIComponent(albumId)}/copy`),
  /** the latest first */
  wishes: () => request<{ wishes: Wish[] }>('GET', '/wishes').then((r) => r.wishes),
  wishReleases: (text: string, refetch?: Refetch) =>
    request<{ candidates: ReleaseCandidate[] }>('GET', '/wishes/releases' + q({ q: text, refetch })).then((r) => r.candidates),
  /** a MusicBrainz release, or what was typed in */
  addWish: (w: Partial<Omit<Wish, 'id'>>) => request<Wish>('POST', '/wishes', w),
  saveWish: (w: Wish) => request<Wish>('PUT', `/wishes/${w.id}`, w),
  deleteWish: (id: number) => request<void>('DELETE', `/wishes/${id}`),
  /** the album of the library it has become is owned from now on */
  wishBought: (id: number, albumId: string) => request<OwnedCopy>('POST', `/wishes/${id}/bought`, { albumId }),

  /** albums looked up at MusicBrainz that wait for their files (administrators) */
  incoming: () => request<{ albums: Wish[] }>('GET', '/incoming').then((r) => r.albums),
  incomingReleases: (text: string, refetch?: Refetch) =>
    request<{ candidates: ReleaseCandidate[] }>('GET', '/incoming/releases' + q({ q: text, refetch })).then((r) => r.candidates),
  addIncoming: (releaseId: string) => request<Wish>('POST', '/incoming', { releaseId }),
  /** one of those, or of the records wanted */
  incomingAlbum: (id: number) => request<{ album: Wish; release: Omit<Release, 'songs'> }>('GET', `/incoming/${id}`),
  deleteIncoming: (id: number) => request<void>('DELETE', `/incoming/${id}`),

  saveAlbumMeta: (albumId: string, body: Record<string, unknown>) =>
    request<unknown>('PUT', `/albums/${encodeURIComponent(albumId)}/meta`, body),
  uploadAsset: (albumId: string, kind: Asset['kind'], file: Blob, disc?: number) => {
    const f = new FormData()
    f.set('kind', kind)
    if (disc) f.set('disc', String(disc))
    f.set('file', file)
    return request<Asset>('POST', `/albums/${encodeURIComponent(albumId)}/assets`, f)
  },
  /** an album cover: a part of a picture, which is not one of the album's scans */
  uploadCover: (albumId: string, file: Blob, cut: PictureCut) => {
    const f = new FormData()
    f.set('kind', 'cover')
    f.set('cut', JSON.stringify(cut))
    f.set('file', file)
    return request<Asset>('POST', `/albums/${encodeURIComponent(albumId)}/assets`, f)
  },
  /** uses a part of an original for a part of the album */
  cutAsset: (albumId: string, kind: Asset['kind'], from: FromOriginal, disc?: number) => {
    const f = cutForm(from)
    f.set('kind', kind)
    if (disc) f.set('disc', String(disc))
    return request<Asset>('POST', `/albums/${encodeURIComponent(albumId)}/assets`, f)
  },
  originals: (albumId: string) => request<{ originals: Original[] }>('GET', `/albums/${encodeURIComponent(albumId)}/originals`).then((r) => r.originals),
  /** the same file again gives the original that is there already */
  uploadOriginal: (albumId: string, file: Blob, name: string) => {
    const f = new FormData()
    f.set('name', name)
    f.set('file', file)
    return request<Original>('POST', `/albums/${encodeURIComponent(albumId)}/originals`, f)
  },
  /** has an image model make a clean picture of a scan, in the background: the originals tell how it goes */
  restoreOriginal: (albumId: string, id: number, how: { model?: string; upscale?: boolean; size: 2 | 4 }) =>
    request<{ ok: boolean }>('POST', `/albums/${encodeURIComponent(albumId)}/originals/${id}/restore`, how),
  /** cuts all that is cut from one original from another instead */
  swapOriginal: (albumId: string, id: number, by: number) =>
    request<{ count: number }>('POST', `/albums/${encodeURIComponent(albumId)}/originals/${id}/swap`, { with: by }),
  folderPictures: (albumId: string) =>
    request<{ folder: string; pictures: FolderPicture[] }>('GET', `/albums/${encodeURIComponent(albumId)}/folder-pictures`),
  /** copies one to the album's originals; the file stays as it is */
  addFolderPicture: (albumId: string, path: string) => request<Original>('POST', `/albums/${encodeURIComponent(albumId)}/folder-pictures`, { path }),
  uploadArtistImage: (artistId: string, file: Blob) => {
    const f = new FormData()
    f.set('file', file)
    return request<ArtistImage>('POST', `/artists/${encodeURIComponent(artistId)}/image`, f)
  },
  deleteArtistImage: (artistId: string) => request<void>('DELETE', `/artists/${encodeURIComponent(artistId)}/image`),
  artistImageCandidates: (artistId: string, refetch?: Refetch) =>
    request<{ name: string; candidates: ArtistCandidate[] }>('GET', `/artists/${encodeURIComponent(artistId)}/image/candidates` + q({ refetch })),
  /** url: a picked candidate; without it the server takes the best name match */
  fetchArtistImage: (artistId: string, url?: string) =>
    request<ArtistImage>('POST', `/artists/${encodeURIComponent(artistId)}/image/fetch`, { url: url ?? '' }),
  /** query replaces the default search text, artist and title */
  coverCandidates: (albumId: string, query?: string, refetch?: Refetch) =>
    request<{ query: string; candidates: CoverCandidate[] }>('GET', `/albums/${encodeURIComponent(albumId)}/cover/candidates` + q({ q: query, refetch })),
  /** url: a picked candidate; without it the server takes the certain match, or answers 404 */
  fetchCover: (albumId: string, url?: string) =>
    request<Asset>('POST', `/albums/${encodeURIComponent(albumId)}/cover/fetch`, { url: url ?? '' }),
  /** null: the album already has a cover */
  fetchMissingCover: (albumId: string) =>
    request<Asset | { skipped: true }>('POST', `/albums/${encodeURIComponent(albumId)}/cover/fetch`, { onlyMissing: true }).then((r) =>
      'skipped' in r ? null : r,
    ),
  /** text replaces title and artist: words, a catalogue number, a barcode or a release's address */
  releaseCandidates: (albumId: string, text?: string, refetch?: Refetch) =>
    request<{ candidates: ReleaseCandidate[] }>('GET', `/albums/${encodeURIComponent(albumId)}/release/candidates` + q({ q: text, refetch })).then((r) => r.candidates),
  release: (albumId: string, signal?: AbortSignal, refetch?: Refetch) =>
    request<{ release: Release | null }>('GET', `/albums/${encodeURIComponent(albumId)}/release` + q({ refetch }), undefined, signal).then((r) => r.release),
  /** asks the Cover Art Archive; for editors only */
  releaseScans: (albumId: string, refetch?: Refetch) =>
    request<{ images: ReleaseImage[] }>('GET', `/albums/${encodeURIComponent(albumId)}/release/scans` + q({ refetch })).then((r) => r.images),
  /** makes a scan an original of the album, or gives the one it is already */
  downloadScan: (albumId: string, file: string) =>
    request<Original>('POST', `/albums/${encodeURIComponent(albumId)}/release/scans/${encodeURIComponent(file)}`),
  scanArchive: () => request<ScanArchiveStatus>('GET', '/scan-archive'),
  /** makes all scans of the album's release originals of the album */
  archiveAlbumScans: (albumId: string) =>
    request<{ job: ScanArchiveJob }>('POST', `/albums/${encodeURIComponent(albumId)}/release/archive`).then((r) => r.job),
  /** the same for every release albums are linked to, slowly; admins only */
  archiveLibraryScans: () => request<{ job: ScanArchiveJob }>('POST', '/settings/scan-archive').then((r) => r.job),
  stopScanArchive: () => request<{ job: ScanArchiveJob | null }>('DELETE', '/scan-archive/job').then((r) => r.job),
  releaseScan: () => request<{ job: ReleaseScanJob | null }>('GET', '/settings/release-scan').then((r) => r.job),
  startReleaseScan: () => request<{ job: ReleaseScanJob }>('POST', '/settings/release-scan').then((r) => r.job),
  stopReleaseScan: () => request<{ job: ReleaseScanJob | null }>('DELETE', '/settings/release-scan').then((r) => r.job),
  /** asks Fanart.tv about every linked album; admins only */
  fanartScan: () => request<{ job: ReleaseScanJob | null }>('GET', '/settings/fanart-scan').then((r) => r.job),
  startFanartScan: () => request<{ job: ReleaseScanJob }>('POST', '/settings/fanart-scan').then((r) => r.job),
  stopFanartScan: () => request<{ job: ReleaseScanJob | null }>('DELETE', '/settings/fanart-scan').then((r) => r.job),
  lyricsScan: () => request<{ job: LyricsScanJob | null }>('GET', '/settings/lyrics-scan').then((r) => r.job),
  /** first: the source to prefer this time, or 'score' */
  startLyricsScan: (first: string) => request<{ job: LyricsScanJob }>('POST', '/settings/lyrics-scan' + q({ first })).then((r) => r.job),
  stopLyricsScan: () => request<{ job: LyricsScanJob | null }>('DELETE', '/settings/lyrics-scan').then((r) => r.job),
  /** all albums, with their releases; does not ask MusicBrainz */
  releaseLibrary: () => request<ReleaseLibrary>('GET', '/releases'),
  /** '' takes the match back */
  saveRelease: (albumId: string, id: string) =>
    request<{ release: Release | null }>('PUT', `/albums/${encodeURIComponent(albumId)}/release`, { id }).then((r) => r.release),
  deleteAsset: (id: number) => request<void>('DELETE', `/assets/${id}`),
  addBookletPage: (albumId: string, p: { title?: string; text?: string; songId?: string; from?: FromOriginal; position?: number }) => {
    const f = p.from ? cutForm(p.from) : new FormData()
    if (p.title) f.set('title', p.title)
    if (p.text) f.set('text', p.text)
    if (p.songId) f.set('songId', p.songId)
    if (p.position !== undefined) f.set('position', String(p.position))
    return request<{ booklet: BookletPage[] }>('POST', `/albums/${encodeURIComponent(albumId)}/booklet`, f)
  },
  updateBookletPage: (pageId: number, p: { title?: string; text?: string; songId?: string; file?: Blob; removeImage?: boolean }) => {
    const f = new FormData()
    if (p.title !== undefined) f.set('title', p.title)
    if (p.text !== undefined) f.set('text', p.text)
    if (p.songId !== undefined) f.set('songId', p.songId)
    if (p.file) f.set('file', p.file)
    if (p.removeImage) f.set('removeImage', 'true')
    return request<PagesReply>('PATCH', `/booklet/${pageId}`, f)
  },
  deleteBookletPage: (pageId: number) => request<PagesReply>('DELETE', `/booklet/${pageId}`),
  savePackaging: (albumId: string, p: Packaging) =>
    request<{ packaging: Packaging | null }>('PUT', `/albums/${encodeURIComponent(albumId)}/packaging`, p),
  shelf: () => request<{ dividers: ShelfDivider[]; boxes: ShelfBox[] }>('GET', '/shelf'),
  /** the albums of a box are items too, next to each other */
  saveShelf: (items: ShelfItem[], boxes: ShelfBox[]) => request<void>('PUT', '/shelf/order', { items, boxes }),
  /** prints a part of a scan on a box set; without a file, another part of the one it has */
  setBoxPicture: (id: string, cut: PictureCut, file?: File) => {
    const f = new FormData()
    f.set('cut', JSON.stringify(cut))
    if (file) f.set('file', file)
    return request<{ image: string; original: string }>('PUT', `/shelf/boxes/${encodeURIComponent(id)}/picture`, f)
  },
  deleteBoxPicture: (id: string) => request<void>('DELETE', `/shelf/boxes/${encodeURIComponent(id)}/picture`),
  reorderBooklet: (albumId: string, ids: number[]) =>
    request<{ booklet: BookletPage[] }>('PUT', `/albums/${encodeURIComponent(albumId)}/booklet/order`, { ids }),
  addExtra: (albumId: string, x: Partial<Omit<Extra, 'id' | 'pages'>>) =>
    request<{ extras: Extra[] }>('POST', `/albums/${encodeURIComponent(albumId)}/extras`, x),
  updateExtra: (id: number, x: Partial<Omit<Extra, 'id' | 'pages'>>) => request<{ extras: Extra[] }>('PATCH', `/extras/${id}`, x),
  deleteExtra: (id: number) => request<{ extras: Extra[] }>('DELETE', `/extras/${id}`),
  reorderExtras: (albumId: string, ids: number[]) =>
    request<{ extras: Extra[] }>('PUT', `/albums/${encodeURIComponent(albumId)}/extras/order`, { ids }),
  addExtraPage: (id: number, from: FromOriginal) => request<{ extras: Extra[] }>('POST', `/extras/${id}/pages`, cutForm(from)),
  reorderExtraPages: (id: number, ids: number[]) => request<{ extras: Extra[] }>('PUT', `/extras/${id}/pages/order`, { ids }),
}

export const streamUrl = (songId: string) => `/api/stream/${encodeURIComponent(songId)}`

/**
 * The front of the physical case: the uploaded booklet front, else the album
 * cover. Covers are managed apart from it, so a sideways-printed booklet does
 * not turn the album's cover.
 */
export const printedCover = (a: Album): string => a.caseCoverUrl ?? a.coverUrl

/**
 * Longer side of the compressed copy that uploaded pictures are shown as when
 * they are large: on a page, a case, the whole screen. The address without a
 * size is the largest copy of a cut (4096), for a closer look. Originals are
 * loaded on their own page, and for a 3D case when asked to (useCaseOriginals).
 */
export const DISPLAY_COPY = 2048

/**
 * The picture at about `size` pixels, for Navidrome covers and Liner's own
 * pictures. A size already asked for is replaced.
 */
export function sized(url: string | undefined, size: number): string | undefined {
  if (!url) return undefined
  const own = url.startsWith('/api/assets/')
  if (!own && !url.startsWith('/api/cover/')) return url
  // between small ones and the display copy there is little to save
  const px = own && size > 800 ? DISPLAY_COPY : size
  const [path, query] = url.split('?')
  const kept = (query ?? '').split('&').filter((p) => p && !p.startsWith('size=') && p !== 'exact=1')
  return `${path}?${[...kept, `size=${px}`].join('&')}`
}

/** Liner's own picture without loss and at full size, to make a new picture from. */
export const exactCopy = (url: string) => (url.startsWith('/api/assets/') ? url.split('?')[0] + '?exact=1' : url)

/** The picture as good as there is: Liner's own without loss, a Navidrome cover at its full size. */
export function originalOf(url: string): string {
  if (!url.startsWith('/api/cover/')) return exactCopy(url)
  const [path, query] = url.split('?')
  const kept = (query ?? '').split('&').filter((p) => p && !p.startsWith('size='))
  return path + (kept.length ? '?' + kept.join('&') : '')
}

/**
 * A small copy of an uploaded scan as the cabinet shows it: only the part
 * between two fractions of its width (the spine of an unfolded strip), sharp
 * at a shelf's height. None for other pictures.
 */
export function shelfCopy(url: string | undefined, from = 0, to = 1): string | undefined {
  if (!url?.startsWith('/api/assets/')) return undefined
  const a = Math.min(999, Math.max(0, Math.round(from * 1000)))
  const b = Math.min(1000, Math.max(a + 1, Math.round(to * 1000)))
  return sized(url, 512) + (b - a < 1000 ? `&crop=${a}-${b}` : '')
}

// --- tag editor: the tags inside the music files (administrators) ---

/** a tag's values; most tags have one */
export type FileTags = Record<string, string[]>

export interface TagFile {
  name: string
  /** relative to the music folder */
  path: string
  size: number
  modTime: string
  format: string
  duration: number
  bitrate: number
  sampleRate: number
  channels: number
  bitDepth: number
  /** embedded pictures */
  images: number
  tags: FileTags
  error?: string
}

export interface TagFolder {
  path: string
  dirs: { name: string; path: string }[]
  files: TagFile[]
}

export interface TagsStatus {
  /** LINER_MUSIC_DIR is set */
  configured: boolean
  ready: boolean
  writable: boolean
  folder?: string
  problem?: string
  /**
   * whether Navidrome's file paths lead into the music folder: madeUp when its
   * "Report Real Path" is off for Liner's player, elsewhere when they point
   * outside it; absent when Navidrome could not be asked
   */
  paths?: 'found' | 'madeUp' | 'elsewhere'
}

export interface EncodingResult {
  id: string
  valid: number
  invalid: number
  score: number
  gain: number
  texts: string[]
  /** characters were lost ("?") before the tag was written */
  lossy: boolean
}

export interface EncodingAnalysis {
  suspects: boolean[]
  results: EncodingResult[]
}

/** new values for some tags of one file; [] removes a tag */
export interface TagChange {
  path: string
  tags: FileTags
}

export interface TagSaveResult {
  files: TagFile[]
  errors: { path: string; error: string; code: string }[]
  history?: string
  historyError?: string
  /** Navidrome was asked to rescan */
  scan?: boolean
}

export interface TagHistorySummary {
  id: string
  time: string
  user: string
  folder: string
  note?: string
  count: number
  /** "writeback": an album's write-back, which also moved and added files */
  kind?: 'writeback'
  undoOf?: string
  undoneBy?: string
}

export interface TagHistoryEntry extends Omit<TagHistorySummary, 'count'> {
  files: { path: string; before: FileTags; after: FileTags }[]
  moves?: { from: string; to: string }[]
  added?: { path: string; before?: string }[]
  pictures?: { path: string }[]
}

export interface WritebackProblem {
  code: string
  path?: string
}

/** What writing an album back into its music files changes. */
export interface WritebackPlan {
  folder: { from: string; to: string }
  files: {
    songId: string
    title: string
    from: string
    to: string
    tags?: Record<string, { before: string[]; after: string[] }>
    cover?: boolean
    lyrics?: string[]
  }[]
  scans: string[]
  /** songs whose files are not in the music folder */
  missing: string[]
  /** what is left as it is, and why */
  warnings: WritebackProblem[]
  /** what stops the write-back */
  conflicts: WritebackProblem[]
  changes: number
}

/** A folder of songs whose tags lack the album (Navidrome's "[Unknown Album]") or its artist. */
export interface LibraryIssue {
  kind: 'album' | 'artist'
  albumId: string
  /** the album's name, for an album without an artist */
  album?: string
  /** Navidrome's folder of the files */
  folder: string
  /** the folder in the tag editor; absent when it cannot be found there */
  tagFolder?: string
  songs: number
  titles: string[]
}

/** an album among the files uploaded for importing; "tidy" and "plain" are the two ways to put it into the music folder */
export interface ImportAlbum {
  key: string
  title: string
  artist: string
  /** 0 when not known */
  year: number
  songs: number
  files: number
  bytes: number
  folder: { tidy: string; plain: string }
  /** how many of its files are there already */
  there: { tidy: number; plain: number }
  /** the library has an album of this name */
  known: boolean
  untagged: boolean
  /** exported by Liner: its lyrics, prints and so on come back too */
  liner: boolean
}

export interface ImportPlan {
  albums: ImportAlbum[]
  ignored: number
  problems: { name: string; code: 'archive' | 'encrypted' | 'broken' | 'tooLarge' }[]
}

export interface ImportResult {
  albums: number
  files: number
  skipped: number
  errors: { path: string; error: string; code?: string }[]
}

/** what takes long: the server answers now and then how far it is */
interface Running {
  running: true
  done: number
  total: number
}

async function importDone<T extends object>(id: string, first: Promise<T | Running>, signal?: AbortSignal, onPart?: (part: number) => void) {
  for (let r = await first; ; r = await request<T | Running>('GET', `/import/${id}`, undefined, signal)) {
    if (!('running' in r)) return r
    if (r.total) onPart?.(r.done / r.total)
  }
}

/** Bringing music into the music folder (administrators). */
export const importApi = {
  /** bytes: how much will be uploaded, refused right away when there is no room for it */
  start: (bytes: number) => request<{ id: string }>('POST', '/import', { bytes }),
  cancel: (id: string) => request<void>('DELETE', `/import/${id}`),
  plan: (id: string, signal: AbortSignal) => importDone<ImportPlan>(id, request('POST', `/import/${id}/plan`, undefined, signal), signal),
  apply: (id: string, body: { tidy: boolean; albums: string[] }, onPart: (part: number) => void) =>
    importDone<ImportResult>(id, request('POST', `/import/${id}/apply`, body), undefined, onPart),
  /** which track of an album looked up before each file is */
  match: (id: string, album: number, signal: AbortSignal) =>
    importDone<IncomingMatch>(id, request('POST', `/import/${id}/match`, { album }, signal), signal),
  fill: (
    id: string,
    body: { album: number; tracks: Record<string, string>; replace: Record<string, AskedTag[]>; owned: boolean },
    onPart: (part: number) => void,
  ) => importDone<Omit<ImportResult, 'albums'>>(id, request('POST', `/import/${id}/fill`, body), undefined, onPart),
  /** fetch does not tell how far an upload is */
  upload: (id: string, path: string, file: File, signal: AbortSignal, onSent: (bytes: number) => void) =>
    new Promise<void>((ok, fail) => {
      const x = new XMLHttpRequest()
      const abort = () => x.abort()
      const settle = (e?: Error) => {
        signal.removeEventListener('abort', abort)
        if (e) return fail(e)
        onSent(file.size)
        ok()
      }
      x.open('PUT', `/api/import/${id}/file` + q({ path }))
      x.upload.onprogress = (e) => onSent(Math.min(e.loaded, file.size))
      x.onerror = () => settle(new ApiError(0, `${file.name}: upload failed`))
      x.onabort = () => settle(new DOMException('aborted', 'AbortError'))
      x.onload = () => {
        if (x.status < 400) return settle()
        if (x.status === 401) unauthorizedListeners.forEach((f) => f())
        let r: { error?: string; code?: string } = {}
        try {
          r = JSON.parse(x.responseText) as typeof r
        } catch {
          /* not json */
        }
        settle(new ApiError(x.status, serverErrorMessage(r.code) ?? r.error ?? `HTTP ${x.status}`, r.code))
      }
      signal.addEventListener('abort', abort)
      if (signal.aborted) return settle(new DOMException('aborted', 'AbortError'))
      x.send(file)
    }),
}

export const tagsApi = {
  /** songs left out of the library for missing tags (administrators) */
  issues: () => request<{ issues: LibraryIssue[]; canFix: boolean }>('GET', '/library/issues'),
  status: () => request<TagsStatus>('GET', '/tags/status'),
  dir: (path: string, signal?: AbortSignal) => request<TagFolder>('GET', '/tags/dir' + q({ path }), undefined, signal),
  /** the folder that holds an album's files */
  albumFolder: (id: string) => request<{ folder: string; found: number; songs: number }>('GET', `/tags/album/${encodeURIComponent(id)}`),
  folders: (query: string) => request<{ folders: { path: string; audio: number }[] }>('GET', '/tags/folders' + q({ q: query })),
  imageUrl: (path: string, version: string) => '/api/tags/image' + q({ path, v: version }),
  encoding: (texts: string[]) => request<EncodingAnalysis>('POST', '/tags/encoding', { texts }),
  save: (folder: string, changes: TagChange[]) => request<TagSaveResult>('POST', '/tags/save', { folder, changes }),
  history: () => request<{ entries: TagHistorySummary[] }>('GET', '/tags/history'),
  historyEntry: (id: string) => request<TagHistoryEntry>('GET', `/tags/history/${encodeURIComponent(id)}`),
  /** what writing the album back into its files changes, then doing it */
  writebackPlan: (id: string) => request<WritebackPlan>('GET', `/tags/album/${encodeURIComponent(id)}/writeback`),
  writeback: (id: string) => request<TagSaveResult & { plan?: WritebackPlan }>('POST', `/tags/album/${encodeURIComponent(id)}/writeback`),
  undo: (id: string, force = false) => request<TagSaveResult>('POST', `/tags/history/${encodeURIComponent(id)}/undo` + q({ force: force ? 1 : undefined })),
}
