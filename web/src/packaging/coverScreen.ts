// A cover turned into something a one-colour press can print: its brightness,
// sampled once on a small grid, then broken into dots, lines or rings whose
// thickness follows it.
import { getCoverPalette } from './coverPalette'
import type { ArtworkScreen } from './types'

export interface CoverScreen {
  /** samples per side */
  size: number
  /** brightness 0 (black) to 1 (white), stretched to the full range */
  light: Float32Array
  /** the cover's main colours */
  swatches: string[]
  /** where most of the picture happens, as fractions of the cover */
  focus: [number, number]
}

const SIZE = 96

/** RGBA pixels of a square picture → its screen data */
export function readScreen(pixels: Uint8ClampedArray, size: number): CoverScreen {
  const light = new Float32Array(size * size)
  for (let i = 0; i < light.length; i++) {
    const alpha = pixels[i * 4 + 3] / 255
    const value = (pixels[i * 4] * 0.299 + pixels[i * 4 + 1] * 0.587 + pixels[i * 4 + 2] * 0.114) / 255
    light[i] = value * alpha + 1 - alpha
  }
  // Use the full range of the ink, and put the median at mid-tone: a dark or
  // washed-out cover would otherwise print as one solid or one empty area.
  const sorted = Float32Array.from(light).sort()
  const at = (share: number) => sorted[Math.round(share * (sorted.length - 1))]
  const [low, high] = [at(0.02), at(0.98)]
  const range = high - low
  if (range > 0.02) {
    const median = Math.min(0.85, Math.max(0.15, (at(0.5) - low) / range))
    const gamma = Math.min(1.8, Math.max(0.55, Math.log(0.5) / Math.log(median)))
    for (let i = 0; i < light.length; i++) light[i] = Math.min(1, Math.max(0, (light[i] - low) / range)) ** gamma
  } else light.fill(0.5)
  // the centre of gravity of the local contrast
  let [sum, sx, sy] = [0, 0, 0]
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x
      const edge = Math.abs(light[i + 1] - light[i - 1]) + Math.abs(light[i + size] - light[i - size])
      sum += edge
      sx += edge * x
      sy += edge * y
    }
  }
  return {
    size,
    light,
    swatches: getCoverPalette(pixels).swatches,
    focus: sum > 1 ? [sx / sum / (size - 1), sy / sum / (size - 1)] : [0.5, 0.5],
  }
}

const loaded = new Map<string, Promise<CoverScreen | null>>()

/** Sampled once per picture; null when it cannot be read. */
export function loadCoverScreen(url: string): Promise<CoverScreen | null> {
  const known = loaded.get(url)
  if (known) return known
  const reading = (async () => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE)
    return readScreen(context.getImageData(0, 0, SIZE, SIZE).data, SIZE)
  })().catch(() => {
    // it may be there next time
    loaded.delete(url)
    return null
  })
  loaded.set(url, reading)
  if (loaded.size > 60) loaded.delete(loaded.keys().next().value!)
  return reading
}

/** Brightness at a point of the picture, 0-1 in both directions; beyond its edges it is mirrored. */
export type Tone = (u: number, v: number) => number

const mirror = (value: number) => {
  const turned = Math.abs(value) % 2
  return turned > 1 ? 2 - turned : turned
}

export function coverTone({ size, light }: Pick<CoverScreen, 'size' | 'light'>): Tone {
  return (u, v) => {
    const [x, y] = [mirror(u) * (size - 1), mirror(v) * (size - 1)]
    const [left, top] = [Math.min(size - 2, Math.floor(x)), Math.min(size - 2, Math.floor(y))]
    const [dx, dy] = [x - left, y - top]
    const i = top * size + left
    return (light[i] * (1 - dx) + light[i + 1] * dx) * (1 - dy) + (light[i + size] * (1 - dx) + light[i + size + 1] * dx) * dy
  }
}

/** FNV-1a: the same album always gets the same picture */
export function seedOf(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619)
  return hash >>> 0
}

/** Stands in for the picture of an album without a cover: light falling over a few folds. */
export function inventedTone(seed: number): Tone {
  const random = (i: number) => {
    const value = Math.sin(seed % 10007 + i * 127.1) * 43758.5453
    return value - Math.floor(value)
  }
  const angle = random(1) * Math.PI
  const [ax, ay] = [Math.cos(angle), Math.sin(angle)]
  const [cx, cy, radius] = [0.25 + random(2) * 0.5, 0.2 + random(3) * 0.45, 0.16 + random(4) * 0.14]
  const [folds, bend, shift] = [2 + random(5) * 2.5, 0.5 + random(6) * 1.4, random(7) * 6]
  return (u, v) => {
    const along = u * ax + v * ay
    const across = v * ax - u * ay
    const fold = 0.5 + 0.5 * Math.sin((across * folds + Math.sin(along * 3 + shift) * bend * 0.3) * Math.PI * 2 + shift)
    const distance = Math.hypot(u - cx, v - cy)
    const sun = 1 / (1 + Math.exp((distance - radius) * 60))
    return Math.min(1, Math.max(0, fold * 0.8 + 0.08) * (1 - sun) + sun * 0.97)
  }
}

