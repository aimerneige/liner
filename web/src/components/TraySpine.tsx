import { memo, type CSSProperties } from 'react'
import type { TraySpineShape } from '../packaging/album'

const mm = (value: number) => `calc(var(--mm) * ${value})`
/** how thick the plastic is */
const WALL_MM = 1

/**
 * The raised spine of a tray and the side that slopes from it down to the
 * panel, moulded in one piece. Hollow underneath, as shows once a tray is turned.
 */
export const TraySpine = memo(function TraySpine({ shape, solid }: { shape: TraySpineShape; solid: boolean }) {
  const { leftMm, topMm, edgeMm, footMm, footDepthMm, insetMm } = shape
  const [run, drop] = [footMm - edgeMm, footDepthMm - topMm]
  const at = (depth: number) => `translateZ(calc(var(--D) / 2 - ${mm(depth)}))`
  const top = { left: mm(leftMm), width: mm(edgeMm - leftMm) }
  return (
    <div className="jc-tray-spine" style={{ '--spine-inset': mm(insetMm) } as CSSProperties}>
      <div className="jc-hinge" data-mesh={solid ? 'ribbedSpine' : 'smoothSpine'} style={{ ...top, transform: at(topMm) }} />
      <i className="jc-hinge-under" aria-hidden="true" style={{ ...top, transform: at(topMm + WALL_MM) }} />
      <i className="jc-hinge-edge" aria-hidden="true" style={{ left: mm(leftMm), width: mm(WALL_MM), transform: `${at(topMm)} rotateY(90deg)` }} />
      <i className="jc-spine-wall" data-mesh="spineSlope" aria-hidden="true"
        style={{ left: mm(edgeMm), width: mm(Math.hypot(run, drop)), transform: `${at(topMm)} rotateY(${Math.atan2(drop, run)}rad)` }} />
    </div>
  )
})

/** The two ends of that spine, from the side: x against depth. They turn on the pins of the lid. */
export const SpineEnds = memo(function SpineEnds({ shape, pin }: { shape: TraySpineShape; pin?: { xMm: number; depthMm: number } }) {
  const { leftMm, topMm, edgeMm, footMm, footDepthMm, insetMm } = shape
  const slope = (footMm - edgeMm) / (footDepthMm - topMm)
  const low = Math.min(Math.max(topMm + 2.4, (pin?.depthMm ?? 0) + 2), footDepthMm - .2)
  const box = [leftMm, topMm, footMm - leftMm, footDepthMm - topMm]
  // a hair inside the spine, so that no edge lies in the plane of another
  const [left, top, edge, foot, floor] = [leftMm + .08, topMm + .08, edgeMm - .08, footMm - .08, footDepthMm - .08]
  const outline = [
    [left, top], [edge, top], [foot, floor], [foot - WALL_MM, floor],
    [edge + slope * (low - top) - WALL_MM, low], [left + 1.4, low], [left, low - 1.4],
  ].map((p) => p.join(' ')).join('L')
  return ['top', 'bottom'].map((end) => (
    <svg key={end} className={'jc-spine-end ' + end} viewBox={box.join(' ')} aria-hidden="true"
      style={{ '--spine-inset': mm(insetMm), left: mm(box[0]), width: mm(box[2]), height: mm(box[3]), '--top': mm(topMm) } as CSSProperties}>
      <path d={`M${outline}Z`} />
      {pin && <circle cx={pin.xMm} cy={pin.depthMm} r={Math.min(1.15, (low - pin.depthMm) * .7)} />}
    </svg>
  ))
})
