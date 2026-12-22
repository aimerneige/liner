import { motion } from 'motion/react'
import { memo, useId, type CSSProperties, type ReactNode } from 'react'
import type { flipTrayProfile } from '../packaging/album'

type Profile = ReturnType<typeof flipTrayProfile>
type Point = readonly [x: number, y: number]

/** the arms, in mm along the hinge: one near either end, each tray a step further in */
const ARM_MM = 2.3
const ARM_PLAY_MM = .25
const armTops = (length: number, tray: number) => {
  const top = 2.9 + tray * 3.2
  return [top, length - top - ARM_MM]
}

const mm = (value: number) => `calc(var(--mm) * ${value})`
const path = (points: readonly Point[]) => 'M' + points.map((p) => p.join(' ')).join('L') + 'Z'
/** x of the leaning side of the spine at a depth */
const leaning = ({ spine }: Profile, depth: number) => spine.edgeMm + (depth - spine.topMm) * spine.slope
/** where the panel of a tray starts, clear of that side */
const panelStart = (profile: Profile, tray: number) => leaning(profile, profile.frontMm + profile.pitchMm * tray + profile.trayMm) + .3

/** How far an arm reaches into the spine behind the axis, and how deep. */
const reach = ({ axisX, scale, floorMm, spine }: Profile) => ({
  left: Math.max(axisX - 4.35 * scale, spine.leftMm + .6),
  bottom: Math.min(spine.topMm + 5.2 * scale, floorMm - .4),
})

/**
 * One arm from the side, x against depth: a block around the axis inside the
 * spine, a neck through the slot down to the tray, and a rib along its panel.
 */
function armOutline(profile: Profile, tray: number): Point[] {
  const { spine, scale, trayMm } = profile
  const { left, bottom } = reach(profile)
  const front = profile.frontMm + profile.pitchMm * tray
  const web = [front + trayMm * .38, front + trayMm * .62]
  const start = panelStart(profile, tray)
  const neck = 2 * scale
  const top = spine.topMm + .2 * scale
  const under = Math.min(bottom, web[1] - .2)
  return [
    [left, top],
    [spine.edgeMm - .15, top],
    [leaning(profile, front) - .05, front + trayMm * .1],
    [start + 3.4, front + trayMm * .16],
    [start + 4.4, web[0] - .02],
    [start - .02, web[0] - .02],
    [start - .02, web[1]],
    [leaning(profile, web[1]) - neck, web[1]],
    [leaning(profile, under) - neck - .3 * scale, under],
    [left, under],
  ]
}

/** the edges of that outline where it is one with the panel */
const SEAM = [4, 5]

/** A flat plate of plastic: its outline on two faces, joined by the edges that show. */
function Plate({ outline, seam, thickness, children }: { outline: Point[]; seam: number[]; thickness: number; children?: ReactNode }) {
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1])
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const [width, height] = [Math.max(...xs) - x, Math.max(...ys) - y]
  return (
    <>
      {[0, thickness].map((z) => (
        <svg key={z} viewBox={[x, y, width, height].join(' ')}
          style={{ left: mm(x), top: mm(y), width: mm(width), height: mm(height), transform: `translateZ(${mm(z)})` }}>
          <path d={path(outline)} className="jc-arm-face" />
          {children}
        </svg>
      ))}
      {outline.map(([ax, ay], i) => {
        if (seam.includes(i)) return null
        const [bx, by] = outline[(i + 1) % outline.length]
        const angle = Math.atan2(by - ay, bx - ax)
        return (
          <i key={i} className="jc-arm-edge" style={{
            left: mm(ax), top: mm(ay), width: mm(Math.hypot(bx - ax, by - ay)), height: mm(thickness),
            transform: `rotateZ(${angle}rad) rotateX(90deg)`,
            // edges facing the viewer are lit, those facing the back are not
            '--lit': (.5 + .5 * Math.cos(angle)).toFixed(2),
          } as CSSProperties} />
        )
      })}
    </>
  )
}

const Arm = memo(function Arm({ profile, tray, top }: { profile: Profile; tray: number; top: number }) {
  const { axisX, axisDepth, scale } = profile
  const lock = axisX - 2.5 * scale
  return (
    <div className="jc-arm" data-mesh="flipHinge" style={{ top: mm(top) }} aria-hidden="true">
      <Plate outline={armOutline(profile, tray)} seam={SEAM} thickness={ARM_MM}>
        {/* the bore for the pin, and the one that holds the tray still until the case is assembled */}
        <circle className="jc-arm-bore" cx={axisX} cy={axisDepth} r={.72 * scale} />
        {lock > reach(profile).left + .8 && <circle className="jc-arm-bore" cx={lock} cy={axisDepth + 2.2 * scale} r={.5 * scale} />}
      </Plate>
    </div>
  )
})

/**
 * What the trays need of the raised spine: a side leaning towards the disc, and
 * for every arm a slot, open at the top and through that side, with the pin in it.
 */
