import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { engine } from '../core/engine'
import { computeState, useFrame, useLyricState, wordProgress } from '../core/hooks'
import { hexToRgb } from '../core/color'
import { resolveFont } from '../core/fonts'
import { useStore } from '../core/store'
import { useT } from '../../i18n'
import { LineText } from '../components/LineText'
import { AmbientBg } from '../visual/AmbientBg'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import type { LyricLine } from '../core/types'
import './lab.css'

/* ================================================================== */
/* Particle text                                                       */
/* ================================================================== */

interface Box {
  x: number
  y: number
  w: number
  h: number
}

function ParticleText({ lyrics, accent, settings }: StyleProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const st = useLyricState(lyrics)
  const current = !st.interlude ? lyrics?.lines[st.index] : undefined
  const font = resolveFont(settings.font, settings.style)
  const P = useRef({ lyrics, accent, settings, font })
  P.current = { lyrics, accent, settings, font }

  useEffect(() => {
    const cv = ref.current!
    const g = cv.getContext('2d')!
    const off = document.createElement('canvas')
    const og = off.getContext('2d', { willReadFrequently: true })!
    const MAX = P.current.settings.perf === 'eco' ? 2600 : P.current.settings.perf === 'balanced' ? 4500 : 7000
    const px = new Float32Array(MAX)
    const py = new Float32Array(MAX)
    const vx = new Float32Array(MAX)
    const vy = new Float32Array(MAX)
    const tx = new Float32Array(MAX)
    const ty = new Float32Array(MAX)
    const tw = new Int16Array(MAX).fill(-1)
    const seed = new Float32Array(MAX)
    const litBuf = new Int32Array(MAX)
    let W = 0
    let H = 0
    let dpr = 1
    let boxes: Box[] = []
    let drawn: LyricLine | undefined
    let layout = ''
    const invalidate = () => {
      layout = ''
    }
    document.fonts.addEventListener('loadingdone', invalidate)
    let active = 0
    const mouse = { x: -9999, y: -9999, down: false }

    const resize = () => {
      dpr = Math.min(1.75, devicePixelRatio)
      W = Math.round(cv.clientWidth * dpr)
      H = Math.round(cv.clientHeight * dpr)
      cv.width = W
      cv.height = H
      invalidate()
    }
    resize()
    for (let i = 0; i < MAX; i++) {
      px[i] = Math.random() * W
      py[i] = Math.random() * H
      seed[i] = Math.random()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(cv)

    const build = (line: LyricLine | undefined) => {
      tw.fill(-1)
      active = 0
      boxes = []
      if (!line || W < 2 || H < 2) return
      const S = 0.5 // sample at half res
      off.width = Math.round(W * S)
      off.height = Math.round(H * S)
      const ow = off.width
      const oh = off.height
      og.clearRect(0, 0, ow, oh)
      const weight = 900 + (P.current.settings.weight ?? 0) * 100
      let fs = Math.min(ow / 7, oh / 5.6) * P.current.settings.fontScale
      const maxW = ow * 0.86
      let rows: { word: number; x: number; w: number }[][] = []
      for (let k = 0; k < 18; k++) {
        og.font = `${weight} ${fs}px ${P.current.font}`
        rows = [[]]
        let x = 0
        line.words.forEach((w, i) => {
          const tw2 = og.measureText(w.text.trimEnd()).width
          if (x + tw2 > maxW && rows[rows.length - 1].length) {
            rows.push([])
            x = 0
          }
          rows[rows.length - 1].push({ word: i, x, w: tw2 })
          x += og.measureText(w.text).width
        })
        if (rows.length <= 3 && rows.every((row) => row.every((r) => r.w <= maxW)) && rows.length * fs < oh * 0.52) break
        fs *= 0.86
      }
      const lh = fs * 1.15
      let y = oh * 0.45 - ((rows.length - 1) * lh) / 2 + fs * 0.35
      og.fillStyle = '#fff'
      og.textBaseline = 'alphabetic'
      boxes = new Array(line.words.length)
      for (const row of rows) {
        const rw = row.length ? row[row.length - 1].x + row[row.length - 1].w : 0
        const ox = (ow - rw) / 2
        for (const r of row) {
          og.fillText(line.words[r.word].text.trimEnd(), ox + r.x, y)
          boxes[r.word] = { x: (ox + r.x) / S, y: (y - fs) / S, w: r.w / S, h: lh / S }
        }
        y += lh
      }
      const data = og.getImageData(0, 0, ow, oh).data
      const pts: [number, number][] = []
      const step = Math.max(1, Math.round(Math.sqrt(((ow * oh * 0.018) / MAX) * 4)))
      for (let yy = 0; yy < oh; yy += step) {
        for (let xx = (yy / step) % 2 ? step >> 1 : 0; xx < ow; xx += step) {
          if (data[(yy * ow + xx) * 4 + 3] > 140) pts.push([xx / S, yy / S])
        }
      }
      // shuffle so assignment looks organic
      for (let i = pts.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0
        ;[pts[i], pts[j]] = [pts[j], pts[i]]
      }
      active = Math.min(MAX, pts.length)
      for (let i = 0; i < active; i++) {
        tx[i] = pts[i][0]
        ty[i] = pts[i][1]
        // which word does this point belong to?
        let wi = -1
        for (let b = 0; b < boxes.length; b++) {
          const B = boxes[b]
          if (B && tx[i] >= B.x - 2 && tx[i] <= B.x + B.w + 2 && ty[i] >= B.y - 4 && ty[i] <= B.y + B.h) {
            wi = b
            break
          }
        }
        tw[i] = wi
        // explode kick
        const ang = Math.random() * Math.PI * 2
        const sp = (4 + Math.random() * 10) * dpr * P.current.settings.intensity
        vx[i] += Math.cos(ang) * sp
        vy[i] += Math.sin(ang) * sp
      }
    }

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect()
      mouse.x = (e.clientX - r.left) * dpr
      mouse.y = (e.clientY - r.top) * dpr
    }
    const onLeave = () => {
      mouse.x = mouse.y = -9999
    }
    const onDown = () => (mouse.down = true)
    const onUp = () => (mouse.down = false)
    cv.addEventListener('pointermove', onMove)
    cv.addEventListener('pointerleave', onLeave)
    cv.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)

    const unsub = engine.subscribe((f) => {
      const { lyrics, accent, settings } = P.current
      const st = computeState(lyrics, f.t)
      const line = st.index >= 0 && !st.interlude ? lyrics?.lines[st.index] : undefined
      const I = settings.intensity
      const signature = `${P.current.font}|${settings.fontScale}|${settings.weight}`
      if (line !== drawn || signature !== layout) {
        drawn = line
        layout = signature
        build(line)
      }
      const [ar, ag, ab] = hexToRgb(accent)
      // Scale the spring and trail decay by elapsed time, bounded after a stalled frame.
      const step = Math.min(3, f.dt * 60)
      const decay = I ? 1 - Math.pow(0.67, step) : 1
      g.globalCompositeOperation = 'source-over'
      g.fillStyle = `rgba(4,4,10,${decay})`
      g.fillRect(0, 0, W, H)
      const time = f.now / 1000
      const turb = (0.18 + engine.energy * 1.35) * dpr * I
      const k = 0.075
      const damp = Math.pow(0.75, step)
      const drift = Math.pow(0.96, step)
      const R = 120 * dpr
      const prog = line ? line.words.map((w) => wordProgress(w, f.t)) : []
      // two passes: dim then bright, to batch fillStyle changes
      g.globalCompositeOperation = 'lighter'
      // Fade in a faint silhouette as the swarm settles, especially for dense CJK strokes.
      if (active && !mouse.down) {
        g.globalAlpha = decay * 0.16
        g.drawImage(off, 0, 0, W, H)
        g.globalAlpha = 1
      }
      let litN = 0
      g.fillStyle = 'rgba(170,180,255,0.28)'
      for (let i = 0; i < MAX; i++) {
        const sx = px[i] * 0.004
        const sy = py[i] * 0.004
        // cheap curl-ish flow field
        const fx = Math.sin(sy * 2.1 + time * 0.6 + seed[i] * 6) + Math.cos(sx * 1.3 - time * 0.4)
        const fy = Math.cos(sx * 2.3 - time * 0.5 + seed[i] * 6) - Math.sin(sy * 1.7 + time * 0.3)
        if (i < active) {
          const p = prog[tw[i]] ?? 0
          const b = boxes[tw[i]]
          // A crest of sparks runs across the letter at the sung edge.
          const edge = p > 0 && p < 1 ? Math.max(0, 1 - Math.abs(tx[i] - b.x - b.w * p) / (16 * dpr)) : 0
          const rise = edge * seed[i] * seed[i] * 22 * dpr * I
          vx[i] = (vx[i] + ((tx[i] - px[i]) * k + fx * turb * 0.35) * step) * damp
          vy[i] = (vy[i] + ((ty[i] - rise - py[i]) * k + fy * turb * 0.35) * step) * damp
          if (!I) {
            px[i] = tx[i]
            py[i] = ty[i]
            vx[i] = vy[i] = 0
          }
        } else {
          vx[i] = (vx[i] + fx * 0.06 * dpr * step * I) * drift
          vy[i] = (vy[i] + fy * 0.06 * dpr * step * I) * drift
        }
        const dx = px[i] - mouse.x
        const dy = py[i] - mouse.y
        const d2 = dx * dx + dy * dy
        if (d2 < R * R) {
          const d = Math.sqrt(d2) + 0.001
          const force = ((R - d) / R) * (mouse.down ? -2.4 : 3.2) * dpr * step * I
          vx[i] += (dx / d) * force
          vy[i] += (dy / d) * force
        }
        px[i] += vx[i] * step
        py[i] += vy[i] * step
        if (i >= active) {
          if (px[i] < 0) px[i] += W
          else if (px[i] > W) px[i] -= W
          if (py[i] < 0) py[i] += H
          else if (py[i] > H) py[i] -= H
        }
        let on = false
        if (i < active && tw[i] >= 0) {
          const p = prog[tw[i]]
          const b = boxes[tw[i]]
          on = p >= 1 || (p > 0 && b && tx[i] <= b.x + b.w * p)
        }
        if (on) litBuf[litN++] = i
        else {
          const s = (i < active ? 2.1 : 1.3) * dpr
          g.fillRect(px[i], py[i], s, s)
        }
      }
      g.fillStyle = `rgba(${ar},${ag},${ab},0.85)`
      const s2 = (2.4 + engine.beat * 1.6 * I) * dpr
      for (let j = 0; j < litN; j++) g.fillRect(px[litBuf[j]] - 0.5, py[litBuf[j]] - 0.5, s2, s2)
      g.fillStyle = 'rgba(255,255,255,0.7)'
      for (let j = 0; j < litN; j += 3) {
        const i = litBuf[j]
        g.fillRect(px[i], py[i], dpr * 1.2, dpr * 1.2)
      }
    })
    return () => {
      unsub()
      ro.disconnect()
      document.fonts.removeEventListener('loadingdone', invalidate)
      cv.removeEventListener('pointermove', onMove)
      cv.removeEventListener('pointerleave', onLeave)
      cv.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
    }
  }, [settings.perf])

  return (
    <>
      <canvas ref={ref} className="lab-canvas" />
      {settings.showTranslation && current?.translation && (
        <div className="lab-caption" key={current.id}>{current.translation}</div>
      )}
    </>
  )
}

