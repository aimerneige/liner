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
const transcoded = (url: string) => `${url}${url.includes('?') ? '&' : '?'}${TRANSCODE}`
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
  undecodable.add(url)
  return transcoded(url)
}

/** The transcode failed too, so decoding was not the problem (offline, missing file). */
export const forgetFallback = (url: string) => undecodable.delete(original(url))
