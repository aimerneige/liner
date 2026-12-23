import type { Song } from '../api/client'
import { playableSource, songSource, transcoded, isTranscoded } from '../audio/source'

/** peaks per second */
export const PEAKS = 200
const RATE = 8000
/** a whole file is decoded into memory, so not a mix of an hour */
const MAX_SECONDS = 30 * 60

let last: { id: string; peaks: Promise<Float32Array> } | undefined

/** The song's loudness over time, 0 to 1. Kept for the last song. */
export function songPeaks(song: Song): Promise<Float32Array> {
  if (last?.id === song.id) return last.peaks
  const entry = { id: song.id, peaks: load(song) }
  last = entry
  entry.peaks.catch(() => {
    if (last === entry) last = undefined
  })
  return entry.peaks
}

async function load(song: Song) {
  if (song.duration > MAX_SECONDS) throw new Error('too long')
  const url = playableSource(songSource(song))
  try {
    return peaksOf(await decode(url))
  } catch (e) {
    // a format this browser cannot decode, such as ALAC
    if (isTranscoded(url)) throw e
    return peaksOf(await decode(transcoded(url)))
  }
}

async function decode(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  // decoded at a low rate: enough for voices, and a fraction of the memory
  return new OfflineAudioContext(1, 1, RATE).decodeAudioData(await res.arrayBuffer())
}

function peaksOf(audio: AudioBuffer): Float32Array {
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  const size = audio.sampleRate / PEAKS
  const out = new Float32Array(Math.ceil(audio.length / size))
  // without the bass and kick drum, which would hide where a voice sets in
  const k = 1 / (1 + (2 * Math.PI * 200) / audio.sampleRate)
  let before = 0
  let y = 0
  let max = 0
  for (let i = 0; i < audio.length; i++) {
    let x = 0
    for (const c of channels) x += c[i]
    y = k * (y + x - before)
    before = x
    const at = Math.floor(i / size)
    const v = Math.abs(y)
    if (v > out[at]) out[at] = v
    if (v > max) max = v
  }
  if (max > 0) for (let i = 0; i < out.length; i++) out[i] /= max
  return out
}
