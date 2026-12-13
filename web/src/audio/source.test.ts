import { describe, expect, it } from 'vitest'
import { fallbackSource, forgetFallback, looksAlac, playableSource } from './source'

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
