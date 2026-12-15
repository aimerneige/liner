import { describe, expect, it } from 'vitest'
import { Groove } from './groove'

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
}

/** Plays `seconds` of a song at `bpm`, firing onsets the way the engine would. */
function play(g: Groove, bpm: number, seconds: number, opts: { start?: number; miss?: number; jitter?: number; offbeats?: boolean; seed?: number } = {}) {
  const { start = 0.31, miss = 0, jitter = 0, offbeats = false } = opts
  const random = rng(opts.seed ?? 7)
  const period = 60 / bpm
  const hits: number[] = []
  for (let t = start; t < seconds; t += period) {
    if (random() >= miss) hits.push(t + (random() - 0.5) * 2 * jitter)
    if (offbeats && random() < 0.25) hits.push(t + period / 2)
  }
  hits.sort((a, b) => a - b)
  const errors: number[] = []
  const dt = 1 / 60
  let next = 0
  for (let t = 0; t < seconds; t += dt) {
    g.advance(dt, bpm, true)
    while (next < hits.length && hits[next] <= t) {
      next++
      g.onset()
    }
    // Phase error measured against the true beat grid.
    const truth = (t - start) / period
    if (truth > 0) errors.push(((g.phase - truth) % 1 + 1.5) % 1 - 0.5)
  }
  return errors
}

describe('groove clock', () => {
  it('locks onto the beat grid of a steady song', () => {
    const g = new Groove()
    const errors = play(g, 128, 12)
    const tail = errors.slice(-120)
    expect(Math.max(...tail.map(Math.abs))).toBeLessThan(0.06)
    expect(g.lock).toBeGreaterThan(0.8)
  })

  it('stays locked through missed onsets, timing jitter and off-beat hits', () => {
    const g = new Groove()
    const errors = play(g, 96, 20, { miss: 0.3, jitter: 0.025, offbeats: true, seed: 3 })
    const tail = errors.slice(-300)
    expect(Math.max(...tail.map(Math.abs))).toBeLessThan(0.1)
    expect(g.lock).toBeGreaterThan(0.5)
  })

  it('never runs backwards and loses lock when the beat stops', () => {
    const g = new Groove()
    play(g, 140, 6)
    let prev = g.phase
    for (let i = 0; i < 600; i++) {
      g.advance(1 / 60, 140, true)
      expect(g.phase).toBeGreaterThan(prev)
      prev = g.phase
    }
    expect(g.lock).toBeLessThan(0.1)
  })

  it('holds still while paused and resets for a new track', () => {
    const g = new Groove()
    play(g, 120, 4)
    const p = g.phase
    g.advance(0.5, 120, false)
    expect(g.phase).toBe(p)
    g.reset()
    expect(g.phase).toBe(0)
    expect(g.lock).toBe(0)
  })
})
