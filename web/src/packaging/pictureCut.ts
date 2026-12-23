// Which part of an original scan is used. Only this is stored, never the cut
// picture: the server makes the copies that are shown from the original
// (server/internal/api/cuts.go measures the same way).
import { cropArtwork, getRotatedSize, reduceRatio } from './cropArtwork'

/** The picture is turned clockwise by `rotation` degrees; the rest are fractions of the box around it. */
export interface PictureCut {
  rotation: number
  x: number
  y: number
  w: number
  h: number
}

export const WHOLE_PICTURE: PictureCut = { rotation: 0, x: 0, y: 0, w: 1, h: 1 }

const degrees = (v: number) => ((v % 360) + 360) % 360

/** A cut out of the picture lying on its side (turned a quarter anticlockwise), as one that comes out upright. */
export const standUp = (c: PictureCut): PictureCut => ({ rotation: degrees(c.rotation + 90), x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w })

/** The other way round. */
export const layDown = (c: PictureCut): PictureCut => ({ rotation: degrees(c.rotation - 90), x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w })

/** Where the lines of the cutter were for these neighbouring panels; null when they were not cut in one go. */
export function linesOf(cuts: PictureCut[]): { lines: number[]; top: number; bottom: number; rotation: number } | null {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4
  const [first] = cuts
  for (const [i, c] of cuts.entries()) {
    if (!near(c.rotation, first.rotation) || !near(c.y, first.y) || !near(c.h, first.h)) return null
    if (i && !near(c.x, cuts[i - 1].x + cuts[i - 1].w)) return null
  }
  const last = cuts[cuts.length - 1]
  return { lines: [...cuts.map((c) => c.x), last.x + last.w], top: first.y, bottom: first.y + first.h, rotation: first.rotation }
}

/** The cut as a picture of its own, for putting several together. */
export function cutOut(image: HTMLImageElement, c: PictureCut, maxPx?: number): string {
  const box = getRotatedSize(image.naturalWidth, image.naturalHeight, c.rotation)
  const [width, height] = [c.w * box.width, c.h * box.height]
  return cropArtwork(image, { x: c.x * box.width, y: c.y * box.height, width, height }, reduceRatio(width, height), c.rotation, maxPx)
}
