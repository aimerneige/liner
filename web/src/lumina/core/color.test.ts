import { afterEach, expect, it, vi } from 'vitest'
import { extractPalette, hexToRgb, hslToRgb, mix, rgbToHsl, withAlpha } from './color'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('converts between RGB and HSL', () => {
  expect(rgbToHsl([255, 0, 0])).toEqual([0, 1, 0.5])
  expect(rgbToHsl([128, 128, 128]).slice(0, 2)).toEqual([0, 0])
  for (const rgb of [[12, 200, 99], [250, 10, 200], [1, 2, 3], [255, 255, 255]] as [number, number, number][]) {
    expect(hslToRgb(...rgbToHsl(rgb))).toEqual(rgb)
  }
})

it('reads and mixes hex colours', () => {
  expect(hexToRgb('#fa0')).toEqual([255, 170, 0])
  expect([mix('#000000', '#ffffff', 0), mix('#000000', '#ff8000', 0.5), mix('#000000', '#ffffff', 1)]).toEqual(['#000000', '#804000', '#ffffff'])
  expect(withAlpha('#102030', 0.5)).toBe('rgba(16,32,48,0.5)')
})

it('takes the palette from the picture: most of it, and its strongest colour', async () => {
  vi.stubGlobal('Image', class {
    decode = async () => {}
  })
  // three quarters dark blue, the rest red
  const pixels = (n: number) => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => [...(i < n * 3 ? [10, 20, 60] : [220, 30, 40]), 255][i % 4])
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: pixels(w * h) }),
  } as unknown as CanvasRenderingContext2D & ImageBitmapRenderingContext & GPUCanvasContext)
  const p = await extractPalette('/cover.jpg')
  expect([p.dominant, p.colors, p.isDark]).toEqual(['#0a143c', ['#0a143c', '#dc1e28'], true])
  const [r, g, b] = hexToRgb(p.vibrant)
  expect(r).toBeGreaterThan(Math.max(g, b) * 2)
})
