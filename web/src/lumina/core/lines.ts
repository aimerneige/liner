import type { LyricLine, Word } from './types'

export function findLineIndex(lines: LyricLine[], t: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].start <= t) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

export function wordProgress(w: Word, t: number) {
  if (w.end <= w.start) return t >= w.start ? 1 : 0
  if (t <= w.start) return 0
  if (t >= w.end) return 1
  return (t - w.start) / (w.end - w.start)
}
