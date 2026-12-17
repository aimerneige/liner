import { describe, expect, it } from 'vitest'
import { audioChain, chainBadge, codecOf } from './chain'

const flac = { suffix: 'flac', bitRate: 1046, sampleRate: 48000, bitDepth: 24 }

describe('audio chain', () => {
  it('names codecs and whether they are lossless', () => {
    expect(codecOf(flac)).toEqual({ codec: 'FLAC', lossless: true })
    expect(codecOf({ suffix: 'm4a', bitRate: 1800 })).toEqual({ codec: 'ALAC', lossless: true })
    expect(codecOf({ suffix: 'm4a', bitRate: 256 })).toEqual({ codec: 'AAC', lossless: false })
    expect(codecOf({ suffix: 'mp3' })).toEqual({ codec: 'MP3', lossless: false })
    expect(codecOf({})).toEqual({ codec: '?', lossless: false })
  })

  it('is lossless for an untouched lossless file at full volume', () => {
    const c = audioChain({ song: flac, src: '/api/stream/a', outputRate: 48000, volume: 1, karaoke: 'off' })
    expect(c).toMatchObject({ verdict: 'lossless', transcoded: false, resampled: false, gainDb: 0 })
  })

  it('reports the FLAC transcode, resampling and attenuation', () => {
    const c = audioChain({
      song: { suffix: 'm4a', bitRate: 1800, sampleRate: 44100, bitDepth: 16 },
      src: '/api/stream/a?format=flac',
      outputRate: 48000,
      volume: 0.5,
      karaoke: 'off',
    })
    expect(c).toMatchObject({ codec: 'ALAC', verdict: 'lossless', transcoded: true, resampled: true })
    expect(c.gainDb).toBeCloseTo(-6.02, 2)
  })

  it('does not claim resampling before the output rate is known', () => {
    expect(audioChain({ song: flac, src: '/api/stream/a', volume: 1, karaoke: 'off' }).resampled).toBe(false)
  })

  it('marks lossy sources and karaoke processing', () => {
    expect(audioChain({ song: { suffix: 'mp3', bitRate: 320 }, src: '/x', volume: 1, karaoke: 'off' }).verdict).toBe('lossy')
    expect(audioChain({ song: flac, src: '/x', volume: 1, karaoke: 'algorithm' }).verdict).toBe('processed')
  })

  it('writes a short badge', () => {
    expect(chainBadge({ codec: 'FLAC', bitDepth: 24, sampleRate: 44100 })).toBe('FLAC 24/44.1')
    expect(chainBadge({ codec: 'MP3', bitRate: 320 })).toBe('MP3 320k')
    expect(chainBadge({ codec: 'OGG' })).toBe('OGG')
  })
})
