import { hexToRgb, hslToRgb, mix, rgbToHsl, toHex } from '../core/color'
import type { IdleVisual, StyleId } from '../core/store'
import type { Palette } from '../core/types'

export type Sculpture = 'silk' | 'orbit' | 'flower' | 'sea'

// Leave the crystal and its holographic turntable unobstructed in Prism.
const themes: Record<StyleId, { shape: Sculpture | null; colors?: [string, string]; paper?: boolean }> = {
  apple: { shape: 'silk' },
  spotify: { shape: 'silk' },
  ktv: { shape: 'silk', colors: ['#ff679f', '#57d8ff'] },
  space: { shape: 'orbit', colors: ['#8972ff', '#73ebff'] },
  cinema: { shape: 'sea', colors: ['#f69659', '#ffe6ac'] },
  live: { shape: 'sea', colors: ['#8b73ff', '#6aeaff'] },
  livehouse: { shape: 'sea', colors: ['#ff643d', '#ffda73'] },
  tide: { shape: 'sea', colors: ['#3889ff', '#87fff5'] },
  vinyl: { shape: 'orbit', colors: ['#a83e21', '#d99b44'], paper: true },
  bloom: { shape: 'flower', colors: ['#ed554d', '#ffaf61'], paper: true },
  prism: { shape: null, colors: ['#ad76ff', '#75ebff'] },
  cd: { shape: null },
  tape: { shape: 'silk', colors: ['#1f5f73', '#e0702f'], paper: true },
}

export function visualTheme(style: StyleId, mode: IdleVisual, palette: Palette, accent: string | null) {
  const theme = themes[style]
  const shape = mode === 'auto' ? theme.shape : mode === 'off' ? null : mode
  const color = style === 'apple' || style === 'vinyl' || style === 'cinema' ? palette.vibrant : accent ?? palette.vibrant
  const [h] = rgbToHsl(hexToRgb(color))
  // Give even a monochrome cover a second, neighbouring hue for the grazing light.
  const [base, edge] = theme.colors ?? [color, toHex(hslToRgb((h + 0.87) % 1, 0.88, 0.68))]
  return { shape, base: mix(base, color, theme.paper ? 0 : 0.22), edge, paper: !!theme.paper }
}