export interface ScreenArea {
  x: number
  y: number
  width: number
  height: number
  /** maps a point of the sheet onto the picture */
  map: (x: number, y: number) => [number, number]
  /** distance between dots or lines */
  pitch: number
  /** print the light parts (light ink on a dark ground) instead of the dark ones */
  negative?: boolean
  /** centre of the rings */
  centre?: [number, number]
}

const r1 = (value: number) => Math.round(value * 10) / 10

/** The picture as one colour of ink: SVG paths that take fill and stroke from `color`. */
export function drawScreen(kind: ArtworkScreen, tone: Tone, area: ScreenArea, color: string): string {
  const { x, y, width, height, map, pitch, negative } = area
  /** 0-1: how much of the paper is covered */
  const cover = (px: number, py: number) => {
    const value = tone(...map(px, py))
    return negative ? value : 1 - value
  }

  if (kind === 'dots') {
    // Dots of similar size share one stroked path: a move and a point each.
    const levels: string[][] = Array.from({ length: 15 }, () => [])
    const angle = Math.PI / 4
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const reach = Math.ceil(Math.hypot(width, height) / 2 / pitch) + 1
    const [cx, cy] = [x + width / 2, y + height / 2]
    for (let row = -reach; row <= reach; row++) {
      for (let column = -reach; column <= reach; column++) {
        const px = cx + (column * cos - row * sin) * pitch
        const py = cy + (column * sin + row * cos) * pitch
        if (px < x - pitch || px > x + width + pitch || py < y - pitch || py > y + height + pitch) continue
        const level = Math.round(Math.sqrt(cover(px, py)) * 15)
        if (level > 1) levels[level - 1].push(`M${Math.round(px)} ${Math.round(py)}h.1`)
      }
    }
    return `<g fill="none" stroke="${color}" stroke-linecap="round">${levels.map((dots, i) => dots.length ? `<path stroke-width="${r1((i + 1) / 15 * pitch * 1.32)}" d="${dots.join('')}"/>` : '').join('')}</g>`
  }

  // Lines and rings are ribbons: out along one edge, back along the other.
  const ribbons: string[] = []
  const ribbon = (points: { px: number; py: number; nx: number; ny: number }[]) => {
    let edge: [number, number, number, number][] = []
    const flush = () => {
      if (edge.length > 1) ribbons.push('M' + edge.map(([a, b]) => `${a} ${b}`).join('L') + 'L' + edge.reverse().map(([, , a, b]) => `${a} ${b}`).join('L') + 'Z')
      edge = []
    }
    for (const { px, py, nx, ny } of points) {
      const half = cover(px, py) * pitch * 0.47
      if (half < pitch * 0.035 || px < x - pitch || px > x + width + pitch || py < y - pitch || py > y + height + pitch) flush()
      else edge.push([r1(px + nx * half), r1(py + ny * half), r1(px - nx * half), r1(py - ny * half)])
    }
    flush()
  }
  const step = pitch * 0.9
  if (kind === 'lines') {
    const count = Math.ceil(width / step) + 1
    for (let py = y + pitch / 2; py < y + height + pitch / 2; py += pitch) {
      ribbon(Array.from({ length: count + 1 }, (_, i) => ({ px: x + i * step, py, nx: 0, ny: 1 })))
    }
  } else {
    const [cx, cy] = area.centre ?? [x + width / 2, y + height / 2]
    const reach = Math.hypot(Math.max(cx - x, x + width - cx), Math.max(cy - y, y + height - cy))
    for (let radius = pitch; radius < reach; radius += pitch) {
      const count = Math.max(16, Math.ceil(radius * 2 * Math.PI / step))
      ribbon(Array.from({ length: count + 1 }, (_, i) => {
        const [nx, ny] = [Math.cos(i / count * 2 * Math.PI), Math.sin(i / count * 2 * Math.PI)]
        return { px: cx + nx * radius, py: cy + ny * radius, nx, ny }
      }))
    }
  }
  return `<path fill="${color}" d="${ribbons.join('')}"/>`
}
