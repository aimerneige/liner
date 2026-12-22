import { describe, expect, it } from 'vitest'
import { fallbackSource, forgetFallback, looksAlac, playableSource, rereadSource } from './source'

describe('playback source', () => {
  it('tells ALAC from AAC by bit rate', () => {
    expect(looksAlac({ suffix: 'm4a', bitRate: 1808 })).toBe(true)
    expect(looksAlac({ suffix: 'm4a', bitRate: 256 })).toBe(false)
    expect(looksAlac({ suffix: 'flac', bitRate: 1808 })).toBe(false)
  })

  it('falls back to FLAC once and remembers it until that fails too', () => {
    const url = '/api/stream/a'
    expect(playableSource(url)).toBe(url)
    const alt = fallbackSource(url, { code: 4 })!
    expect(alt).toBe('/api/stream/a?format=flac')
    expect(playableSource(url)).toBe(alt)
    expect(fallbackSource(alt, { code: 4 })).toBeUndefined()
    forgetFallback(alt)
    expect(playableSource(url)).toBe(url)
  })

  it('does not transcode on network errors or aborts', () => {
    expect(fallbackSource('/api/stream/b', { code: 2 })).toBeUndefined()
    expect(fallbackSource('/api/stream/b', null)).toBeUndefined()
  })
})

it('reads a song again whose file changed, from a new address, but not over and over at one place', () => {
  const network = { code: 2 }
  const url = '/api/stream/9'
  expect(rereadSource(url, { code: 3 }, 10)).toBeUndefined()
  const again = rereadSource(url, network, 10)!
  expect(again).toMatch(/^\/api\/stream\/9\?reread=\d+$/)
  expect(rereadSource(again, network, 10.2)).toBeUndefined()
  const later = rereadSource(again, network, 80)!
  expect(later).toMatch(/^\/api\/stream\/9\?reread=\d+$/)
  expect(later).not.toBe(again)
  // the file at the new address cannot be decoded: remembered for the song
  const alt = fallbackSource(later, { code: 3 })!
  expect(alt).toBe('/api/stream/9?format=flac')
  expect(playableSource(url)).toBe(alt)
  const altAgain = rereadSource(alt, network, 5)!
  expect(altAgain).toMatch(/^\/api\/stream\/9\?format=flac&reread=\d+$/)
  forgetFallback(altAgain)
  expect(playableSource(url)).toBe(url)
})
