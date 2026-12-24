/** Hue in degrees, saturation and value from 0 to 1. */
export interface HSV {
  h: number
  s: number
  v: number
}

/** #rrggbb (or #rgb) as HSV; null for anything else. */
export function hexToHsv(hex: string): HSV | null {
  let x = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())?.[1]
  if (!x) return null
  if (x.length === 3) x = [...x].map((c) => c + c).join('')
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: max ? d / max : 0, v: max }
}

export function hsvToHex({ h, s, v }: HSV): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    const c = v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
    return Math.round(c * 255).toString(16).padStart(2, '0')
  }
  return '#' + channel(5) + channel(3) + channel(1)
}