export const HingeSpine = memo(function HingeSpine({ profile, trays, length, paper }: {
  profile: Profile
  trays: number
  length: number
  /** a paper case has no other spine to hang the trays on */
  paper: boolean
}) {
  const id = useId()
  const { spine, floorMm, axisX, axisDepth, scale } = profile
  const slots = spineSlots(length, trays)
  const height = floorMm - spine.topMm
  const lean = Math.hypot(height, height * spine.slope)
  const { left, bottom } = reach(profile)
  const start = left - .3
  const top = `translateZ(calc(var(--D) / 2 - ${mm(spine.topMm)}))`
  // the walls of a slot reach down past the arm and end at the leaning side
  const deep = bottom + .2 - spine.topMm
  const mouth = spine.edgeMm - start
  const foot = mouth + deep * spine.slope
  const cheek = { width: mm(foot), height: mm(deep), clipPath: `polygon(0 0,${mm(mouth)} 0,100% 100%,0 100%)` }
  const walls = [0, ...slots.flat(), length]
  return (
    <div className="jc-hinge-spine" data-mesh="hingeSpine" aria-hidden="true">
      {paper && <i className="jc-hinge-top" style={{ left: mm(spine.leftMm), width: mm(spine.edgeMm - spine.leftMm), clipPath: slottedTop(profile, length, trays), transform: top }} />}
      <svg className="jc-hinge-side" viewBox={`0 0 ${lean} ${length}`} style={{
        left: mm(spine.edgeMm), width: mm(lean), transform: `${top} rotateY(${Math.atan2(1, spine.slope)}rad)`,
      }}>
        <defs>
          <linearGradient id={id}>
            <stop stopColor="#f6fdff" stopOpacity=".75" />
            <stop offset=".07" stopColor="#dff0f8" stopOpacity=".2" />
            <stop offset=".7" stopColor="#8fa9b8" stopOpacity=".1" />
            <stop offset="1" stopColor="#030b14" stopOpacity=".5" />
          </linearGradient>
        </defs>
        {Array.from({ length: walls.length / 2 }, (_, i) => {
          const [from, to] = [walls[2 * i], walls[2 * i + 1]]
          const box = { x: 0, y: from, width: lean, height: to - from }
          return <g key={i}><rect {...box} fill="var(--tray-plastic)" /><rect {...box} fill={`url(#${id})`} stroke="#eafaff" strokeOpacity=".5" strokeWidth=".14" /></g>
        })}
      </svg>
      {slots.map(([from, to], i) => (
        <div key={i} className="jc-slot" style={{ left: mm(start), top: mm(from), width: mm(mouth), height: mm(to - from), transform: top }}>
          <i className="end" style={{ width: mm(deep) }} />
          {['near', 'far'].map((side) => (
            <i key={side} className={side} style={cheek}>
              {/* the pin stands on the wall nearer the middle */}
              {(side === 'far') === from < length / 2 && (
                <b style={{ left: mm(axisX - start), top: mm(axisDepth - spine.topMm), width: mm(1.3 * scale), height: mm(1.3 * scale) }} />
              )}
            </i>
          ))}
        </div>
      ))}
    </div>
  )
})

/** All slots along the spine in mm from its top end, in order. */
function spineSlots(length: number, trays: number) {
  return Array.from({ length: trays }, (_, i) => armTops(length, i)).flat()
    .map((top) => [top - ARM_PLAY_MM, top + ARM_MM + ARM_PLAY_MM])
    .sort((a, b) => a[0] - b[0])
}

/** Outline of the top of the spine, notched from its inner edge for every arm. */
export function slottedTop(profile: Profile, length: number, trays: number) {
  const { edgeMm, leftMm } = profile.spine
  const [right, inner] = [edgeMm - leftMm, reach(profile).left - .3 - leftMm]
  const points: Point[] = [[0, 0], [right, 0]]
  for (const [from, to] of spineSlots(length, trays)) points.push([right, from], [inner, from], [inner, to], [right, to])
  points.push([right, length], [0, length])
  return `polygon(${points.map((p) => p.map(mm).join(' ')).join(',')})`
}

// Quarter of the panel, in mm from the middle of the disc: the window that saves
// material and lets a finger reach the edge of the disc, and the ribs around it.
const WINDOW = 'M26 -43.3H52.5Q58.8 -43.3 58.8 -36.5V-30.5Q58.8 -29 57.8 -27.6L51.8 -17.5Q50.5 -15.3 48 -15.3H32Q30 -15.3 28.6 -17L20.6 -27Q19.7 -28.3 19.7 -30V-37Q19.7 -43.3 26 -43.3Z'
const QUARTERS = ['', 'scale(-1 1)', 'scale(1 -1)', 'scale(-1 -1)']
const polar = (deg: number, r: number) => `${(r * Math.cos(deg * Math.PI / 180)).toFixed(2)} ${(-r * Math.sin(deg * Math.PI / 180)).toFixed(2)}`
const rib = (from: number, to: number) => `M${polar(from, 61)}A61 61 0 0 0 ${polar(to, 61)}`
const RIBS = rib(0, 14) + rib(52, 69)

