import { streamUrl, type Song } from '../api/client'

/**
 * Which URL to play a song from. Browsers decode different formats: .m4a may
 * hold AAC (plays everywhere) or ALAC (Safari only), and the library does not
 * say which. Files the browser cannot decode are streamed as lossless FLAC.
 */

const TRANSCODE = 'format=flac'

/** original URLs this browser failed to decode */
const undecodable = new Set<string>()

export const isTranscoded = (url: string) => url.includes(TRANSCODE)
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
  // 3 = MEDIA_ERR_DECODE, 4 = MEDIA_ERR_SRC_NOT_SUPPORTED
  if (isTranscoded(url) || (error?.code !== 3 && error?.code !== 4)) return undefined
  const plain = withoutReread(url)
  undecodable.add(plain)
  return transcoded(plain)
}

/** The transcode failed too, so decoding was not the problem (offline, missing file). */
export const forgetFallback = (url: string) => undecodable.delete(original(withoutReread(url)))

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
