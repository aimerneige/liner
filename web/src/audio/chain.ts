import type { Song } from '../api/client'
import { isFlac, isLocal, looksAlac, loweredTo, originOf } from './source'

/**
 * What happens to the audio between the file in the library and the speakers,
 * worked out from the song's tags, the URL the player loaded and the WebAudio
 * graph. Pure, so the player bar can show it and tests can pin it down.
 */

type SongFormat = Pick<Song, 'suffix' | 'bitRate' | 'sampleRate' | 'bitDepth'>

export type Verdict = 'lossless' | 'lossy' | 'processed'

export interface AudioChain {
  /** codec name for display, e.g. FLAC, ALAC, MP3 */
  codec: string
  lossless: boolean
  bitDepth?: number
  sampleRate?: number
  bitRate?: number
  /** Navidrome sent a FLAC transcode instead of the file (the browser cannot decode it) */
  transcoded: boolean
  /** kbps of the MP3 it was converted to, to save data */
  lowered?: number
  /** downloaded to this browser */
  local: boolean
  /** WebAudio output rate; unknown until playback first starts */
  outputRate?: number
  /** the browser resamples the song to the output rate */
  resampled: boolean
  volume: number
  /** attenuation in dB, 0 at full volume */
  gainDb: number
  /** volume levelling in dB, 0 without */
  replayGainDb: number
  karaoke: 'off' | 'algorithm' | 'track'
  verdict: Verdict
}

const LOSSLESS = new Set(['flac', 'wav', 'wave', 'aif', 'aiff', 'aifc', 'alac', 'ape', 'wv', 'tta', 'dsf', 'dff'])

export function codecOf(s: SongFormat): { codec: string; lossless: boolean } {
  const suffix = (s.suffix ?? '').toLowerCase()
  if (suffix === 'm4a' || suffix === 'mp4') return looksAlac(s) ? { codec: 'ALAC', lossless: true } : { codec: 'AAC', lossless: false }
  if (suffix === 'wave') return { codec: 'WAV', lossless: true }
  return { codec: suffix.toUpperCase() || '?', lossless: LOSSLESS.has(suffix) }
}

export function audioChain(input: {
  song: SongFormat
  /** the URL the audio element plays */
  src: string
  outputRate?: number
  volume: number
  /** the factor from audio/replaygain.ts */
  gain?: number
  karaoke: 'off' | 'algorithm' | 'track'
}): AudioChain {
  const { song, src, outputRate, volume, gain = 1, karaoke } = input
  const { codec, lossless } = codecOf(song)
  const lowered = loweredTo(originOf(src))
  const resampled = !!outputRate && !!song.sampleRate && outputRate !== song.sampleRate
  const verdict: Verdict = karaoke !== 'off' ? 'processed' : lossless && !lowered ? 'lossless' : 'lossy'
  return {
    codec,
    lossless,
    bitDepth: song.bitDepth || undefined,
    sampleRate: song.sampleRate || undefined,
    bitRate: song.bitRate || undefined,
    transcoded: isFlac(originOf(src)),
    lowered,
    local: isLocal(src),
    outputRate,
    resampled,
    volume,
    gainDb: volume > 0 ? 20 * Math.log10(volume) : -Infinity,
    replayGainDb: 20 * Math.log10(gain),
    karaoke,
    verdict,
  }
}

/** 44100 → "44.1", 48000 → "48" */
export const khz = (hz: number) => (hz / 1000).toFixed(1).replace(/\.0$/, '')

/** Short badge text: "FLAC 24/48", "MP3 320k". */
export function chainBadge(c: Pick<AudioChain, 'codec' | 'bitDepth' | 'sampleRate' | 'bitRate'>) {
  if (c.bitDepth && c.sampleRate) return `${c.codec} ${c.bitDepth}/${khz(c.sampleRate)}`
  if (c.bitRate) return `${c.codec} ${c.bitRate}k`
  return c.codec
}
