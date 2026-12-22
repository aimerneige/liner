import { expect, it } from 'vitest'
import { t } from '../i18n'
import { fmtLong, fmtTime, qualityLabel, shuffled } from './format'

it('formats durations', () => {
  expect([0, 65.9, 3600, 3725, -5, NaN, Infinity].map(fmtTime)).toEqual(['0:00', '1:05', '1:00:00', '1:02:05', '0:00', '0:00', '0:00'])
  expect(fmtLong(29 * 60)).toBe(t('common.format.minutes', { m: 29 }))
  expect(fmtLong(59.6 * 60)).toBe(t('common.format.hoursMinutes', { h: 1, m: 0 })) // not "60 minutes"
})

it('names the quality of a file by what is known', () => {
  expect(qualityLabel({ suffix: 'flac', bitDepth: 24, sampleRate: 96000, bitRate: 3000 })).toBe('FLAC · 24bit/96kHz')
  expect(qualityLabel({ suffix: 'flac', bitDepth: 16, sampleRate: 44100 })).toBe('FLAC · 16bit/44.1kHz')
  expect(qualityLabel({ suffix: 'mp3', sampleRate: 44100, bitRate: 320 })).toBe('MP3 · 320kbps')
  expect(qualityLabel({})).toBe('')
})

it('shuffles a copy, keeping every item', () => {
  const list = Array.from({ length: 50 }, (_, i) => i)
  const out = shuffled(list)
  expect(list).toEqual(Array.from({ length: 50 }, (_, i) => i))
  expect(out).not.toEqual(list)
  expect(out.sort((a, b) => a - b)).toEqual(list)
})
