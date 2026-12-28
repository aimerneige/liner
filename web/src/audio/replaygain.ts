import type { Song } from '../api/client'

/** Evens out how loud records are, by the ReplayGain tags of the files. */
export type ReplayGainMode = 'off' | 'album' | 'track'

/** The factor to play a song with: 1 without tags, and never one that clips. */
export function songGain(song: Pick<Song, 'replayGain'> | undefined, mode: ReplayGainMode): number {
  const rg = song?.replayGain
  if (!rg || mode === 'off') return 1
  // one of the two is better than nothing
  const byAlbum = rg.albumGain !== undefined && (mode === 'album' || rg.trackGain === undefined)
  const db = byAlbum ? rg.albumGain : rg.trackGain
  if (db === undefined || !isFinite(db)) return 1
  const peak = byAlbum ? rg.albumPeak : rg.trackPeak
  const factor = 10 ** (db / 20)
  // a peak that is not known may be full scale; one above it is quietened no further than the tag asks
  return factor <= 1 ? factor : Math.max(1, Math.min(factor, 1 / (peak || 1)))
}
