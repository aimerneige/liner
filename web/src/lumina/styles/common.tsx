import { useRef, type CSSProperties } from 'react'
import { useT } from '../../i18n'
import type { Settings } from '../core/store'
import type { LyricLine, Lyrics, Palette, Track } from '../core/types'
import { engine } from '../core/engine'
import { useFrame, clamp01 } from '../core/hooks'

export interface StyleProps {
  track: Track
  lyrics?: Lyrics
  palette: Palette
  accent: string
  settings: Settings
}

export function seekToLine(line: LyricLine) {
  engine.seekLyric(line.start - 0.05)
  if (engine.audio.paused) void engine.play()
}

/** Breathing dots that fill while waiting for the next line (Apple-style interlude). */
export function InterludeDots({
  from,
  to,
  className,
  style,
}: {
  from: number
  to: number
  className?: string
  style?: CSSProperties
}) {
  const ref = useRef<HTMLDivElement>(null)
  useFrame((f) => {
    const el = ref.current
    if (!el) return
    const p = clamp01((f.t - from) / Math.max(0.1, to - from))
    el.style.setProperty('--ip', p.toFixed(3))
    const dots = el.children
    for (let i = 0; i < dots.length; i++) {
      const dp = clamp01(p * 3 - i)
      ;(dots[i] as HTMLElement).style.setProperty('--dp', dp.toFixed(3))
    }
    // ending: shrink right before the next line
    el.style.setProperty('--end', clamp01((f.t - (to - 0.5)) / 0.5).toFixed(3))
  })
  return (
    <div ref={ref} className={'interlude ' + (className ?? '')} style={style}>
      <i />
      <i />
      <i />
    </div>
  )
}

export function agentLabel(a?: LyricLine['agent']) {
  return a === 'v2' ? 'B' : a === 'both' ? 'ALL' : a === 'v1' ? 'A' : ''
}

export function NoLyrics({ track, hint }: { track: Track; hint?: string }) {
  const t = useT()
  return (
    <div className="no-lyrics">
      <div className="nl-title">{track.title}</div>
      <div className="nl-artist">{track.artist}</div>
      <div className="nl-hint">{hint ?? t('lyrics.lumina.stage.noLyrics')}</div>
    </div>
  )
}
