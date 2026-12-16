import { describe, expect, it } from 'vitest'
import { BANDS, FRAMES, SpectrumHistory } from './spectrumHistory'

describe('instrumental spectrum', () => {
  it.each([44100, 48000, 96000])('puts a 1 kHz tone at the midpoint at %i Hz', rate => {
    const fft = new Uint8Array(1024)
    fft[Math.round(1000 * 2048 / rate)] = 220
    const data = new SpectrumHistory()
    data.sample(fft, rate, 0, 1 / 60)
    const strongest = data.levels.indexOf(Math.max(...data.levels))
    expect(Math.abs(strongest - BANDS / 2)).toBeLessThanOrEqual(1)
    expect(data.levels[strongest]).toBeGreaterThan(.5)
  })

  it('holds the peak briefly, then releases it while keeping the latest sample in front', () => {
    const data = new SpectrumHistory()
    const fft = new Uint8Array(1024).fill(150)
    data.sample(fft, 48000, 0, .1)
    const initial = data.levels[0]
    fft.fill(0)
    data.sample(fft, 48000, .1, .1)
    expect(data.peaks[0]).toBe(initial)
    expect(data.levels[0]).toBeLessThan(initial)
    expect(data.rows[0]).toBeLessThan(data.rows[3 * BANDS])
    for (let i = 2; i <= 5; i++) data.sample(fft, 48000, i / 10, .1)
    expect(data.peaks[0]).toBeLessThan(initial)
    expect(data.peaks[0]).toBeGreaterThan(data.levels[0])
  })

  it('bounds the history by media time and discards old peaks after seeking', () => {
    const data = new SpectrumHistory()
    const fft = new Uint8Array(1024).fill(200)
    for (let i = 0; i <= 480; i++) data.sample(fft, 44100, i / 60, 1 / 60)
    expect(data.count).toBe(FRAMES)
    fft.fill(0)
    for (const time of [1, 20]) {
      data.sample(fft, 44100, time, .02)
      expect(data.count).toBe(1)
      expect(Math.max(...data.peaks)).toBe(0)
    }
  })
})
