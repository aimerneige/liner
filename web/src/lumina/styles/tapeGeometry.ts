// A compact cassette in millimetres. The album is recorded on both sides of
// one tape and the deck reverses at the turn, so the tape never has to jump:
// side A winds it onto the right reel, side B winds it back.
const SPEED = 47.625 // mm of tape a second
const LENGTHS = [10, 30, 46, 60, 90, 120]
export const HUB = 11
export const FULL = 24.7
export const SHELL = { width: 100.4, height: 63.8 }
export const REEL = { x: 28.95, y: 30 }
export const ROLLER = { x: 6.4, y: 57, radius: 3.1 }

export interface Tape {
  /** the C-number: minutes on both sides together */
  minutes: number
  /** seconds of tape on one side */
  capacity: number
  /** the first song of side B */
  turn: number
  /** seconds recorded before each song, and after the last */
  starts: number[]
}

export function recordTape(durations: number[]): Tape {
  const starts = [0]
  for (const d of durations) starts.push(starts[starts.length - 1] + Math.max(0, d || 0))
  const total = starts[durations.length]
  // side A is the longer one, as on a commercial tape
  const turn = Math.max(1, starts.findIndex((s) => s >= total / 2))
  const side = starts[turn] ?? 0
  const minutes = LENGTHS.find((m) => m * 30 >= side) ?? Math.ceil(side / 300) * 10
  return { minutes, capacity: minutes * 30, turn, starts }
}

/** seconds of tape on the right reel */
export function tapePosition(tape: Tape, song: number, time: number) {
  const at = (tape.starts[song] ?? 0) + time
  const turn = tape.starts[tape.turn]
  const position = song < tape.turn ? at : 2 * turn - at
  return Math.min(tape.capacity, Math.max(0, position))
}

/** the packs' radii in mm, and how far each reel has turned in degrees */
export function reels(capacity: number, position: number) {
  // the area of a pack grows evenly with the tape on it
  const k = (FULL ** 2 - HUB ** 2) / (capacity * SPEED)
  const pack = (seconds: number) => Math.sqrt(HUB ** 2 + k * seconds * SPEED)
  const left = pack(capacity - position)
  const right = pack(position)
  const turned = (radius: number) => ((2 * (radius - HUB)) / k) * (180 / Math.PI)
  // both reels turn anticlockwise on side A
  return { left, right, leftAngle: turned(left), rightAngle: -turned(right) }
}

/** the tape between the packs, over the two guide rollers */
export function tapePath(left: number, right: number) {
  const dx = ROLLER.x - REEL.x
  const dy = ROLLER.y - REEL.y
  const r = ROLLER.radius
  // The straight length touches both rims on the same side, not the roller's centre.
  const tangent = (radius: number, mirror: boolean) => {
    const angle = Math.atan2(dy, dx) + Math.acos((radius - r) / Math.hypot(dx, dy))
    const point = (centre: typeof REEL, distance: number) => {
      const x = centre.x + distance * Math.cos(angle)
      const y = centre.y + distance * Math.sin(angle)
      return `${(mirror ? SHELL.width - x : x).toFixed(2)} ${y.toFixed(2)}`
    }
    return { pack: point(REEL, radius), roller: point(ROLLER, r) }
  }
  const from = tangent(left, false)
  const to = tangent(right, true)
  const arc = `A${r} ${r} 0 0 0 `
  return `M${from.pack}L${from.roller}${arc}${ROLLER.x} ${ROLLER.y + r}H${SHELL.width - ROLLER.x}${arc}${to.roller}L${to.pack}`
}
