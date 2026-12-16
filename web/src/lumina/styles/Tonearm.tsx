import { useRef, type PointerEvent } from 'react'
import { useT } from '../../i18n'
import { engine } from '../core/engine'
import { clamp01, useFrame } from '../core/hooks'
import { armAngle, grooveFraction, pivot } from './grooveGeometry'

function pointerAngle(e: PointerEvent<SVGGElement>) {
  const svg = e.currentTarget.ownerSVGElement!
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  return Math.atan2(pivot.x - p.x, p.y - pivot.y) * 180 / Math.PI
}

export function Tonearm({ still }: { still: boolean }) {
  const t = useT()
  const arm = useRef<SVGGElement>(null)
  const angle = useRef(0)
  const grip = useRef<number | null>(null)
  const previous = useRef(0)
  useFrame(({ now }) => {
    // Use elapsed time even when the engine caps its physics step on a slow frame.
    const dt = previous.current ? (now - previous.current) / 1000 : 0
    previous.current = now
    const el = arm.current
    if (!el) return
    const { audio, mediaTime } = engine
    const parked = audio.ended || (audio.paused && mediaTime === 0 && grip.current === null)
    const target = parked ? 0 : armAngle(clamp01(mediaTime / (audio.duration || Infinity)))
    const diff = target - angle.current
    const lifted = audio.paused || grip.current !== null || Math.abs(diff) > 0.7
    el.classList.toggle('lifted', lifted)
    if (!diff && el.style.transform) return
    angle.current += still || grip.current !== null || Math.abs(diff) < 0.01 ? diff : diff * (1 - Math.exp(-dt * 6))
    el.style.transform = `rotate(${angle.current.toFixed(3)}deg)`
  })

  return (
    <svg className="vn-mechanism" viewBox="0 0 1000 740" aria-hidden="true">
      <defs>
        <linearGradient id="vn-chrome">
          <stop stopColor="#292826" />
          <stop offset=".12" stopColor="#999894" />
          <stop offset=".22" stopColor="#e8e5df" />
          <stop offset=".32" stopColor="#fffdf2" />
          <stop offset=".5" stopColor="#bcbab6" />
          <stop offset=".72" stopColor="#61605d" />
          <stop offset=".82" stopColor="#343330" />
          <stop offset="1" stopColor="#a8a49d" />
        </linearGradient>
        <linearGradient id="vn-gunmetal">
          <stop stopColor="#0e0e0f" />
          <stop offset=".22" stopColor="#494848" />
          <stop offset=".4" stopColor="#2f2e2c" />
          <stop offset=".82" stopColor="#0e0d0c" />
          <stop offset="1" stopColor="#353436" />
        </linearGradient>
        <linearGradient id="vn-bevel" x2=".65" y2="1">
          <stop stopColor="#faf4e9" />
          <stop offset=".24" stopColor="#bdb8ae" />
          <stop offset=".6" stopColor="#635f5a" />
          <stop offset="1" stopColor="#292724" />
        </linearGradient>
        <pattern id="vn-knurls" width="5" height="6" patternUnits="userSpaceOnUse">
          <path d="M1 0v6" stroke="#000" strokeOpacity=".75" strokeWidth="2" />
          <path d="M3 0v6" stroke="#fff" strokeOpacity=".32" />
        </pattern>
        <g id="vn-screw">
          <circle r="7" fill="url(#vn-bevel)" stroke="#090909" strokeWidth="2" />
          <path d="M-4 -1L4 1" stroke="#151411" strokeWidth="2" />
        </g>
      </defs>
      <g transform={`translate(${pivot.x} ${pivot.y})`}>
        {/* Bearing well and the fixed clip on the arm rest. */}
        <g className="vn-fixed">
          <circle r="105" fill="#11100f" stroke="#251c16" strokeWidth="5" />
          <circle r="100" fill="url(#vn-gunmetal)" stroke="url(#vn-bevel)" strokeWidth="4" />
          <circle r="85" fill="#1f1e1d" stroke="#98948b" />
          <circle r="73" fill="#101010" stroke="#090909" strokeWidth="8" />
          <circle r="61" stroke="url(#vn-bevel)" strokeWidth="8" />
          {[-65, 55, 175].map(a => <use key={a} href="#vn-screw" transform={`rotate(${a}) translate(0 92)`} />)}
          {Array.from({ length: 31 }, (_, i) => (
            <path key={i} d={i % 5 ? 'M0 80v-4' : 'M0 80v-9'} stroke="#fff6d9" strokeWidth="1.5" transform={`rotate(${i * 4 - 68})`} />
          ))}
          <g transform="translate(35 286)">
            <circle r="37" fill="#1a1918" stroke="url(#vn-bevel)" strokeWidth="4" />
            <circle r="26" fill="url(#vn-chrome)" stroke="#080807" strokeWidth="5" />
            <rect x="-34" y="-12" width="68" height="24" rx="6" fill="#161615" stroke="#504e4a" strokeWidth="2" />
            <rect x="-12" y="-11" width="24" height="22" fill="#050505" />
            <use href="#vn-screw" x="23" />
          </g>
        </g>
        <g className="vn-arm" ref={arm}>
          {/* A polished J tube, including the reflected strip of window light. */}
          <g fill="none" strokeLinecap="round">
            <path d="M0 0L41 338Q45 370 34 405L21 445" stroke="#161514" strokeWidth="23" />
            <path d="M0 0L41 338Q45 370 34 405L21 445" stroke="#787671" strokeWidth="20" />
            <path d="M-2 0L39 338Q43 370 32 405L19 445" stroke="#d6d6d2" strokeWidth="13" />
            <path d="M-4 0L37 338Q41 370 30 405L17 445" stroke="#fffefa" strokeWidth="5" />
            <path d="M6 0L47 338Q51 370 40 405L27 445" stroke="#383634" strokeWidth="4" />
          </g>
          <g transform="rotate(-6.9)">
            <rect x="-16" y="-159" width="32" height="244" rx="4" fill="url(#vn-chrome)" stroke="#181715" strokeWidth="2" />
            <rect x="-44" y="-145" width="88" height="80" rx="8" fill="url(#vn-chrome)" stroke="#121111" strokeWidth="3" />
            <rect x="-44" y="-140" width="88" height="25" fill="url(#vn-knurls)" />
            <rect x="-43" y="-90" width="86" height="27" rx="3" fill="url(#vn-gunmetal)" stroke="#131211" strokeWidth="3" />
            {Array.from({ length: 17 }, (_, i) => (
              <path key={i} d={i % 4 ? 'M0 -67v-8' : 'M0 -67v-16'} transform={`translate(${(i - 8) * 5})`} stroke="#ece8e1" strokeWidth="1.6" />
            ))}
            <rect x="-17" y="70" width="34" height="9" fill="url(#vn-gunmetal)" />
            <rect x="-61" y="-18" width="122" height="36" rx="6" fill="url(#vn-chrome)" stroke="#000" strokeWidth="3" />
            <circle r="48" fill="url(#vn-gunmetal)" stroke="#141413" strokeWidth="3" />
            <circle r="40" fill="#222221" stroke="url(#vn-bevel)" strokeWidth="4" />
            <circle r="26" fill="url(#vn-bevel)" stroke="#0a0a0a" strokeWidth="5" />
            <circle r="19" fill="#181715" stroke="#c8c4ba" strokeWidth="2" />
            <use href="#vn-screw" />
          </g>
          <g
            className="vn-head"
            transform="translate(0 510) rotate(18)"
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0 || !Number.isFinite(engine.audio.duration)) return
              e.currentTarget.setPointerCapture(e.pointerId)
              grip.current = pointerAngle(e) - angle.current
            }}
            onPointerMove={(e) => {
              if (grip.current === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              engine.seek(grooveFraction(pointerAngle(e) - grip.current) * engine.audio.duration)
            }}
            onLostPointerCapture={() => { grip.current = null }}
          >
            <title>{t('lyrics.lumina.vinyl.cue')}</title>
            <rect x="-36" y="-102" width="86" height="130" fill="transparent" />
            <rect x="-16" y="-99" width="32" height="42" rx="3" fill="url(#vn-chrome)" stroke="#0a0908" strokeWidth="2" />
            <rect x="-17" y="-94" width="34" height="18" fill="url(#vn-knurls)" />
            <rect x="-21" y="-21" width="42" height="32" rx="3" fill="#df4519" stroke="#441908" strokeWidth="2" />
            <path d="M-24 -2V-60L-14 -74H14L24 -60V-2Z" fill="url(#vn-gunmetal)" stroke="#080807" strokeWidth="3" />
            <path d="M22 -49L58 -32L65 -13" stroke="#080807" strokeWidth="10" fill="none" strokeLinecap="round" />
            <path d="M22 -52L60 -35L66 -16" stroke="#96938d" strokeWidth="2" fill="none" />
            <path d="M-12 -50v31M12 -50v31" stroke="#090908" strokeWidth="10" strokeLinecap="round" />
            <use href="#vn-screw" x="-12" y="-32" />
            <use href="#vn-screw" x="12" y="-32" />
            <path d="M-6 -12H6L0 -5Z" fill="#e4dfd6" />
          </g>
        </g>
      </g>
    </svg>
  )
}
