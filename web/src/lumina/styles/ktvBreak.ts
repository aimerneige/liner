import { findLineIndex } from '../core/lines'
import type { LyricLine } from '../core/types'

/** a pause between two lines at least this long clears the screen */
const LONG = 12
/** the sung line stays this long before it goes */
const LINGER = 2
/** the next lines are back this long before they are sung */
const LEAD = 5

/**
 * What the stage does between lines: `linger` keeps the line just sung instead
 * of turning to the next, `rest` leaves the screen to the picture, during a
 * long interlude and once the last line is over.
 */
export function ktvBreak(lines: LyricLine[], t: number): 'sing' | 'linger' | 'rest' {
  const i = findLineIndex(lines, t)
  const line = lines[i]
  if (!line || t < line.end) return 'sing'
  const sung = Math.max(line.end, line.background?.end ?? 0)
  const next = lines[i + 1]
  if (next && (next.start - sung < LONG || t >= next.start - LEAD)) return 'sing'
  return t < sung + LINGER ? 'linger' : 'rest'
}
