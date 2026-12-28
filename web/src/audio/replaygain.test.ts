import { expect, it } from 'vitest'
import { songGain } from './replaygain'

const both = { replayGain: { albumGain: -6.02, albumPeak: 0.9, trackGain: 6.02, trackPeak: 0.4 } }

it('goes by the album or the song, or by the one there is', () => {
  expect(songGain(both, 'album')).toBeCloseTo(0.5, 3)
  expect(songGain(both, 'track')).toBeCloseTo(2, 2)
  expect(songGain({ replayGain: { trackGain: -6.02 } }, 'album')).toBeCloseTo(0.5, 3)
  expect(songGain({ replayGain: { albumGain: -6.02 } }, 'track')).toBeCloseTo(0.5, 3)
})

it('leaves songs without tags alone, and all when off', () => {
  expect(songGain({}, 'album')).toBe(1)
  expect(songGain(undefined, 'track')).toBe(1)
  expect(songGain(both, 'off')).toBe(1)
})

it('makes nothing so loud that it clips', () => {
  const up = (trackPeak?: number) => songGain({ replayGain: { trackGain: 12, trackPeak } }, 'track')
  expect(up(0.5)).toBe(2)
  expect(up()).toBe(1) // the peak may be full scale
  expect(up(1.2)).toBe(1) // clipped in the file already
})
