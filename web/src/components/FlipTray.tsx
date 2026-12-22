import { motion } from 'motion/react'
import { memo, useId, type CSSProperties, type ReactNode } from 'react'

/** Knuckles that belong to the fixed spine, in mm along the hinge from the top: one at each end and one in the middle. */
const fixedKnuckles = (length: number) => [[3, 10], [length / 2 - 4.2, length / 2 + 4.2], [length - 10, length - 3]]
const PLAY_MM = .5
const SIDES = 6

const facets = Array.from({ length: SIDES }, (_, i) => ({
  '--turn': `${i / SIDES}turn`,
  // bright where the barrel faces the light at the upper left
  '--lit': (.5 + .5 * Math.cos(((i / SIDES) + .08) * 2 * Math.PI)).toFixed(2),
} as CSSProperties))

/** The stretches between the fixed knuckles are shared out among the trays. */
function trayKnuckles(length: number, tray: number, trays: number) {
  const fixed = fixedKnuckles(length)
  return fixed.slice(1).map(([end], i) => {
    const start = fixed[i][1]
    const share = (end - start) / trays
    return [start + share * tray + PLAY_MM / 2, start + share * (tray + 1) - PLAY_MM / 2]
  })
}

const percent = (part: number, whole: number) => (part / whole * 100).toFixed(3) + '%'

const stretches = (parts: number[][], length: number) => 'linear-gradient(transparent 0,' + parts.map(([from, to]) => {
  const [a, b] = [percent(from, length), percent(to, length)]
  return `transparent ${a},var(--knuckle) ${a} ${b},transparent ${b}`
}).join(',') + ')'

/** Each facet runs the whole length of the hinge, painted only where this part has a knuckle. */
function Barrel({ parts, length, className }: { parts: number[][]; length: number; className: string }) {
  return (
    <i className={'jc-barrel ' + className} data-mesh="flipHinge" style={{ '--knuckles': stretches(parts, length) } as CSSProperties} aria-hidden="true">
      {facets.map((style, i) => <i key={i} style={style} />)}
    </i>
  )
}

/** The half of the hinge moulded onto the raised spine. It never moves. */
export const FixedKnuckles = memo(function FixedKnuckles({ length }: { length: number }) {
  const parts = fixedKnuckles(length)
  return (
    <>
      <Barrel className="fixed" parts={parts} length={length} />
      <i className="jc-barrel-web" style={{ '--knuckles': stretches(parts, length) } as CSSProperties} aria-hidden="true" />
    </>
  )
})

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
  /** room for the hinge on one side, and before the end wall on the other */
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
 * A tray with a disc on each side, turned like a page. It swings on knuckles
 * along the inner edge of the fixed spine and comes to lie on top of it. The
 * hinge wall is what joins the panel to the shared axis: trays further back
 * have a taller one, so the axis stays put however many there are.
 */
export function FlipTray({ index, count, turned, angle, depth, axis, thickness, delay, front, back, ...size }: PanelSize & {
  index: number
  count: number
  turned: boolean
  /** how far a turned tray has swung */
  angle: number
  /** mm from the middle of the case: the middle of the panel, and the axis */
  depth: number
  axis: number
  thickness: number
  delay: number
  front: ReactNode
  back: ReactNode
}) {
  const { height, gap, play } = size
  const parts = trayKnuckles(height, index, count)
  const wall = axis - depth + thickness / 2
  const top = percent(thickness, wall)
  return (
    <motion.div
      className="jc-leaf"
      data-mesh="flipTray"
      data-flip-tray-index={index}
      style={{ '--leaf-z': `calc(var(--mm) * ${depth})`, '--leaf-d': `calc(var(--mm) * ${thickness})`, '--leaf-gap': `calc(var(--mm) * ${gap})`, '--leaf-play': `calc(var(--mm) * ${play})` } as CSSProperties}
      initial={false}
      animate={{ rotateY: turned ? angle : 0 }}
      transition={{ type: 'spring', stiffness: 112, damping: 21, delay }}
    >
      <Barrel className="moving" parts={parts} length={height} />
      <i className="jc-leaf-wall" aria-hidden="true" style={{
        width: `calc(var(--mm) * ${wall})`,
        clipPath: `polygon(0 0,${top} 0,${parts.map(([from, to]) => {
          const [a, b] = [percent(from, height), percent(to, height)]
          return `${top} ${a},100% ${a},100% ${b},${top} ${b}`
        }).join(',')},${top} 100%,0 100%)`,
      }} />
      <div className="jc-leaf-panel">
        {['top', 'bottom', 'opening'].map((edge) => <i className={'jc-leaf-edge ' + edge} key={edge} aria-hidden="true" />)}
        <div className="jc-leaf-face front"><Panel {...size} back={false} />{front}</div>
        <div className="jc-leaf-face back"><Panel {...size} back />{back}</div>
      </div>
    </motion.div>
  )
}
