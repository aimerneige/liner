import { describe, expect, it } from 'vitest'
import { blurRGBA, saturate } from './coverTexture'

const img = (w: number, h: number, f: (x: number, y: number) => number) => {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([f(x, y), f(x, y), f(x, y), 255], (y * w + x) * 4)
  return px
}

describe('blurRGBA', () => {
  it('keeps a flat image flat', () => {
    const px = img(8, 8, () => 120)
    blurRGBA(px, 8, 8, 3)
    expect([...new Set(px)].sort()).toEqual([120, 255])
  })

  it('spreads a hard edge into a ramp', () => {
    const px = img(16, 4, (x) => (x < 8 ? 0 : 255))
    blurRGBA(px, 16, 4, 2)
    const row = Array.from({ length: 16 }, (_, x) => px[x * 4])
    for (let x = 1; x < 16; x++) expect(row[x]).toBeGreaterThanOrEqual(row[x - 1])
    expect(row[7]).toBeGreaterThan(40)
    expect(row[8]).toBeLessThan(215)
  })

  it('reflects at the edges so a mirrored tile has no seam', () => {
    // a bright left edge must stay brightest at the edge, not bleed in from the right side
    const px = img(16, 1, (x) => (x === 0 ? 255 : 0))
    blurRGBA(px, 16, 1, 2)
    expect(px[15 * 4]).toBe(0)
    expect(px[0]).toBeGreaterThan(px[4 * 4])
  })
})

describe('saturate', () => {
  it('leaves greys alone and pushes colour out', () => {
    const px = new Uint8ClampedArray([100, 100, 100, 255, 150, 100, 100, 255])
    saturate(px, 1.5)
    expect([...px.slice(0, 3)]).toEqual([100, 100, 100])
    expect(px[4]).toBeGreaterThan(150)
  })
})
