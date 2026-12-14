import { memo, useRef } from 'react'
import { useFrame } from '../core/hooks'
import { engine } from '../core/engine'

// Each cutout is drawn tip-up, with the stem at the origin. Two different
// faces meet at the midrib so that the leaf reads as folded paper.
const greens = [
  ['#15433c', '#226153'],
  ['#337961', '#54997a'],
  ['#819953', '#a8bd78'],
  ['#438885', '#76b6ab'],
  ['#99b198', '#c3cfab'],
]
const petals = [
  ['#ffb275', '#f36d51', '#981e35'],
  ['#fff3a9', '#ffbf33', '#d36118'],
  ['#fffbeb', '#ffedcc', '#e1ab72'],
  ['#f7afab', '#e5657c', '#a12655'],
]
const shades = ['coral', 'saffron', 'cream', 'rose']

function Leaf({
  x,
  y,
  angle,
  length,
  tone,
  broad = 1,
}: {
  x: number
  y: number
  angle: number
  length: number
  tone: number
  broad?: number
}) {
  const [shade, light] = greens[tone]
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${(length * broad) / 100} ${length / 100})`}>
      <path fill={light} d="M0 0C-36 -28 -20 -72 4 -100Q1 -57 0 0" />
      <path fill={shade} d="M0 0Q1 -57 4 -100C7 -71 45 -33 0 0" />
      <g stroke="#fff3bd" fill="none" strokeWidth=".75" opacity=".46">
        <path d="M0 6Q1 -57 4 -98M0 -16Q-9 -24 -14 -39M1 -37Q-7 -42 -10 -59M2 -56L-6 -72M0 -22Q11 -34 14 -46M1 -41Q9 -47 12 -60M2 -63L8 -74" />
      </g>
    </g>
  )
}

/** Pin the leaves to a quadratic stem and rotate them along its tangent. */
function Sprig({
  x,
  y,
  angle,
  length,
  tone,
  curve = 48,
}: {
  x: number
  y: number
  angle: number
  length: number
  tone: number
  curve?: number
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${length / 260})`}>
      <path d={`M0 0 Q${curve} -130 0 -260`} fill="none" stroke={greens[tone][0]} strokeWidth="2.3" />
      {Array.from({ length: 11 }, (_, i) => {
        const t = 0.15 + i * 0.078
        const tangent = (Math.atan2(2 * curve * (1 - 2 * t), 260) * 180) / Math.PI
        return (
          <Leaf
            key={i}
            x={2 * curve * t * (1 - t)}
            y={-260 * t}
            angle={tangent + (i % 2 ? 1 : -1) * (68 - 30 * t)}
            length={88 - 41 * t}
            tone={tone}
            broad={1.14}
          />
        )
      })}
      <Leaf x={0} y={-260} angle={-curve / 3} length={51} tone={tone} />
    </g>
  )
}

const petalShapes = [
  'M0 5 C-19 -18 -57 -79 -34 -93 Q-24 -105 -3 -96 C20 -106 47 -85 39 -61 Q32 -23 0 5',
  'M0 4 C-16 -36 -21 -86 -6 -99 Q0 -104 9 -98 C26 -79 12 -29 0 4',
  'M0 0 C-45 -52 -59 -88 -25 -99 Q-8 -103 0 -91 Q23 -113 36 -86 Q54 -58 0 0',
]

function Flower({
  x,
  y,
  r,
  color,
  kind = 0,
  angle = 0,
}: {
  x: number
  y: number
  r: number
  color: number
  kind?: number
  angle?: number
}) {
  const count = [7, 17, 5][kind]
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 100}) rotate(${angle})`}>
      {[1, 0.74].map((s) => (
        <g key={s} transform={`rotate(${s === 1 ? 0 : 180 / count}) scale(${s})`} fill={`url(#petal-${shades[color]})`}>
          {Array.from({ length: count }, (_, i) => (
            <g key={i} transform={`rotate(${(i * 360) / count}) scale(1 ${1 - 0.067 * Math.sin(i * 46)})`}>
              <path d={petalShapes[kind]} fill="#4d151a" opacity=".18" transform="translate(2 4)" />
              <path d={petalShapes[kind]} />
              <path d="M0 -14Q-9 -45 -6 -74M0 -14Q0 -57 3 -89M1 -12L8 -60" stroke="#fff4d6" opacity=".34" fill="none" />
            </g>
          ))}
        </g>
      ))}
      <circle cy="3" r="26" fill="#621e16" opacity=".42" />
      <circle r="24" fill={color === 2 ? '#ec981b' : '#652a20'} />
      {Array.from({ length: 34 }, (_, i) => {
        const a = i * 2.4
        const radius = Math.sqrt(i) * 4.45
        return (
          <circle
            key={i}
            cx={Math.cos(a) * radius}
            cy={Math.sin(a) * radius}
            r={i % 2 ? 2.2 : 3.3}
            fill={i < 12 ? '#4e291c' : i % 2 ? '#ffda6e' : '#ec9625'}
          />
        )
      })}
    </g>
  )
}