/* ================================================================== */
/* Liquid                                                              */
/* ================================================================== */

function Liquid({ lyrics, palette, accent, settings, track }: StyleProps) {
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const cur = st.index >= 0 && !st.interlude ? lines[st.index] : undefined
  const disp = useRef<SVGFEDisplacementMapElement>(null)
  const turb = useRef<SVGFETurbulenceElement>(null)
  const last = useRef(0)
  useFrame((f) => {
    if (f.now - last.current < 32 || !cur || !settings.intensity || settings.perf === 'eco') return
    last.current = f.now
    const settle = Math.max(0, 1 - (f.t - cur.start) / 0.75)
    const scale = (5 + engine.bass * 24 + settle * 70 + engine.beat * 12) * settings.intensity
    disp.current?.setAttribute('scale', scale.toFixed(1))
    const bf = 0.008 + Math.sin(f.t / 3) * 0.003
    turb.current?.setAttribute('baseFrequency', `${bf.toFixed(4)} ${(bf * 2.2).toFixed(4)}`)
  })
  return (
    <div
      className="lab-liquid"
      style={{ '--c1': accent, '--c2': palette.colors[1] ?? palette.vibrant, '--c3': palette.light } as CSSProperties}
    >
      <AmbientBg
        palette={palette}
        cover={track.cover}
        meshMix={0.85}
        intensity={settings.intensity}
        speed={1.6}
        brightness={0.55}
        saturate={1.8}
      />
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <filter id="lq-filter" x="-20%" y="-40%" width="140%" height="180%">
          <feTurbulence ref={turb} type="fractalNoise" baseFrequency="0.01 0.02" numOctaves="2" seed="2" result="n" />
          <feDisplacementMap ref={disp} in="SourceGraphic" in2="n" scale="20" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="lq-stage">
        {cur && (
          <div className="lq-line" key={cur.id} onClick={() => seekToLine(cur)}>
            <LineText className="lq-main" words={cur.words} text={cur.text} pangu={settings.pangu} />
            {settings.showTranslation && cur.translation && <div className="lq-tr">{cur.translation}</div>}
          </div>
        )}
      </div>
    </div>
  )
}