/** all in mm */
interface PanelSize {
  width: number
  height: number
  /** room beside the spine on one side, and before the end wall on the other */
  gap: number
  play: number
}

/** One skin of the panel, with real holes for windows. */
const Panel = memo(function Panel({ width, height, gap, play, back }: PanelSize & { back: boolean }) {
  const id = useId()
  const [x, y] = [width / 2, height / 2]
  const left = gap - x
  const right = x - play
  const outline = `M${left} ${-y}H${right}V${y}H${left}Z`
  const lip = 1.15
  return (
    <>
      {[false, true].map((raised) => (
        <svg key={String(raised)} className={raised ? 'jc-leaf-lip' : 'jc-leaf-web'} aria-hidden="true"
          viewBox={`${-x} ${-y} ${width} ${height}`}>
          <defs>
            {raised ? (
              <linearGradient id={id + 'lip'} x2=".7" y2="1">
                <stop stopColor="#fbffff" stopOpacity=".72" />
                <stop offset=".45" stopColor="#9db6c4" stopOpacity=".3" />
                <stop offset="1" stopColor="#e9f8ff" stopOpacity=".55" />
              </linearGradient>
            ) : (
              <>
                <linearGradient id={id + 'sheen'} x2="1" y2="1">
                  <stop stopColor="#f7fcff" stopOpacity=".1" />
                  <stop offset=".45" stopColor="#f7fcff" stopOpacity="0" />
                  <stop offset="1" stopColor="#0a1823" stopOpacity=".16" />
                </linearGradient>
                <mask id={id + 'cut'} maskUnits="userSpaceOnUse" x={-x} y={-y} width={width} height={height}>
                  <path d={outline} fill="#fff" />
                  {QUARTERS.map((t) => <path key={t} d={WINDOW} transform={t} />)}
                </mask>
              </>
            )}
          </defs>
          <g transform={back ? 'scale(-1 1)' : undefined}>
            {raised ? (
              <>
                <path fillRule="evenodd" fill={`url(#${id}lip)`} stroke="#0b1a28" strokeOpacity=".4" strokeWidth=".16"
                  d={outline + `M${left + lip} ${lip - y}H${right - lip}V${y - lip}H${left + lip}Z`} />
                {QUARTERS.map((t) => (
                  <g key={t} transform={t} fill="none">
                    <path d={RIBS} stroke="#07131f" strokeOpacity=".5" strokeWidth="1.15" />
                    <path d={RIBS} stroke="#f0fbff" strokeOpacity=".72" strokeWidth=".55" />
                  </g>
                ))}
              </>
            ) : (
              <>
                <g mask={`url(#${id}cut)`}>
                  <path d={outline} fill="var(--tray-plastic)" />
                  <path d={outline} fill={`url(#${id}sheen)`} />
                </g>
                {QUARTERS.map((t) => (
                  <g key={t} transform={t} fill="none" strokeLinejoin="round">
                    <path d={WINDOW} stroke="#06121d" strokeOpacity=".45" strokeWidth=".7" />
                    <path d={WINDOW} stroke="#f3fcff" strokeOpacity=".75" strokeWidth=".3" />
                  </g>
                ))}
              </>
            )}
          </g>
        </svg>
      ))}
    </>
  )
})

/**
 * A tray with a disc on each side, turned like a page: a flat panel with one
 * straight edge along the spine, held by nothing but an arm near either end.
 */
export function FlipTray({ index, profile, left, turned, angle, delay, front, back, ...size }: Omit<PanelSize, 'gap'> & {
  index: number
  profile: Profile
  /** mm from the edge of the case to the box the panel is drawn in */
  left: number
  turned: boolean
  /** how far a turned tray has swung */
  angle: number
  delay: number
  front: ReactNode
  back: ReactNode
}) {
  const { frontMm, pitchMm, trayMm } = profile
  const panel = { ...size, gap: panelStart(profile, index) - left }
  return (
    <motion.div
      className="jc-leaf"
      data-mesh="flipTray"
      data-flip-tray-index={index}
      style={{
        '--leaf-z': `calc(var(--D) / 2 - ${mm(frontMm + pitchMm * index + trayMm / 2)})`,
        '--leaf-d': mm(trayMm), '--leaf-gap': mm(panel.gap), '--leaf-play': mm(panel.play),
      } as CSSProperties}
      initial={false}
      animate={{ rotateY: turned ? angle : 0 }}
      transition={{ type: 'spring', stiffness: 112, damping: 21, delay }}
    >
      {armTops(panel.height, index).map((top) => <Arm key={top} profile={profile} tray={index} top={top} />)}
      <div className="jc-leaf-panel">
        {['top', 'bottom', 'spine', 'opening'].map((edge) => <i className={'jc-leaf-edge ' + edge} key={edge} aria-hidden="true" />)}
        <div className="jc-leaf-face front"><Panel {...panel} back={false} />{front}</div>
        <div className="jc-leaf-face back"><Panel {...panel} back />{back}</div>
      </div>
    </motion.div>
  )
}
