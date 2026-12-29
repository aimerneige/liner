import { describe, expect, it } from 'vitest'
import { FULL, HUB, recordTape, reels, tapePosition } from './tapeGeometry'

describe('cassette', () => {
  it('splits an album over two sides, the first being the longer', () => {
    const tape = recordTape([300, 240, 260, 200, 280])
    expect(tape).toMatchObject({ turn: 3, minutes: 30, capacity: 900 })
    expect(recordTape([200])).toMatchObject({ turn: 1, minutes: 10 })
    expect(recordTape([3000, 3000]).minutes).toBe(120)
    expect(recordTape([6000, 3000]).minutes).toBe(200)
    expect(recordTape([0, 0]).capacity).toBeGreaterThan(0)
    expect(recordTape([]).capacity).toBeGreaterThan(0)
  })

  it('winds to the right on side A and back on side B without a jump', () => {
    const tape = recordTape([300, 240, 260, 200, 280])
    expect(tapePosition(tape, 0, 0)).toBe(0)
    expect(tapePosition(tape, 1, 10)).toBe(310)
    expect(tapePosition(tape, 2, 260)).toBe(tapePosition(tape, 3, 0))
    expect(tapePosition(tape, 3, 50)).toBe(750)
    expect(tapePosition(tape, 4, 280)).toBe(320)
  })

  it('moves the same tape off one reel and onto the other', () => {
    const start = reels(1800, 0)
    expect(start.left).toBeCloseTo(FULL)
    expect(start.right).toBeCloseTo(HUB)
    const middle = reels(1800, 900)
    expect(middle.left).toBeCloseTo(middle.right)
    // both turn anticlockwise, and a second of tape is 47.6 mm at the edge
    const next = reels(1800, 901)
    expect(next.leftAngle).toBeLessThan(middle.leftAngle)
    expect(next.rightAngle).toBeLessThan(middle.rightAngle)
    expect(((middle.rightAngle - next.rightAngle) * Math.PI) / 180 * middle.right).toBeCloseTo(47.6, 0)
  })
})