/* ================================================================== */
/* Kinetic typography                                                  */
/* ================================================================== */

const MOVES = ['k-zoom', 'k-left', 'k-drop', 'k-rise', 'k-spin', 'k-right']

function Kinetic({ lyrics, accent, palette, settings }: StyleProps) {
  const lines = lyrics?.lines ?? []
  const [pos, setPos] = useState({ line: -1, word: -1 })
  const big = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  useFrame((f) => {
    const st = computeState(lyrics, f.t)
    const line = st.index >= 0 && !st.interlude ? lines[st.index] : undefined
    let wi = -1
    if (line) {
      if (!line.wordTimed) wi = line.words.length
      else for (let i = 0; i < line.words.length; i++) if (f.t >= line.words[i].start) wi = i
    }
    if (st.gap && line) wi = line.words.length // "composed" state
    const li = line ? st.index : -1
    if (li !== pos.line || wi !== pos.word) setPos({ line: li, word: wi })
    // sustained notes swell
    if (line && wi >= 0 && wi < line.words.length && big.current) {
      const w = line.words[wi]
      const p = wordProgress(w, f.t)
      const dur = w.end - w.start
      big.current.style.setProperty('--sw', (1 + Math.min(0.25, dur * 0.08) * p * settings.intensity).toFixed(3))
    }
    root.current?.style.setProperty('--beat', (engine.beat * settings.intensity).toFixed(3))
  })
  const line = pos.line >= 0 ? lines[pos.line] : undefined
  const word = line && pos.word >= 0 && pos.word < line.words.length ? line.words[pos.word] : undefined
  const composed = line && pos.word >= line.words.length
  const len = word ? Array.from(word.text.trim()).length : 1
  const size = Math.max(0.5, Math.min(1.6, 3.4 / Math.sqrt(len + 0.6)))
  const move = MOVES[((pos.line + 1) * 7 + pos.word * 5) % MOVES.length]
  const colorful = (pos.word + pos.line) % 3 === 0
  return (
    <div className="lab-kinetic" ref={root} style={{ '--acc': accent, '--bg2': palette.dark } as CSSProperties}>
      <div className="k-flash" key={'fl' + pos.line + '-' + pos.word} />
      {line && !composed && (
        <div className="k-trail" key={'t' + line.id}>
          {line.words.map((w, i) => (
            <span
              key={i}
              className={i < pos.word ? 'on' : i === pos.word ? 'cur' : ''}
              lang={line.lang === 'ja' ? 'ja' : undefined}
            >
              {w.text}
            </span>
          ))}
        </div>
      )}
      {word && !composed && (
        <div className="k-big-wrap" ref={big}>
          <div
            className={'k-big ' + move + (colorful ? ' acc' : '')}
            key={pos.line + '-' + pos.word}
            style={{
              '--size': size,
              '--attack': `${Math.max(0.075, Math.min(0.32, (word.end - word.start) * 0.55))}s`,
            } as CSSProperties}
            lang={line?.lang === 'ja' ? 'ja' : undefined}
          >
            {word.text.trim()}
          </div>
        </div>
      )}
      {word && settings.showTranslation && line?.translation && (
        <div className="lab-caption" key={line.id}>{line.translation}</div>
      )}
      {composed && line && (
        <div className="k-composed" key={'c' + line.id} onClick={() => seekToLine(line)}>
          <LineText words={line.words} text={line.text} sync={false} pangu={settings.pangu} />
          {settings.showTranslation && line.translation && <small>{line.translation}</small>}
        </div>
      )}
    </div>
  )
}

/* ================================================================== */

export default function LabStyle(props: StyleProps) {
  const t = useT()
  const mode = props.settings.labMode
  const set = useStore((s) => s.setSetting)
  return (
    <div className="st-lab">
      {mode === 'particles' && <ParticleText {...props} />}
      {mode === 'liquid' && <Liquid {...props} />}
      {mode === 'kinetic' && <Kinetic {...props} />}
      {!props.lyrics?.lines.length && <NoLyrics track={props.track} />}
      <div className="lab-modes">
        {(
          [
            ['particles', t('lyrics.lumina.settings.labParticles')],
            ['liquid', t('lyrics.lumina.settings.labLiquid')],
            ['kinetic', t('lyrics.lumina.settings.labKinetic')],
          ] as const
        ).map(([m, l]) => (
          <button key={m} className={m === mode ? 'on' : ''} onClick={() => set('labMode', m)}>
            {l}
          </button>
        ))}
      </div>
      {mode === 'particles' && <div className="lab-hint">{t('lyrics.lumina.lab.particleHint')}</div>}
    </div>
  )
}