function Foliage({ warm }: { warm: boolean }) {
  return (
    <>
      <Sprig x={-5} y={410} angle={23} length={293} tone={4} curve={-55} />
      <Sprig x={68} y={537} angle={68} length={347} tone={4} />
      <Leaf x={-22} y={434} angle={6} length={342} tone={0} broad={1.38} />
      <Leaf x={30} y={482} angle={70} length={331} tone={1} broad={1.3} />
      <Leaf x={-10} y={405} angle={40} length={285} tone={2} />
      <Sprig x={122} y={495} angle={30} length={230} tone={warm ? 1 : 3} />
      <Leaf x={95} y={545} angle={7} length={301} tone={3} broad={1.6} />
      <Sprig x={32} y={382} angle={7} length={283} tone={1} curve={-60} />
      <Sprig x={71} y={457} angle={94} length={362} tone={2} curve={-20} />
      <Leaf x={32} y={515} angle={41} length={281} tone={0} broad={1.45} />
      <Leaf x={171} y={525} angle={56} length={305} tone={0} />
      <Leaf x={270} y={551} angle={93} length={210} tone={3} />
      <Leaf x={-10} y={565} angle={-3} length={231} tone={1} />
      <Leaf x={4} y={569} angle={66} length={265} tone={2} />
    </>
  )
}

function Flowers({ warm }: { warm: boolean }) {
  return warm ? (
    <>
      <Flower x={61} y={187} r={48} color={2} kind={1} />
      <Flower x={254} y={391} r={84} color={1} kind={1} />
      <Flower x={112} y={358} r={116} color={0} angle={-12} />
      <Flower x={50} y={482} r={59} color={2} kind={2} />
      <Flower x={330} y={474} r={44} color={3} kind={2} />
      <Flower x={202} y={267} r={27} color={1} kind={2} />
    </>
  ) : (
    <>
      <Flower x={24} y={288} r={95} color={1} kind={1} />
      <Flower x={125} y={217} r={45} color={0} kind={2} />
      <Flower x={288} y={468} r={106} color={3} />
      <Flower x={154} y={368} r={95} color={2} kind={2} angle={25} />
      <Flower x={239} y={303} r={35} color={0} kind={2} />
      <Flower x={411} y={474} r={38} color={1} kind={1} />
    </>
  )
}

export const Botanicals = memo(function Botanicals({ intensity }: { intensity: number }) {
  const garden = useRef<HTMLDivElement>(null)
  const lastBeat = useRef(engine.beatCount)
  useFrame(() => {
    if (engine.beatCount === lastBeat.current) return
    lastBeat.current = engine.beatCount
    garden.current?.querySelectorAll('.bl-flowers').forEach((layer, i) => {
      layer.animate([{ scale: 1 }, { scale: 1 + 0.023 * intensity, offset: 0.24 }, { scale: 1 }], {
        duration: 440,
        delay: i * 24,
        easing: 'ease-out',
      })
    })
  }, intensity > 0)
  return (
    <div className="bl-garden" ref={garden} aria-hidden>
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <defs>
          {petals.map(([rim, mid, base], i) => (
            <linearGradient key={i} id={`petal-${shades[i]}`} x1="0" y1="0" x2="0.4" y2="1">
              <stop stopColor={rim} />
              <stop offset=".48" stopColor={mid} />
              <stop offset="1" stopColor={base} />
            </linearGradient>
          ))}
        </defs>
      </svg>
      {['sw', 'ne', 'nw', 'se'].map((corner, i) => (
        <div key={corner} className={'bl-corner ' + corner}>
          <svg viewBox="0 0 530 530">
            {i < 2 ? (
              <Foliage warm={!i} />
            ) : (
              <>
                <Sprig x={-10} y={510} angle={71} length={400} tone={4} curve={20} />
                <Sprig x={10} y={522} angle={24} length={341} tone={3} curve={-62} />
                <Leaf x={-8} y={522} angle={39} length={251} tone={1} broad={1.4} />
                <Leaf x={9} y={547} angle={78} length={320} tone={0} />
                <Leaf x={-26} y={509} angle={7} length={235} tone={2} />
              </>
            )}
          </svg>
          <svg viewBox="0 0 530 530" className="bl-flowers">
            {i < 2 ? (
              <Flowers warm={!i} />
            ) : (
              <>
                <Flower x={109} y={416} r={92} color={i === 2 ? 3 : 1} kind={i === 2 ? 2 : 1} />
                <Flower x={218} y={486} r={48} color={i === 2 ? 1 : 0} kind={2} />
              </>
            )}
          </svg>
        </div>
      ))}
      {Array.from({ length: 16 }, (_, i) => (
        <i
          key={i}
          style={{ left: `${(i * 43) % 98}%`, animationDelay: `${-1.8 * i}s`, animationDuration: `${12 + (i % 6)}s` }}
        />
      ))}
    </div>
  )
})
