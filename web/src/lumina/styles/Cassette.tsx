import { useLayoutEffect, useRef } from 'react'
import { engine } from '../core/engine'
import { useFrame } from '../core/hooks'
import { HUB, REEL, ROLLER, SHELL, reels, tapePath, tapePosition, type Tape } from './tapeGeometry'

// The scene is mounted anew for every song. Remembering where the tape stood
// lets the reels run on to the next song instead of starting there.
const last = { id: '', position: 0 }

/** The light stays fixed to the deck. Only the clamp, teeth and drive dog turn. */
function Reel({ x }: { x: number }) {
  const pack = x === REEL.x ? 'tp-left' : 'tp-right'
  return (
    <g transform={`translate(${x} ${REEL.y})`}>
      <defs><circle id={pack} className="tp-pack" /></defs>
      <use href={`#${pack}`} fill="url(#tp-windings)" stroke="#1d110b" strokeWidth=".4" />
      <use href={`#${pack}`} fill="url(#tp-sheen)" />
      <circle r={HUB} fill="url(#tp-ivory)" stroke="#201a13" strokeWidth=".45" />
      <circle r="9.5" fill="none" stroke="#776953" strokeWidth=".35" />
      <circle r="9.1" fill="none" stroke="#fffef4" strokeWidth=".4" />
      <circle r="6.6" fill="#100f0d" stroke="url(#tp-steel)" strokeWidth=".7" />
      <g className="tp-hub">
        <path d="M-1.9 -10.8h3.8l-.6 3h-2.6Z" fill="#c15222" stroke="#6e391d" strokeWidth=".3" />
        {Array.from({ length: 6 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 60})`}>
            <path d="M-1.2 -6.8H1.2L.85 -4.4H-.85Z" fill="#f8f3df" stroke="#bfb6a0" strokeWidth=".25" />
            <path d="M2.6 -7.4L5 -6" stroke="#9b907d" strokeWidth=".85" strokeLinecap="round" />
          </g>
        ))}
        <g className="tp-spindle">
          {[30, 150, 270].map((a) => (
            <rect key={a} x="-.9" y="-5.4" width="1.8" height="4" rx=".4" fill="#a6a59e" transform={`rotate(${a})`} />
          ))}
        </g>
      </g>
      <g className="tp-spindle">
        <circle r="3.3" fill="url(#tp-steel)" stroke="#212323" strokeWidth=".4" />
        <circle r="1.8" fill="url(#tp-steel)" stroke="#353435" strokeWidth=".45" />
      </g>
    </g>
  )
}

function Materials() {
  return (
    <defs>
      <linearGradient id="tp-steel" x2=".55" y2="1">
        <stop stopColor="#474a47" />
        <stop offset=".32" stopColor="#fffef1" />
        <stop offset=".68" stopColor="#797c78" />
        <stop offset="1" stopColor="#d2ccba" />
      </linearGradient>
      <linearGradient id="tp-ivory" x2=".35" y2="1">
        <stop stopColor="#a29985" />
        <stop offset=".23" stopColor="#fffcef" />
        <stop offset=".85" stopColor="#e3dece" />
        <stop offset="1" stopColor="#8b8373" />
      </linearGradient>
      {/* Fixed pitch, even when the pack shrinks to the size of its hub. */}
      <radialGradient id="tp-windings" gradientUnits="userSpaceOnUse" cx="0" cy="0" r=".93" spreadMethod="repeat">
        <stop stopColor="#201510" />
        <stop offset=".32" stopColor="#42281b" />
        <stop offset="1" stopColor="#201510" />
      </radialGradient>
      <linearGradient id="tp-sheen" x1="0" y1=".8" x2="1" y2=".2">
        <stop stopColor="#0d0806" stopOpacity=".4" />
        <stop offset=".38" stopColor="#140d0b" stopOpacity=".2" />
        <stop offset=".5" stopColor="#ffbf81" stopOpacity=".28" />
        <stop offset=".58" stopColor="#be9b80" stopOpacity=".1" />
        <stop offset=".73" stopColor="#1a0d08" stopOpacity=".5" />
        <stop offset="1" stopColor="#ffdeb9" stopOpacity=".14" />
      </linearGradient>
      <linearGradient id="tp-shell" x2=".2" y2="1">
        <stop stopColor="#bbc4bf" stopOpacity=".24" />
        <stop offset=".5" stopColor="#7b8172" stopOpacity=".03" />
        <stop offset="1" stopColor="#271e19" stopOpacity=".4" />
      </linearGradient>
      <pattern id="tp-ribs" width="2" height="1.1" patternUnits="userSpaceOnUse">
        <path d="M0 .15H2" stroke="#e3ebdf" strokeOpacity=".34" strokeWidth=".25" />
        <path d="M0 .6H2" stroke="#000" strokeOpacity=".6" strokeWidth=".4" />
      </pattern>
      <g id="tp-screw">
        <circle r="2.65" fill="#171810" stroke="#e4e7d7" strokeOpacity=".46" strokeWidth=".35" />
        <circle r="1.93" fill="url(#tp-steel)" />
        <path d="M-1.22 0h2.44M0 -1.22v2.44" stroke="#221f1d" strokeWidth=".58" />
      </g>
    </defs>
  )
}

/** Moulded edges, guide rollers and the raised bridge over the pressure pad. */
function Shell() {
  return (
    <>
      <rect x=".5" y=".5" width="99.4" height="62.8" rx="3.6" fill="url(#tp-shell)" stroke="url(#tp-steel)" strokeWidth=".55" />
      <rect x="1.5" y="1.5" width="97.4" height="60.8" rx="2.7" fill="none" stroke="#0f1412" strokeWidth=".65" />
      <rect x="6.4" y="2.5" width="87.6" height="43.8" rx="3.4" fill="none" stroke="#eee9db" strokeOpacity=".35" strokeWidth=".32" />
      {['', `translate(${SHELL.width} 0) scale(-1 1)`].map((transform) => (
        <g key={transform} transform={transform}>
          <rect x="1.9" y="8" width="3.6" height="37.4" rx="1" fill="url(#tp-ribs)" />
          <path d="M7 47.8H19L16.5 61H11V53Z" fill="url(#tp-ribs)" stroke="#d4d6ca" strokeOpacity=".4" strokeWidth=".35" />
          <g transform={`translate(${ROLLER.x} ${ROLLER.y})`}>
            <circle r={ROLLER.radius} fill="url(#tp-ivory)" stroke="#26241f" strokeWidth=".35" />
            <circle r="1.32" fill="url(#tp-steel)" stroke="#635b4b" strokeWidth=".5" />
          </g>
          <use href="#tp-screw" transform="translate(4.6 4.6) rotate(30)" />
          <use href="#tp-screw" transform="translate(4.6 49.5) rotate(76)" />
        </g>
      ))}
      <path d="M20.5 63.4L23.3 48.6H77.1L79.9 63.4Z" fill="#1b2120" fillOpacity=".77" stroke="url(#tp-steel)" strokeWidth=".55" />
      <path d="M22 62L24.4 50H76L78.4 62Z" fill="url(#tp-ribs)" stroke="#0d100f" strokeWidth=".6" />
      <g fill="#0c0e0d" stroke="url(#tp-steel)" strokeWidth=".45">
        <circle cx="33" cy="57.6" r="2.4" />
        <circle cx="67.4" cy="57.6" r="2.4" />
        <rect x="40.2" y="55.8" width="3.4" height="3.6" rx=".4" />
        <rect x="56.8" y="55.8" width="3.4" height="3.6" rx=".4" />
      </g>
      <use href="#tp-screw" x="50.2" y="53" />
      <path d="M46 60h8" stroke="#b98646" strokeWidth="1" />
      <path d="M47.5 60h5.4" stroke="#ded0b3" strokeWidth="2" />
      <rect x="40.2" y="32.7" width="20" height="5.8" rx=".9" fill="#191511" fillOpacity=".36" stroke="#fff8dc" strokeOpacity=".3" strokeWidth=".25" />
      <g stroke="#fff7e6" strokeWidth=".42">
        {Array.from({ length: 11 }, (_, i) => <path key={i} d={`M${41.2 + i * 1.8} 34v${i % 5 ? 1.6 : 3.3}`} />)}
      </g>
    </>
  )
}

/** A clear cassette. Its reels hold the tape as the album has been wound so far. */
export function Cassette({ id, tape, song, title, artist, still }: { id: string; tape: Tape; song: number; title: string; artist: string; still: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const position = useRef<number | null>(null)
  const target = useRef(0)
  const winding = useRef(false)

  const paint = (at: number) => {
    const el = svg.current
    if (!el) return
    const r = reels(tape.capacity, at)
    const [left, right] = el.querySelectorAll<SVGCircleElement>('.tp-pack')
    const [leftHub, rightHub] = el.querySelectorAll<SVGGElement>('.tp-hub')
    const size = r.left.toFixed(2)
    // the packs grow slowly: leave the outline alone until it moves
    if (left.getAttribute('r') !== size) {
      left.setAttribute('r', size)
      right.setAttribute('r', r.right.toFixed(2))
      el.querySelector('.tp-run')!.setAttribute('d', tapePath(r.left, r.right))
    }
    if (still) return
    leftHub.style.transform = `rotate(${(r.leftAngle % 360).toFixed(2)}deg)`
    rightHub.style.transform = `rotate(${(r.rightAngle % 360).toFixed(2)}deg)`
  }

  useLayoutEffect(() => {
    target.current = tapePosition(tape, song, engine.mediaTime)
    position.current = last.id === id && !still ? last.position : target.current
    winding.current = position.current !== target.current
    paint(position.current)
  }, [id, tape, song, still])

  useFrame(({ dt }) => {
    const next = tapePosition(tape, song, engine.mediaTime)
    const now = position.current ?? next
    if (Math.abs(next - target.current) > 0.5) winding.current = true
    target.current = next
    // After a seek the tape is wound there, then follows the song exactly.
    if (still || Math.abs(next - now) < 0.4) winding.current = false
    const at = winding.current ? now + (next - now) * (1 - Math.exp(-dt * 4.5)) : next
    last.id = id
    last.position = at
    if (at === position.current) return
    position.current = at
    paint(at)
  })

  return (
    <div className="tp-cassette" aria-hidden="true">
      <svg ref={svg} viewBox={`0 0 ${SHELL.width} ${SHELL.height}`}>
        <Materials />
        <rect x=".4" y=".4" width="99.6" height="63" rx="3.5" fill="#292d28" fillOpacity=".35" />
        <path className="tp-run" fill="none" stroke="#321d11" strokeWidth=".85" />
        <Reel x={REEL.x} />
        <Reel x={SHELL.width - REEL.x} />
        <Shell />
      </svg>
      <div className="tp-label">
        <b>A</b>
        <div>
          <span>{title}</span>
          <small>{artist}</small>
        </div>
        <em>C-{tape.minutes}</em>
      </div>
    </div>
  )
}
