import { useLayoutEffect, useRef } from 'react'
import { engine } from '../core/engine'
import { useFrame } from '../core/hooks'
import { HUB, REEL, SHELL, reels, tapePath, tapePosition, type Tape } from './tapeGeometry'

// The scene is mounted anew for every song. Remembering where the tape stood
// lets the reels run on to the next song instead of starting there.
const last = { id: '', position: 0 }

const mirror = SHELL.width - REEL.x

function Hub() {
  return (
    <>
      <circle r={HUB} fill="#f4f1e8" stroke="#8d8a82" strokeWidth=".3" />
      <circle r="9.7" fill="none" stroke="#cfcabd" strokeWidth=".5" />
      <path d="M-1.6 -10.9h3.2l-.6 2.4h-2Z" fill="#b9b4a7" />
      <circle r="6.4" fill="#15171a" stroke="#a9a599" strokeWidth=".4" />
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} x="-.75" y="-6.5" width="1.5" height="2.5" rx=".3" fill="#f4f1e8" transform={`rotate(${i * 60})`} />
      ))}
      <g className="tp-spindle">
        <circle r="3" fill="#8d9296" stroke="#2c3033" strokeWidth=".3" />
        {[0, 120, 240].map((a) => (
          <rect key={a} x="-.6" y="-4.3" width="1.2" height="3" rx=".4" fill="#c5cacd" transform={`rotate(${a + 30})`} />
        ))}
        <circle r="1.4" fill="#e4e7e8" />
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
        <defs>
          <linearGradient id="tp-shell" x2=".7" y2="1">
            <stop stopColor="#e9f3f4" stopOpacity=".5" />
            <stop offset=".45" stopColor="#a9bec2" stopOpacity=".28" />
            <stop offset="1" stopColor="#6d8388" stopOpacity=".42" />
          </linearGradient>
          <radialGradient id="tp-tape">
            <stop offset=".4" stopColor="#241711" />
            <stop offset=".8" stopColor="#3b271d" />
            <stop offset="1" stopColor="#55392a" />
          </radialGradient>
          <g id="tp-screw">
            <circle r="1.9" fill="#b9bfc0" stroke="#4c5557" strokeWidth=".35" />
            <path d="M-1.1 0h2.2M0 -1.1v2.2" stroke="#3a4143" strokeWidth=".5" />
          </g>
        </defs>
        <rect x=".3" y=".3" width="99.8" height="63.2" rx="3.4" fill="#c8d8d9" fillOpacity=".34" />
        <path className="tp-run" fill="none" stroke="#4a3124" strokeWidth=".55" />
        {[REEL.x, mirror].map((x) => (
          <g key={x} transform={`translate(${x} ${REEL.y})`}>
            <circle className="tp-pack" fill="url(#tp-tape)" stroke="#6b4a37" strokeWidth=".25" />
            {/* light on the edges of the windings stays still as the pack turns */}
            <path className="tp-sheen" d="M0 0L-15.5 -19.5A25 25 0 0 1 -8 -23.7ZM0 0L15.5 19.5A25 25 0 0 1 8 23.7Z" fill="#fff" fillOpacity=".09" />
            <g className="tp-hub"><Hub /></g>
          </g>
        ))}
        {[6.4, 94].map((x) => (
          <g key={x} transform={`translate(${x} 57)`}>
            <circle r="2.7" fill="#eceae2" stroke="#8d8a82" strokeWidth=".3" />
            <circle r=".9" fill="#7e8486" />
          </g>
        ))}
        {/* the front half of the shell, over everything inside */}
        <rect x=".3" y=".3" width="99.8" height="63.2" rx="3.4" fill="url(#tp-shell)" stroke="#e8f1f1" strokeOpacity=".75" strokeWidth=".5" />
        <rect x="1.7" y="1.7" width="97" height="60.4" rx="2.4" fill="none" stroke="#33464a" strokeOpacity=".35" strokeWidth=".3" />
        <path d="M20.5 63.4L23.3 48.6H77.1L79.9 63.4Z" fill="#b9cbcd" fillOpacity=".62" stroke="#f3f9f9" strokeOpacity=".8" strokeWidth=".4" />
        <g fill="#1b2224" stroke="#71868a" strokeWidth=".3">
          <circle cx="33" cy="57.6" r="2.1" />
          <circle cx="67.4" cy="57.6" r="2.1" />
          <rect x="40.2" y="55.8" width="3.4" height="3.6" rx=".4" />
          <rect x="56.8" y="55.8" width="3.4" height="3.6" rx=".4" />
        </g>
        {[[4.2, 4.2], [96.2, 4.2], [4.2, 50], [96.2, 50], [50.2, 53]].map(([x, y]) => <use key={`${x}/${y}`} href="#tp-screw" x={x} y={y} />)}
        <g stroke="#eef7f7" strokeOpacity=".7" strokeWidth=".3" fill="#eef7f7" fontSize="2.3" textAnchor="middle">
          {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${43.2 + i * 3.5} 34v2.4`} />)}
        </g>
      </svg>
      <div className="tp-label">
        <b>A</b>
        <div>
          <span>{title}</span>
          <small>{artist}</small>
        </div>
        <em>C-{tape.minutes}</em>
      </div>
      <div className="tp-gloss" />
    </div>
  )
}
