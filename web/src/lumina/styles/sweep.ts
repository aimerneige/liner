/** One timed token can occupy several visual rows. Follow its ink in reading
 * order instead of starting the same sweep on every row at once. */
export interface Fragment {
  x: number
  width: number
  top: number
  bottom: number
}

export function sweepEdge(parts: Fragment[], progress: number) {
  let remaining = parts.reduce((sum, part) => sum + part.width, 0) * progress
  for (const part of parts) {
    if (remaining <= part.width || part === parts.at(-1)) {
      return { x: part.x + remaining, top: part.top, bottom: part.bottom }
    }
    remaining -= part.width
  }
}
