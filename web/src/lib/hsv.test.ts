import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex } from './hsv'

describe('hsv', () => {
  it('keeps a colour through HSV and back', () => {
    for (const hex of ['#000000', '#ffffff', '#8b5cf6', '#ff0000', '#00ff00', '#0000ff', '#123456'])
      expect(hsvToHex(hexToHsv(hex)!)).toBe(hex)
  })
  it('reads short and unprefixed forms, and nothing else', () => {
    expect(hsvToHex(hexToHsv('F0A')!)).toBe('#ff00aa')
    expect(hexToHsv('red')).toBeNull()
    expect(hexToHsv('#12345')).toBeNull()
  })
})
