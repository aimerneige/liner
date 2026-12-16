// Coordinates in the turntable's 1000 × 740 top view. The cartridge traces
// a circle about the pivot, while the groove radius decreases with time.
export const pivot = { x: 850, y: 194 }
const dx = pivot.x - 375
const dy = 372 - pivot.y
const distance = Math.hypot(dx, dy)
const length = 510
const outer = 314
const inner = 138
const center = Math.atan2(dx, dy)
const deg = 180 / Math.PI

export function armAngle(fraction: number) {
  const radius = outer + (inner - outer) * fraction
  const cos = (distance ** 2 + length ** 2 - radius ** 2) / (2 * distance * length)
  return (center - Math.acos(cos)) * deg
}

export function grooveFraction(angle: number) {
  const bounded = Math.max(armAngle(0), Math.min(armAngle(1), angle))
  const radius = Math.hypot(dx - length * Math.sin(bounded / deg), dy - length * Math.cos(bounded / deg))
  return Math.min(1, Math.max(0, (outer - radius) / (outer - inner)))
}
