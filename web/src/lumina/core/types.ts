export interface Word {
  text: string
  start: number // seconds
  end: number
}

export type Agent = 'v1' | 'v2' | 'both'

export interface VocalPart {
  words: Word[]
  text: string
  start: number
  end: number
}

export interface LyricLine {
  id: number
  start: number
  end: number
  text: string
  words: Word[]
  /** whether `words` came from real word-level timing or were synthesized */
  wordTimed: boolean
  translation?: string
  romanization?: string
  agent?: Agent
  /** background / chorus vocals (伴唱) */
  background?: VocalPart
  lang: 'zh' | 'ja' | 'ko' | 'en' | 'mixed'
}

export interface LyricMeta {
  title?: string
  artist?: string
  album?: string
  by?: string
  offset?: number // seconds, applied by file
}

export type LyricFormat = 'lrc' | 'elrc' | 'ttml' | 'srt' | 'vtt' | 'text'

export interface Lyrics {
  format: LyricFormat
  lines: LyricLine[]
  meta: LyricMeta
  hasWordTiming: boolean
  hasTranslation: boolean
}

export interface Track {
  id: string
  url: string
  fileName: string
  title: string
  /** the title in another language, shown small (Liner) */
  altTitle?: string
  artist: string
  album: string
  cover?: string
  palette?: Palette
  lyrics?: Lyrics
  embeddedLyricsText?: string
  generated?: boolean
  /**
   * Photos of the album or its artists to show behind the lyrics (Liner).
   * undefined while they load, empty when there are none.
   */
  photos?: BackdropPhoto[]
}

export interface BackdropPhoto {
  url: string
  width: number
  height: number
}

export interface Palette {
  dominant: string
  vibrant: string
  muted: string
  dark: string
  light: string
  colors: string[]
  isDark: boolean
}
