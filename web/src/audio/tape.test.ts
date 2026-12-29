import { describe, expect, it } from 'vitest'
import { tapeCurve } from './tape'

describe('tape sound', () => {
  it('keeps silence silent and never exceeds full scale', () => {
    const curve = tapeCurve()
    const middle = (curve.length - 1) / 2
    expect(curve[middle]).toBe(0)
    expect(curve[0]).toBe(-1)
    expect(curve[curve.length - 1]).toBe(1)
    for (let i = 0; i <= middle; i++) expect(curve[middle + i]).toBeCloseTo(-curve[middle - i], 6)
  })

  it('has few levels, and rises throughout', () => {
    const curve = tapeCurve()
    expect(new Set(curve).size).toBeLessThan(100)
    for (let i = 1; i < curve.length; i++) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1])
  })
})
