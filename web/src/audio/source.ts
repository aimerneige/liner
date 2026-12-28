import { streamUrl, type Song } from '../api/client'

/**
 * Which URL to play a song from. Browsers decode different formats: .m4a may
 * hold AAC (plays everywhere) or ALAC (Safari only), and the library does not
 * say which. Files the browser cannot decode are streamed as lossless FLAC.
 */

const TRANSCODE = 'format=flac'

/** original URLs this browser failed to decode */
const undecodable = new Set<string>()

/** made on the server, not the file itself; its length is an estimate */
export const isTranscoded = (url: string) => /[?&]format=/.test(url)
export const isFlac = (url: string) => url.includes(TRANSCODE)

/** the song at a lower bit rate, as MP3, which everything plays */
export const loweredSource = (id: string, kbps: number) => `${streamUrl(id)}?format=mp3&maxBitRate=${kbps}`
/** the bit rate asked for; undefined for the song as it is */
export const loweredTo = (url: string) => Number(/[?&]format=mp3&maxBitRate=(\d+)/.exec(url)?.[1]) || undefined
const pathOf = (url: string) => url.split('?')[0]
/** songs the server failed to convert */
const unlowered = new Set<string>()
export const canLower = (id: string) => !unlowered.has(streamUrl(id))

/* ---- songs kept in this browser, see lib/downloads.ts ---- */

interface LocalSong {
  blob: Blob
  /** where it was downloaded from, which also tells its format */
  from: string
  url?: string
}
const local = new Map<string, LocalSong>()
const localUrls = new Map<string, LocalSong>()

export const setLocalSong = (id: string, blob: Blob, from: string) => void local.set(id, { blob, from })
export function dropLocalSong(id: string) {
  const s = local.get(id)
  local.delete(id)
  if (!s?.url) return
  localUrls.delete(s.url)
  URL.revokeObjectURL(s.url)
}
/** the URL of a downloaded song, always the same one */
export function localSource(id: string): string | undefined {
  const s = local.get(id)
  if (s && !s.url) {
    s.url = URL.createObjectURL(s.blob)
    localUrls.set(s.url, s)
  }
  return s?.url
}
export const isLocal = (url: string) => url.startsWith('blob:')
/** where a song comes from in the end */
export const originOf = (url: string) => localUrls.get(url)?.from ?? url
/** the same song as lossless FLAC, which every browser decodes */
export const transcoded = (url: string) => `${url}${url.includes('?') ? '&' : '?'}${TRANSCODE}`
const original = (url: string) => url.replace(new RegExp(`[?&]${TRANSCODE}`), '')

let alac: boolean | undefined
const playsAlac = () => (alac ??= new Audio().canPlayType('audio/mp4; codecs="alac"') !== '')

/** AAC tops out near 512 kbps in stereo, so a faster .m4a is ALAC. */
export const looksAlac = (s: Pick<Song, 'suffix' | 'bitRate'>) =>
  /^(m4a|mp4)$/i.test(s.suffix ?? '') && (s.bitRate ?? 0) >= 600

/** Source for a song, skipping the failed attempt when the format is known. */
export function songSource(s: Pick<Song, 'id' | 'suffix' | 'bitRate'>): string {
  const url = streamUrl(s.id)
  return looksAlac(s) && !playsAlac() ? transcoded(url) : url
}

/** The URL to load, given what has failed to decode before. */
export const playableSource = (url: string) => (undecodable.has(url) ? transcoded(url) : url)

/** After a media error: the transcoded URL to try next, if that can help. */
export function fallbackSource(url: string, error: Pick<MediaError, 'code'> | null): string | undefined {
  if (isLocal(url)) {
    // the browser may have thrown the file away
    const s = localUrls.get(url)
    if (!s) return undefined
    for (const [id, x] of local) if (x === s) local.delete(id)
    return s.from
  }
  // 3 = MEDIA_ERR_DECODE, 4 = MEDIA_ERR_SRC_NOT_SUPPORTED
  if (loweredTo(url) && (error?.code === 3 || error?.code === 4)) {
    unlowered.add(pathOf(url))
    return playableSource(pathOf(url))
  }
  if (isTranscoded(url) || (error?.code !== 3 && error?.code !== 4)) return undefined
  const plain = withoutReread(url)
  undecodable.add(plain)
  return transcoded(plain)
}

/** The transcode failed too, so decoding was not the problem (offline, missing file). */
export const forgetFallback = (url: string) => {
  unlowered.delete(pathOf(url))
  return undecodable.delete(original(withoutReread(url)))
}

let rereads = 0
let last: { url: string; at: number } | undefined
const withoutReread = (url: string) => url.replace(/[?&]reread=\d+$/, '')

/**
 * After a media error: the URL to load the song from again, to go on where it
 * stopped. 2 = MEDIA_ERR_NETWORK: the file changed while it was read, as when
 * its tags are edited, or the connection broke. Not twice at the same place:
 * then it is really gone.
 *
 * It is a new URL each time (the server ignores the addition), because Chrome
 * remembers the length of the file at the old one and would fail again.
 */
export function rereadSource(url: string, error: Pick<MediaError, 'code'> | null, at: number): string | undefined {
  const plain = withoutReread(url)
  if (error?.code !== 2 || (last?.url === plain && Math.abs(at - last.at) < 1)) return undefined
  last = { url: plain, at }
  return `${plain}${plain.includes('?') ? '&' : '?'}reread=${++rereads}`
}
