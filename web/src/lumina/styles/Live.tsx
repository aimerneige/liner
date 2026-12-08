import { useEffect, useRef, type CSSProperties } from 'react'
import { useFrame, useLyricState, paintWords } from '../core/hooks'
import { engine } from '../core/engine'
import { LineText } from '../components/LineText'
import { hexToRgb, hslToRgb, rgbToHsl, toHex } from '../core/color'
import { seekToLine, NoLyrics, type StyleProps } from './common'
import type { LyricLine } from '../core/types'
import './live.css'

const LAYOUTS = ['lv-a', 'lv-b', 'lv-c', 'lv-d']

/** Concert crowd with penlights that sway on the beat and change colour per singer. */
function Penlights({ colors }: { colors: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const col = useRef(colors)
  col.current = colors
  useEffect(() => {
    const cv = ref.current!
    const g = cv.getContext('2d')!
    const lights = Array.from({ length: 150 }, (_, i) => ({
      x: Math.random(),
      row: Math.random(),
      ph: Math.random() * Math.PI * 2,
      ci: i % 3,
      amp: 0.25 + Math.random() * 0.35,
    })).sort((a, b) => a.row - b.row)
    let swing = 0
    let lastBeat = 0
    let dir = 1
    const cur = lights.map(() => [255, 255, 255])
    return engine.subscribe((f) => {
      const dpr = Math.min(1.5, devicePixelRatio)
      const W = Math.round(cv.clientWidth * dpr)
      const H = Math.round(cv.clientHeight * dpr)
      if (!W || !H) return
      if (cv.width !== W || cv.height !== H) {
        cv.width = W
        cv.height = H
      }
      g.clearRect(0, 0, W, H)
      // swing direction flips on every detected beat (crowd waving in time)
      if (engine.beatCount !== lastBeat) {
        lastBeat = engine.beatCount
        dir *= -1
      }
      const playing = !engine.audio.paused
      swing += ((playing ? dir * 0.55 : Math.sin(f.now / 900) * 0.2) - swing) * Math.min(1, f.dt * 6)
      const targets = col.current.map(hexToRgb)
      g.globalCompositeOperation = 'lighter'
      g.lineCap = 'round'
      for (let i = 0; i < lights.length; i++) {
        const L = lights[i]
        const tgt = targets[L.ci % targets.length]
        const c = cur[i]
        for (let k = 0; k < 3; k++) c[k] += (tgt[k] - c[k]) * Math.min(1, f.dt * (2 + L.row * 4))
        const depth = 0.4 + L.row * 0.6
        const baseX = L.x * W
        const baseY = H * (0.55 + L.row * 0.5)
        const len = 46 * dpr * depth
        const ang = swing * L.amp + Math.sin(f.now / 1400 + L.ph) * 0.08
        const tx = baseX + Math.sin(ang) * len
        const ty = baseY - Math.cos(ang) * len
        const rgb = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`
        g.strokeStyle = rgb
        g.globalAlpha = 0.18 * depth
        g.lineWidth = 14 * dpr * depth
        g.beginPath()
        g.moveTo(baseX, baseY)
        g.lineTo(tx, ty)
        g.stroke()
        g.globalAlpha = 0.95 * depth
        g.lineWidth = 3.2 * dpr * depth
        g.stroke()
      }
      g.globalCompositeOperation = 'source-over'
      g.globalAlpha = 1
      // crowd silhouettes
      g.fillStyle = 'rgba(5,3,12,0.92)'
      for (let i = 0; i < 46; i++) {
        const x = (((i * 97) % 100) / 100) * W
        const r = (18 + ((i * 13) % 14)) * dpr
        const y = H - r * 0.6 + Math.sin(f.now / 300 + i) * engine.beat * 4 * dpr
        g.beginPath()
        g.ellipse(x, y, r, r * 1.15, 0, 0, Math.PI * 2)
        g.fill()
      }
    })
  }, [])
  return <canvas ref={ref} className="lv-crowd" />
}

function LiveLine({ line, cls, showTr, pangu }: { line: LyricLine; cls: string; showTr: boolean; pangu: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useFrame((f) => {
    paintWords(ref.current?.querySelector('.lv-main') ?? null, line.words, f.t)
    if (line.background) paintWords(ref.current?.querySelector('.lv-bgv') ?? null, line.background.words, f.t)
  })
  return (
    <div className={'lv-line ' + cls} ref={ref} onClick={() => seekToLine(line)}>
      <LineText className="lv-main" words={line.words} text={line.text} chars pangu={pangu} />
      {line.background && <LineText className="lv-bgv" words={line.background.words} pangu={pangu} />}
      {showTr && line.translation && (
        <div className="lv-tr">
          <span>{line.translation}</span>
        </div>
      )}
    </div>
  )
}

export default function LiveStyle({ track, lyrics, palette, accent, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const root = useRef<HTMLDivElement>(null)
  const lines = lyrics?.lines ?? []
  const idx = st.index
  const cur = idx >= 0 ? lines[idx] : undefined
  const show = cur && !st.interlude ? cur : undefined
  const prev = useRef<LyricLine | undefined>(undefined)
  const leaving = prev.current && prev.current.id !== show?.id ? prev.current : undefined
  prev.current = show

  const [h] = rgbToHsl(hexToRgb(accent))
  const pink = '#ff4f9a'
  const agentColors =
    cur?.agent === 'v2'
      ? [pink, pink, '#ffd1e6']
      : cur?.agent === 'both'
        ? [accent, pink, '#ffd23f']
        : [accent, accent, toHex(hslToRgb(h, 0.9, 0.8))]

  useFrame(() => {
    const el = root.current
    if (!el) return
    el.style.setProperty('--beat', (engine.beat * settings.intensity).toFixed(3))
    el.style.setProperty('--bass', (engine.bass * settings.intensity).toFixed(3))
  })

  const label = cur?.agent === 'v2' ? 'SOLO B' : cur?.agent === 'both' ? 'ALL' : cur?.agent === 'v1' ? 'SOLO A' : 'VOCAL'
  const bigWord = show?.words.find((w) => w.text.trim().length > 1)?.text.trim() ?? show?.text.slice(0, 2) ?? '♪'

  return (
    <div
      className="st-live"
      ref={root}
      style={
        {
          '--acc': accent,
          '--acc2': agentColors[1],
          '--bg1': palette.vibrant,
          '--bg2': palette.dark,
        } as CSSProperties
      }
    >
      <div className="lv-bg" />
      <div className="lv-rays" />
      <div className="lv-halftone" />
      <div className="lv-beams">
        <i />
        <i />
        <i />
      </div>
      <div className="lv-speed" />
      <div className="lv-bigword" key={'bw' + (show?.id ?? -1)} lang="ja">
        {bigWord}
      </div>
      <Penlights colors={agentColors} />

      <div className="lv-hud">
        <span className="lv-rec">
          <i /> LIVE
        </span>
        <span className="lv-song">
          {String(Math.max(0, idx + 1)).padStart(2, '0')}/{String(lines.length).padStart(2, '0')} — {track.title}
        </span>
        <span className="lv-part">♪ {label}</span>
      </div>

      {!lines.length && <NoLyrics track={track} />}

      <div className="lv-stage">
        {leaving && (
          <div className="lv-leave" key={'l' + leaving.id}>
            <div className={'lv-line ' + LAYOUTS[leaving.id % 4]}>
              <span className="lv-main lt">{leaving.text}</span>
            </div>
          </div>
        )}
        {show && (
          <LiveLine
            key={show.id}
            line={show}
            cls={LAYOUTS[show.id % 4]}
            showTr={settings.showTranslation}
            pangu={settings.pangu}
          />
        )}
        {st.interlude && (
          <div className="lv-call" key={'call' + idx}>
            <span>Say</span>
            <b>Ho!</b>
            <span>♪</span>
            <b>Hey!</b>
          </div>
        )}
      </div>
    </div>
  )
}
