/** Side of the square cover texture the ambient shader samples. */
export const COVER_TEX = 64

/**
 * Blurs RGBA pixels in place with three box passes per axis (close to a
 * Gaussian of sigma ≈ radius). Edges reflect, so the result tiles seamlessly
 * with MIRRORED_REPEAT wrapping.
 */
export function blurRGBA(px: Uint8ClampedArray, w: number, h: number, radius: number, passes = 3) {
  if (radius < 1) return
  const tmp = new Float32Array(px.length)
  const src = Float32Array.from(px)
  const reflect = (i: number, n: number) => {
    // reflect without repeating the edge sample: -1 → 0, n → n-1
    const p = 2 * n
    i = ((i % p) + p) % p
    return i < n ? i : p - 1 - i
  }
  const span = 2 * radius + 1
  const pass = (from: Float32Array, to: Float32Array, horizontal: boolean) => {
    const outer = horizontal ? h : w
    const inner = horizontal ? w : h
    for (let o = 0; o < outer; o++) {
      for (let ch = 0; ch < 4; ch++) {
        const at = (k: number) => (horizontal ? (o * w + reflect(k, w)) * 4 : (reflect(k, h) * w + o) * 4) + ch
        let sum = 0
        for (let k = -radius; k <= radius; k++) sum += from[at(k)]
        for (let k = 0; k < inner; k++) {
          to[at(k)] = sum / span
          sum += from[at(k + radius + 1)] - from[at(k - radius)]
        }
      }
    }
  }
  for (let i = 0; i < passes; i++) {
    pass(src, tmp, true)
    pass(tmp, src, false)
  }
  for (let i = 0; i < px.length; i++) px[i] = src[i]
}

/** Pushes each pixel away from its grey by `k` (blurring mixes colours toward grey). */
export function saturate(px: Uint8ClampedArray, k: number) {
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
    for (let c = 0; c < 3; c++) px[i + c] = l + (px[i + c] - l) * k
  }
}

/**
 * Shrinks a cover to a small, heavily blurred square. The shader stretches
 * this over the whole screen, so it must hold only soft colour fields: any
 * detail left in it shows up as blocks. The blur is done in JS because
 * canvas `filter` is missing in some browsers (Safari).
 */
export function coverTexture(img: CanvasImageSource & { width: number; height: number }): HTMLCanvasElement {
  // step down through 256 px so the shrink averages instead of skipping pixels
  const mid = document.createElement('canvas')
  mid.width = mid.height = 256
  const m = mid.getContext('2d')!
  m.imageSmoothingQuality = 'high'
  const side = Math.min(img.width, img.height) || 1
  m.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256)
  const c = document.createElement('canvas')
  c.width = c.height = COVER_TEX
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(mid, 0, 0, COVER_TEX, COVER_TEX)
  const data = g.getImageData(0, 0, COVER_TEX, COVER_TEX)
  blurRGBA(data.data, COVER_TEX, COVER_TEX, 3)
  saturate(data.data, 1.3)
  g.putImageData(data, 0, 0)
  return c
}
