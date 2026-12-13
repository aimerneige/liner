import { memo, useId, useMemo } from 'react'
import { ExtrudeGeometry, Path, Shape } from 'three'
import { BOOKLET_TAB_DIAMETER_MM, BOOKLET_TAB_OFFSET_MM, LID_WALL_MM } from '../packaging/album'

const SLOT_HEIGHT_MM = 1.15
const GRIP_PITCH_MM = .86
const CURVE_SEGMENTS = 4

interface FlangeDimensions {
  width: number
  depth: number
  hinge: number
  pivotX: number
  pinDepth: number
}

// X runs across the lid, local Y runs from the front panel towards the back.
// Render the extrusion in the same CSS 3D space as the pins and booklet.
function flangeFaces({ width, depth, hinge }: FlangeDimensions) {
  // One continuous outer plane all the way to the spine. The left hinge ear
  // extends deeper (almost to the back base), then steps up to a shallower
  // main body wall that mates with the back base along a stepped seam.
  const earDepth = depth
  const bodyDepth = depth * .79
  const corner = Math.min(.55, earDepth * .08)
  const stepRun = Math.min(1.6, (earDepth - bodyDepth) * .75)
  const stepStart = hinge
  const stepEnd = hinge + stepRun
  const profile = new Shape()
  profile.moveTo(corner, 0)
  profile.quadraticCurveTo(0, 0, 0, corner)
  profile.lineTo(0, earDepth - corner)
  profile.quadraticCurveTo(0, earDepth, corner, earDepth)
  profile.lineTo(stepStart, earDepth)
  profile.bezierCurveTo(
    stepStart + stepRun * .45, earDepth,
    stepStart + stepRun * .55, bodyDepth,
    stepEnd, bodyDepth,
  )
  profile.lineTo(width, bodyDepth)
  profile.lineTo(width, 0)
  profile.closePath()

  // Leave a smooth front rim; start both the grip ridges and the relief slots
  // right at its inner edge so the smooth rim stays unbroken.
  const gripTop = Math.min(1.4, depth * .14)
  const slotFront = gripTop
  const slotBack = slotFront + SLOT_HEIGHT_MM
  const slotRects: { x: number, y: number, width: number, height: number }[] = []
  for (const offset of [-BOOKLET_TAB_OFFSET_MM, BOOKLET_TAB_OFFSET_MM]) {
    const x = (width + hinge) / 2 + offset
    const radius = BOOKLET_TAB_DIAMETER_MM / 2 + .6
    slotRects.push({ x: x - radius, y: slotFront, width: radius * 2, height: SLOT_HEIGHT_MM })
    const slot = new Path()
    slot.moveTo(x - radius, slotFront)
    slot.lineTo(x + radius, slotFront)
    slot.lineTo(x + radius, slotBack)
    slot.lineTo(x - radius, slotBack)
    slot.closePath()
    profile.holes.push(slot)
  }
  const geometry = new ExtrudeGeometry(profile, { depth: LID_WALL_MM, bevelEnabled: false, curveSegments: CURVE_SEGMENTS })

  // One compound path per cap avoids seams between transparent triangles.
  const outline = [profile, ...profile.holes].map(path =>
    'M' + path.getPoints(CURVE_SEGMENTS).map(p => p.x + ' ' + p.y).join('L') + 'Z'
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
  return { outline, sides, slotRects, gripTop }
}

export default memo(function LidFlanges(dimensions: FlangeDimensions) {
  const id = useId()
  const { width, depth } = dimensions
  const { outline, sides, slotRects, gripTop } = useMemo(() => flangeFaces(dimensions), [dimensions])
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
            <path id={sheen + '-profile'} d={outline} fillRule="evenodd" clipRule="evenodd"
              fill={`url(#${sheen})`} stroke={face === 'outer' ? '#f3ffffb8' : 'none'} strokeWidth=".23" />
            {face === 'outer' && (
              <>
                {/* The SVG viewBox is in mm. Repeat across X independently of
                    wall depth and of the extrusion's world-space UVs. */}
                <defs>
                  <linearGradient id={sheen + '-grip'} gradientUnits="userSpaceOnUse"
                    x1="0" x2={GRIP_PITCH_MM} y1="0" y2="0" spreadMethod="repeat">
                    <stop stopColor="#112537" stopOpacity=".54" />
                    <stop offset=".26" stopColor="#172e43" stopOpacity=".26" />
                    <stop offset=".45" stopColor="#f3ffff" stopOpacity=".76" />
                    <stop offset=".72" stopColor="#d5efff" stopOpacity=".12" />
                    <stop offset="1" stopColor="#112537" stopOpacity=".54" />
                  </linearGradient>
                  <clipPath id={sheen + '-clip'}>
                    <use href={'#' + sheen + '-profile'} />
                  </clipPath>
                </defs>
                <rect className="jc-grip" x={0} y={gripTop} width={width} height={depth - gripTop}
                  clipPath={`url(#${sheen}-clip)`} fill={`url(#${sheen}-grip)`} />
              </>
            )}
            {face === 'inner' && slotRects.map((slot, i) => (
              <rect
                key={i}
                className="jc-slot-glint"
                x={slot.x}
                y={slot.y}
                width={slot.width}
                height={slot.height}
                fill="#efeae0"
                fillOpacity=".34"
                stroke="#f7ffff"
                strokeOpacity=".78"
                strokeWidth=".22"
              />
            ))}
          </svg>
        )
      })}
      {sides.map((style, i) => <i className="jc-flange-edge" key={i} style={style} />)}
      <i className="jc-boss jc-pin" />
    </div>
  ))
})
