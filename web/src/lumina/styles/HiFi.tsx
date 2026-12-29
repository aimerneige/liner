import { useEffect, useRef, type PointerEvent } from 'react'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { engine } from '../core/engine'
import { clamp01, useFrame } from '../core/hooks'
import './hifi.css'

export function VolumeDial() {
  const t = useT()
  const volume = usePlayer((s) => s.volume)
  const setVolume = usePlayer((s) => s.setVolume)
  const dial = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left - r.width / 2
    const y = e.clientY - r.top - r.height / 2
    if (Math.hypot(x, y) < r.width * 0.12) return
    const angle = (Math.atan2(x, -y) * 180) / Math.PI
    if (Math.abs(angle) <= 155) setVolume(Math.round(clamp01((angle + 135) / 270) * 100) / 100)
  }

  return (
    <div
      className="hf-dial"
      role="slider"
      tabIndex={0}
      aria-label={t('player.bar.volume')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(volume * 100)}
      title={`${t('player.bar.volume')} · ${Math.round(volume * 100)}%`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        dial(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) dial(e)
      }}
      onWheel={(e) => setVolume(volume - Math.sign(e.deltaY) * 0.02)}
      onKeyDown={(e) => {
        if (e.key === 'Home') setVolume(0)
        else if (e.key === 'End') setVolume(1)
        else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') setVolume(volume + 0.02)
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') setVolume(volume - 0.02)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div className="hf-knob">
        <i style={{ transform: `rotate(${volume * 270 - 135}deg)` }} />
      </div>
      <span>VOLUME</span>
    </div>
  )
}

// The pivot lies below the glass. Both the scale and the hand turn about it.
const scale = ['−20', '−10', '−7', '−5', '−3', '−2', '−1', '0', '+1', '+2', '+3']
function Meter({ channel }: { channel: 'L' | 'R' }) {
  return (
    <div className="hf-meter hf-glass">
      <svg viewBox="0 0 200 100" aria-hidden="true">
        <path d="M30 56 A94 94 0 0 1 131 31" stroke="#392415" fill="none" strokeWidth="2.5" />
        <path d="M131 31 A94 94 0 0 1 170 56" stroke="#c93b17" fill="none" strokeWidth="4" />
        {Array.from({ length: 41 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 2.4 - 48} 100 120)`} fill={i >= 28 ? '#b52d17' : '#342114'}>
            <rect x="99.3" y={i % 4 ? 21 : 17} width={i % 4 ? 1 : 1.8} height={i % 4 ? 5 : 9} />
            {i % 4 === 0 && (
              <text x="100" y="14" fontSize="10">
                {scale[i / 4]}
              </text>
            )}
          </g>
        ))}
        <path d="M38 65 A83 83 0 0 1 162 65" fill="none" stroke="#51361b" strokeDasharray="1 2" strokeWidth="4" />
        <text x="100" y="64" fontSize="17" letterSpacing="2">
          VU
        </text>
        <text x="100" y="78" fontSize="9">
          {channel === 'L' ? 'LEFT' : 'RIGHT'}
        </text>
        <path className="hf-needle" d="M98.5 120 L99.6 8 H100.4 L101.5 120Z" />
        <path d="M68 101 Q100 80 132 101Z" />
      </svg>
    </div>
  )
}

/** Calls back every frame with the output level of both channels, from 0 (silence) to 1 (full scale). */
export function useStereoLevels(still: boolean, onLevels: (levels: readonly number[], dt: number) => void) {
  const playing = usePlayer((s) => s.playing)
  const channels = useRef<AnalyserNode[]>([])
  const sample = useRef(new Float32Array(2048))
  const levels = useRef([0, 0])

  // A temporary parallel tap leaves playback, karaoke and the main FFT intact.
  useEffect(() => {
    const source = engine.analyser
    if (!source || !playing || still) return
    const split = source.context.createChannelSplitter(2)
    source.connect(split)
    channels.current = [0, 1].map((i) => {
      const tap = source.context.createAnalyser()
      tap.fftSize = sample.current.length
      split.connect(tap, i)
      return tap
    })
    return () => {
      source.disconnect(split)
      split.disconnect()
      channels.current = []
    }
  }, [playing, still])

  useFrame(({ dt }) => {
    for (let i = 0; i < 2; i++) {
      const tap = channels.current[i]
      const data = sample.current
      let sum = 0
      if (playing) {
        if (tap) tap.getFloatTimeDomainData(data)
        for (let j = 0; j < data.length; j++) {
          const value = tap ? data[j] : (engine.wave[j] - 128) / 128
          sum += value * value
        }
      }
      const rms = Math.sqrt(sum / data.length) * engine.volume
      levels.current[i] = clamp01((20 * Math.log10(rms) + 46) / 40)
    }
    onLevels(levels.current, dt)
  }, !still)
}

export function StereoMeters({ still }: { still: boolean }) {
  const pair = useRef<HTMLDivElement>(null)
  const angles = useRef([-48, -48])
  useStereoLevels(still, (levels, dt) => {
    for (let i = 0; i < 2; i++) {
      const target = -48 + 96 * levels[i]
      const prev = angles.current[i]
      if (Math.abs(prev - target) < 0.01) continue
      const angle = prev + (target - prev) * (1 - Math.exp(-dt * (target > prev ? 15 : 6)))
      angles.current[i] = angle
      const needle = pair.current?.children[i].querySelector<SVGPathElement>('.hf-needle')
      if (needle) needle.style.transform = `rotate(${angle.toFixed(2)}deg)`
    }
  })

  return (
    <div className="hf-meters" ref={pair} aria-hidden="true">
      <Meter channel="L" />
      <Meter channel="R" />
    </div>
  )
}
