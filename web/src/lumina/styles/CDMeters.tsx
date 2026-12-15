import { useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { engine } from '../core/engine'
import { clamp01, useFrame } from '../core/hooks'
import { useStore, type Settings } from '../core/store'
import { bandsLog } from '../visual/Spectrum'
import { fitBands, matrix, smallWidth } from './vfd'

const frequencies = ['43', '80', '150', '285', '540', '1k', '1.9k', '3.6k', '6.8k', '13k']
const columns = 40

export function SpectrumUnit({ settings }: { settings: Settings }) {
  const t = useT()
  const view = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLCanvasElement>(null)
  const [wave, setWave] = useState(false)
  const [peak, setPeak] = useState(true)
  const playing = usePlayer((s) => s.playing)
  const enabled = settings.showSpectrum
  const rate = settings.perf === 'eco' ? 15 : 30

  useEffect(() => {
    const box = view.current!
    const canvas = screen.current!
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const values = new Float32Array(columns)
    const peaks = new Float32Array(columns)
    let grid: ReturnType<typeof fitBands> | undefined
    let glass: ReturnType<typeof matrix> | undefined
    let last = 0
    const draw = (now: number, force = false) => {
      const dt = Math.min(0.25, (now - last) / 1000)
      if (!force && dt < 1 / rate && last) return
      last = now
      if (!grid || !glass) return
      const { cols, rows } = grid
      // 40 bands of equal dot width, one dark column between them; the scale
      // legend sits under every fourth band, on the same matrix.
      const band = Math.max(1, Math.floor((cols + 1) / columns) - 1)
      const span = columns * (band + 1) - 1
      const left = Math.floor((cols - span) / 2)
      const legend = rows - 6
      const floor = legend - 2
      const height = floor - 1
      const m = glass
      m.frame(() => {
        if (enabled && wave) {
          // An oscilloscope trace runs in time, not frequency: no Hz legend,
          // and the trace has the whole glass.
          const mid = Math.floor(rows / 2)
          const amplitude = (rows - 3) / 2
          let prev = mid
          for (let x = left; x < left + span; x++) {
            const sample = engine.wave[Math.floor(((x - left) * engine.wave.length) / span)] ?? 128
            const y = playing ? Math.round(mid - ((sample - 128) / 128) * amplitude * 1.4) : mid
            const to = Math.max(1, Math.min(rows - 2, y))
            for (let k = Math.min(prev, to); k <= Math.max(prev, to); k++) m.dot(x, k, 4)
            m.dot(x, to, 5)
            prev = to
          }
          return
        }
        // Hz under every fourth band. Each legend needs a dark dot either
        // side, else only every other one is printed.
        const every = Math.max(...frequencies.map(smallWidth)) + 2 > 4 * (band + 1) ? 2 : 1
        frequencies.forEach((f, i) => {
          if (i % every) return
          const center = left + (i * 4 + 2) * (band + 1) - 1
          m.small(f, Math.round(center - smallWidth(f) / 2), legend, 3)
        })
        if (!enabled) return
        if (playing) bandsLog(values, engine.freq)
        else values.fill(0)
        for (let i = 0; i < columns; i++) {
          const lit = Math.round(values[i] * height)
          peaks[i] = Math.max(values[i], peaks[i] - dt * 0.5)
          const cap = Math.round(peaks[i] * height)
          const x = left + i * (band + 1)
          for (let dx = 0; dx < band; dx++) {
            m.dot(x + dx, floor, 2)
            for (let j = 1; j <= lit; j++) m.dot(x + dx, floor - j, 4)
            if (peak && cap > lit) m.dot(x + dx, floor - cap, 5)
            else if (lit) m.dot(x + dx, floor - lit, 5)
          }
        }
      })
    }
    // The glass shrinks to the bands, centred in its slot, when they cannot
    // span the slot: so the slot, not the glass, sets the room there is.
    const slot = box.parentElement!.parentElement!
    const layout = () => {
      const glassChrome = box.parentElement!.getBoundingClientRect().width - box.getBoundingClientRect().width
      const width = slot.getBoundingClientRect().width - glassChrome
      const next = fitBands(canvas, { width, height: box.clientHeight }, columns, 34)
      box.style.width = canvas.style.width
      if (next.key !== grid?.key) {
        grid = next
        glass = matrix(ctx, next.pitch, next.cols, next.rows)
      }
      draw(performance.now(), true)
    }
    layout()
    const observer = new ResizeObserver(layout)
    observer.observe(slot)
    const stop = enabled && playing && settings.intensity > 0 ? engine.subscribe(({ now }) => draw(now)) : undefined
    return () => {
      observer.disconnect()
      stop?.()
    }
  }, [enabled, playing, wave, peak, rate, settings.intensity])

  return (
    <div className="hf-unit hf-analyzer">
      <div className="hf-model">
        <b>Liner</b>
        SPECTRUM
        <br />
        ANALYZER
      </div>
      <div className="hf-screen-slot">
        <div className="hf-screen hf-glass" aria-hidden="true">
          <div className="hf-dots" ref={view}>
            <canvas ref={screen} />
          </div>
        </div>
      </div>
      <div className="hf-modes">
        <button
          aria-label={t('lyrics.lumina.cd.wave')}
          title={t('lyrics.lumina.cd.wave')}
          aria-pressed={wave && enabled}
          onClick={() => {
            if (!enabled) useStore.getState().setSetting('showSpectrum', true)
            setWave(!enabled || !wave)
          }}
        >
          <i />
          WAVE
        </button>
        <button
          aria-label={t('lyrics.lumina.cd.peak')}
          title={t('lyrics.lumina.cd.peak')}
          aria-pressed={peak && !wave && enabled}
          onClick={() => {
            if (!enabled) useStore.getState().setSetting('showSpectrum', true)
            setPeak(wave || !enabled || !peak)
            setWave(false)
          }}
        >
          <i />
          PEAK
        </button>
      </div>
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

export function StereoMeters({ still }: { still: boolean }) {
  const pair = useRef<HTMLDivElement>(null)
  const playing = usePlayer((s) => s.playing)
  const channels = useRef<AnalyserNode[]>([])
  const sample = useRef(new Float32Array(2048))
  const angles = useRef([-48, -48])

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
      const target = -48 + 96 * clamp01((20 * Math.log10(rms) + 46) / 40)
      const prev = angles.current[i]
      if (Math.abs(prev - target) < 0.01) continue
      const angle = prev + (target - prev) * (1 - Math.exp(-dt * (target > prev ? 15 : 6)))
      angles.current[i] = angle
      const needle = pair.current?.children[i].querySelector<SVGPathElement>('.hf-needle')
      if (needle) needle.style.transform = `rotate(${angle.toFixed(2)}deg)`
    }
  }, !still)

  return (
    <div className="hf-meters" ref={pair} aria-hidden="true">
      <Meter channel="L" />
      <Meter channel="R" />
    </div>
  )
}
