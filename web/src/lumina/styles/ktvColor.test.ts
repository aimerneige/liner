import { expect, it } from 'vitest'
import { hexToRgb, rgbToHsl } from '../core/color'
import { contrast, OUTLINE, sungColor } from './ktvColor'

it('keeps sung KTV lyrics readable and apart from the unsung ones, whatever the accent', () => {
  for (const wanted of ['#2aa7ff', '#ff4f9a', '#35e08b', '#8b5cf6', '#0000ff', '#3b2d6b', '#e60000', '#ffff00', '#ffffff', '#000000', '#fef6ff']) {
    const color = sungColor(wanted)
    expect(contrast(color, OUTLINE), wanted).toBeGreaterThanOrEqual(7)
    expect(contrast(color, '#ffffff'), wanted).toBeGreaterThanOrEqual(1.5)
  }
})

it('leaves a colour that reads well alone, and keeps the hue of others', () => {
  expect(sungColor('#35e08b')).toBe('#35e08b')
  expect(rgbToHsl(hexToRgb(sungColor('#0000ff')))[0]).toBeCloseTo(2 / 3, 2)
})
