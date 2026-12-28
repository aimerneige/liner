import type { Song } from '../api/client'
import { useStore } from '../lumina/core/store'
import { canLower, localSource, loweredSource, playableSource, songSource } from './source'

/**
 * How much of a song's quality is given up to save data. The server converts to
 * MP3 before it sends the first byte, so that seeking works as with any file.
 */

export const QUALITIES = ['original', '320', '192', '128'] as const
/** a song as it is, or kbps */
export type Quality = (typeof QUALITIES)[number]

const connection = () => (navigator as Navigator & { connection?: { type?: string } }).connection
/** The browser tells a phone's network from others; Safari and Firefox do not. */
export const knowsNetwork = () => typeof connection()?.type === 'string'

/** the quality to stream at just now */
export function streamQuality(): Quality {
  const { streamQuality: q, streamWhen: when } = useStore.getState().settings
  return q === 'original' || (when === 'cellular' && knowsNetwork() && connection()!.type !== 'cellular') ? 'original' : q
}

type Wanted = Pick<Song, 'id' | 'suffix' | 'bitRate'>

/** Where to get a song from the server. One that is no better already is left as it is. */
export function serverSource(s: Wanted, quality: Quality): string {
  const kbps = Number(quality)
  return kbps && !(s.bitRate && s.bitRate <= kbps) && canLower(s.id) ? loweredSource(s.id, kbps) : playableSource(songSource(s))
}

/** What to play a song from: this browser if it was downloaded, else the server. */
export const sourceOf = (s: Wanted) => localSource(s.id) ?? serverSource(s, streamQuality())
