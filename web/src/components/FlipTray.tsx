import { motion } from 'motion/react'
import { memo, useId, type CSSProperties, type ReactNode } from 'react'
import type { trayProfile } from '../packaging/album'
import { SpineEnds, TraySpine } from './TraySpine'

const mm = (value: number) => `calc(var(--mm) * ${value})`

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
  /** where the sloping side meets the web and the lip, and the room before the end wall */
  web: number
  lip: number
  play: number
}

/** One skin of the panel, with real holes for windows. */
const Panel = memo(function Panel({ width, height, web, lip, play, back }: PanelSize & { back: boolean }) {
  const id = useId()
  const [x, y] = [width / 2, height / 2]
  const right = x - play
  const outline = (from: number) => `M${from - x} ${-y}H${right}V${y}H${from - x}Z`
  const wall = 1.15
  // in front the sloping side goes on up to the spine; at the back it ends in the lip
  const inner = lip - x + (back ? wall : 0)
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
                  <path d={outline(web)} fill="#fff" />
                  {QUARTERS.map((t) => <path key={t} d={WINDOW} transform={t} />)}
                </mask>
              </>
            )}
          </defs>
          <g transform={back ? 'scale(-1 1)' : undefined}>
            {raised ? (
              <>
                <path fillRule="evenodd" fill={`url(#${id}lip)`} stroke="#0b1a28" strokeOpacity=".4" strokeWidth=".16"
                  d={outline(lip) + `M${inner} ${wall - y}H${right - wall}V${y - wall}H${inner}Z`} />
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
                  <path d={outline(web)} fill="var(--tray-plastic)" />
                  <path d={outline(web)} fill={`url(#${id}sheen)`} />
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
 * A tray with a disc on each side, turned like a page. Its raised spine is part
 * of it: a sloping side joins the two, and both turn on the pins of the lid.
 */
export function FlipTray({ index, profile, left, solid, turned, angle, delay, front, back, ...size }: Omit<PanelSize, 'web' | 'lip'> & {
  index: number
  profile: ReturnType<typeof trayProfile>
  /** mm from the edge of the case to the box the panel is drawn in */
  left: number
  solid: boolean
  turned: boolean
  /** how far a turned tray has swung */
  angle: number
  delay: number
  front: ReactNode
  back: ReactNode
}) {
  const { frontMm, pitchMm, trayMm, pin } = profile
  const shape = profile.flips[index]
  const start = frontMm + pitchMm * index
  // where the sloping side passes a depth within the panel, 0 at its front and 1 at its back
  const side = (depth: number) => shape.edgeMm - left +
    (start + trayMm * depth - shape.topMm) * (shape.footMm - shape.edgeMm) / (shape.footDepthMm - shape.topMm)
  return (
    <motion.div
      className="jc-leaf"
      data-mesh="flipTray"
      data-flip-tray-index={index}
      style={{
        '--leaf-z': `calc(var(--D) / 2 - ${mm(start + trayMm / 2)})`,
        '--leaf-d': mm(trayMm), '--leaf-gap': mm(side(0)), '--leaf-slope': mm(side(1) - side(0)), '--leaf-play': mm(size.play),
      } as CSSProperties}
      initial={false}
      animate={{ rotateY: turned ? angle : 0 }}
      transition={{ type: 'spring', stiffness: 112, damping: 21, delay }}
    >
      <TraySpine shape={shape} solid={solid} />
      <div className="jc-leaf-panel">
        {['top', 'bottom', 'opening'].map((edge) => <i className={'jc-leaf-edge ' + edge} key={edge} aria-hidden="true" />)}
        <div className="jc-leaf-face front"><Panel {...size} web={side(.38)} lip={side(0)} back={false} />{front}</div>
        <div className="jc-leaf-face back"><Panel {...size} web={side(.62)} lip={side(1)} back />{back}</div>
      </div>
      <SpineEnds shape={shape} pin={pin.depthMm ? pin : undefined} />
    </motion.div>
  )
}
