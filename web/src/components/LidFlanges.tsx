import { memo, useId, useMemo } from 'react'
import { ExtrudeGeometry, Path, Shape } from 'three'
import { BOOKLET_TAB_DIAMETER_MM, BOOKLET_TAB_OFFSET_MM, LID_WALL_MM } from '../packaging/album'

const SLOT_HEIGHT_MM = 1.5

// X runs across the lid, local Y runs from the front panel towards the back.
// Render the extrusion in the same CSS 3D space as the pins and booklet.
function flangeFaces(width: number, depth: number) {
  const profile = new Shape()
  profile.moveTo(0, 0)
  profile.lineTo(0, depth)
  profile.lineTo(width, depth)
  profile.lineTo(width, 0)
  profile.closePath()

  // Keep the original centre, leaving a front rim even on custom 2 mm cases.
  const slotFront = Math.max(.05, depth * .35 - SLOT_HEIGHT_MM / 2)
  const slotBack = slotFront + SLOT_HEIGHT_MM
  for (const offset of [-BOOKLET_TAB_OFFSET_MM, BOOKLET_TAB_OFFSET_MM]) {
    const x = width / 2 + offset
    const radius = BOOKLET_TAB_DIAMETER_MM / 2 + .6
    const slot = new Path()
    slot.moveTo(x - radius, slotFront)
    slot.lineTo(x + radius, slotFront)
    slot.lineTo(x + radius, slotBack)
    slot.lineTo(x - radius, slotBack)
    slot.closePath()
    profile.holes.push(slot)
  }
  const geometry = new ExtrudeGeometry(profile, { depth: LID_WALL_MM, bevelEnabled: false })

  // One compound path per cap avoids seams between transparent triangles.
  const outline = [profile, ...profile.holes].map(path =>
    'M' + path.getPoints().map(p => p.x + ' ' + p.y).join('L') + 'Z'
  ).join('')
  const sides = []
  const p = geometry.getAttribute('position')
  // An unbevelled, single-step extrusion has two triangles (a,b,d b,c,d)
  // per edge in the side material group, including the four walls of each hole.
  const { start, count } = geometry.groups[1]
  for (let i = start; i < start + count; i += 6) {
    const x = p.getX(i), y = p.getY(i)
    const dx = p.getX(i + 1) - x, dy = p.getY(i + 1) - y
    sides.push({
      left: `calc(var(--mm) * ${x})`,
      top: `calc(var(--mm) * ${y})`,
      width: `calc(var(--mm) * ${Math.hypot(dx, dy)})`,
      height: `calc(var(--mm) * ${p.getZ(i + 2)})`,
      transform: `rotateZ(${Math.atan2(dy, dx)}rad) rotateX(90deg)`,
    })
  }
  geometry.dispose()
  return { outline, sides }
}

export default memo(function LidFlanges({ width, depth }: { width: number, depth: number }) {
  const id = useId()
  const { outline, sides } = useMemo(() => flangeFaces(width, depth), [width, depth])
  return (['top', 'bottom'] as const).map(edge => (
    <div className={`jc-lid-flange ${edge}`} key={edge} aria-hidden="true">
      {['outer', 'inner'].map(face => {
        const sheen = id + edge + face
        return (
          <svg key={face} className={'jc-flange-face ' + face} viewBox={`0 0 ${width} ${depth}`} preserveAspectRatio="none">
            <defs>
              <linearGradient id={sheen} x2="0" y2="1">
                <stop stopColor="#f7ffff" stopOpacity=".85" />
                <stop offset=".09" stopColor="#102335" stopOpacity=".52" />
                <stop offset=".26" stopColor="#d2e9f5" stopOpacity=".35" />
                <stop offset=".65" stopColor="#8caabb" stopOpacity=".17" />
                <stop offset=".88" stopColor="#122636" stopOpacity=".54" />
                <stop offset="1" stopColor="#effaff" stopOpacity=".82" />
              </linearGradient>
            </defs>
            <path d={outline} fillRule="evenodd" fill={`url(#${sheen})`} stroke="#f3ffffb8" strokeWidth=".23" />
          </svg>
        )
      })}
      {sides.map((style, i) => <i className="jc-flange-edge" key={i} style={style} />)}
      <i className="jc-arm"><i className="jc-boss" /></i>
    </div>
  ))
})
