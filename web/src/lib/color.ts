export interface Palette {
  dominant: string
  vibrant: string
  muted: string
  dark: string
  light: string
  colors: string[]
  isDark: boolean
}

type RGB = [number, number, number]

export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return [h, s, l]
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  const f = (n: number) => {
    const k = (n + h * 12) % 12
    const a = s * Math.min(l, 1 - l)
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return [f(0), f(8), f(4)]
}

export const toHex = ([r, g, b]: RGB) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '')
  const n = parseInt(
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h,
    16,
  )
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function mix(a: string, b: string, t: number) {
  const A = hexToRgb(a)
  const B = hexToRgb(b)
  return toHex([0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t)) as RGB)
}

export function withAlpha(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

function adjust(rgb: RGB, sMul: number, l: number): string {
  const [h, s] = rgbToHsl(rgb)
  return toHex(hslToRgb(h, Math.min(1, s * sMul), l))
}

export const DEFAULT_PALETTE: Palette = {
  dominant: '#3b2d6b',
  vibrant: '#8b5cf6',
  muted: '#5b5f86',
  dark: '#0d0b1a',
  light: '#e9e4ff',
  colors: ['#8b5cf6', '#ec4899', '#06b6d4', '#3b2d6b', '#f59e0b'],
  isDark: true,
}

export async function extractPalette(src: string): Promise<Palette> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = src
  await img.decode()
  const N = 48
  const cv = document.createElement('canvas')
  cv.width = cv.height = N
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, N, N)
  const data = ctx.getImageData(0, 0, N, N).data
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    e.n++
    e.r += r
    e.g += g
    e.b += b
    buckets.set(key, e)
  }
  const cols = [...buckets.values()]
    .map((e) => ({ n: e.n, rgb: [e.r / e.n, e.g / e.n, e.b / e.n].map(Math.round) as RGB }))
    .sort((a, b) => b.n - a.n)

  // merge near colors into up to 6 distinct swatches
  const swatches: { n: number; rgb: RGB }[] = []
  for (const c of cols) {
    const near = swatches.find((s) => Math.hypot(s.rgb[0] - c.rgb[0], s.rgb[1] - c.rgb[1], s.rgb[2] - c.rgb[2]) < 56)
    if (near) near.n += c.n
    else if (swatches.length < 8) swatches.push({ ...c })
  }
  swatches.sort((a, b) => b.n - a.n)
  const dominant = swatches[0]?.rgb ?? [60, 45, 107]
  const score = (rgb: RGB) => {
    const [, s, l] = rgbToHsl(rgb)
    return s * (1 - Math.abs(l - 0.55) * 1.6)
  }
  const vibrant = [...swatches].sort((a, b) => score(b.rgb) - score(a.rgb))[0]?.rgb ?? dominant
  const lum = (rgb: RGB) => (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255
  const avgLum = swatches.reduce((a, s) => a + lum(s.rgb) * s.n, 0) / swatches.reduce((a, s) => a + s.n, 0)

  const [vh, vs] = rgbToHsl(vibrant)
  return {
    dominant: toHex(dominant),
    vibrant: toHex(hslToRgb(vh, Math.max(0.55, vs), 0.58)),
    muted: adjust(dominant, 0.6, 0.42),
    dark: adjust(dominant, 0.9, 0.09),
    light: adjust(vibrant, 0.5, 0.9),
    colors: swatches.slice(0, 5).map((s) => toHex(s.rgb)),
    isDark: avgLum < 0.5,
  }
}
