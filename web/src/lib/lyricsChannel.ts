import type { LyricLine } from '../lyrics/types'

/** From the page that plays to the desktop lyrics' window, which only shows. */
export type LyricsMessage =
  | { type: 'song'; song: { title: string; artist: string } | null; lines: LyricLine[]; none: boolean; accent: string }
  /** the lyrics' time at `at` (Date.now()) */
  | { type: 'clock'; time: number; at: number; rate: number; playing: boolean }
  /** from the window: it has opened */
  | { type: 'hello' }

export const LYRICS_CHANNEL = 'liner.desktop-lyrics'
