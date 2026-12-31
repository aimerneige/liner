import { hexToRgb, hslToRgb, rgbToHsl, toHex } from '../core/color'

/** the outline of every lyric on the KTV stage, sung or not (ktv.css) */
export const OUTLINE = '#0b1630'

function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/**
 * The colour of sung lyrics: the wanted hue, light enough to read against the
 * dark outline, and not so pale that it passes for the white of what is still
 * to be sung.
 */
export function sungColor(wanted: string) {
  const [h, s, l] = rgbToHsl(hexToRgb(wanted))
  const at = (v: number) => toHex(hslToRgb(h, s, v))
  let light = l
  while (light < 1 && contrast(at(light), OUTLINE) < 7) light += 0.01
  while (light > 0 && contrast(at(light), '#ffffff') < 1.5) light -= 0.01
  return light === l ? wanted : at(light)
}
