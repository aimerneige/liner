import { expect, it } from 'vitest'
import { armAngle, grooveFraction, pivot } from './grooveGeometry'

it('tracks the playable band with a fixed-length arm and a reversible cue position', () => {
  for (const p of [0, 0.1, 0.5, 0.9, 1]) {
    const a = armAngle(p) * Math.PI / 180
    const x = pivot.x - 510 * Math.sin(a)
    const y = pivot.y + 510 * Math.cos(a)
    expect(Math.hypot(x - 375, y - 372)).toBeCloseTo(314 - 176 * p)
    expect(grooveFraction(armAngle(p))).toBeCloseTo(p)
  }
  expect(grooveFraction(0)).toBeCloseTo(0)
  expect(grooveFraction(90)).toBeCloseTo(1)
})
