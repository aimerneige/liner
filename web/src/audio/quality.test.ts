import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../lumina/core/store'
import { audioChain } from './chain'
import { knowsNetwork, serverSource, sourceOf } from './quality'
import { dropLocalSong, fallbackSource, forgetFallback, isTranscoded, loweredTo, originOf, setLocalSong } from './source'

const flac = { id: 'f', suffix: 'flac', bitRate: 1000 }
const network = (type?: string) => Object.defineProperty(navigator, 'connection', { configurable: true, value: type && { type } })
const lowered = '/api/stream/f?format=mp3&maxBitRate=192'

beforeEach(() => useStore.setState((s) => ({ settings: { ...s.settings, streamQuality: '192', streamWhen: 'cellular' } })))
afterEach(() => network(undefined))

describe('streaming quality', () => {
  it('is lowered on a phone network, or always where the browser cannot tell', () => {
    network('wifi')
    expect(sourceOf(flac)).toBe('/api/stream/f')
    network('cellular')
    expect(sourceOf(flac)).toBe(lowered)
    network(undefined)
    expect(knowsNetwork()).toBe(false)
    expect(sourceOf(flac)).toBe(lowered)
    network('wifi')
    useStore.getState().setSetting('streamWhen', 'always')
    expect(sourceOf(flac)).toBe(lowered)
  })

  it('leaves songs alone that are no better', () => {
    expect(serverSource({ id: 'm', suffix: 'mp3', bitRate: 192 }, '192')).toBe('/api/stream/m')
    expect(serverSource({ id: 'm', suffix: 'mp3', bitRate: 320 }, '192')).toBe('/api/stream/m?format=mp3&maxBitRate=192')
    expect(serverSource(flac, 'original')).toBe('/api/stream/f')
  })

  it('goes back to the song itself when the server cannot convert it', () => {
    expect(loweredTo(lowered)).toBe(192)
    expect(isTranscoded(lowered)).toBe(true)
    expect(fallbackSource(lowered, { code: 2 })).toBeUndefined()
    expect(fallbackSource(lowered, { code: 4 })).toBe('/api/stream/f')
    expect(serverSource(flac, '192')).toBe('/api/stream/f')
    forgetFallback(lowered)
    expect(serverSource(flac, '192')).toBe(lowered)
  })

  it('says so in the audio path', () => {
    expect(audioChain({ song: flac, src: lowered, volume: 1, karaoke: 'off' })).toMatchObject({ verdict: 'lossy', lowered: 192, transcoded: false, local: false })
  })
})

it('plays a downloaded song from this browser, or from the server when that fails', () => {
  let n = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:x/${++n}`, revokeObjectURL: () => {} }))
  setLocalSong('f', new Blob(['x']), lowered)
  const url = sourceOf(flac)
  expect(url).toBe('blob:x/1')
  expect(sourceOf(flac)).toBe(url)
  expect(originOf(url)).toBe(lowered)
  expect(audioChain({ song: flac, src: url, volume: 1, karaoke: 'off' })).toMatchObject({ local: true, lowered: 192 })
  expect(fallbackSource(url, { code: 4 })).toBe(lowered)
  expect(sourceOf(flac)).toBe(lowered)
  dropLocalSong('f')
  vi.unstubAllGlobals()
})
