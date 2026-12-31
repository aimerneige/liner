import { useRef, type CSSProperties } from 'react'
import type { AlbumDetail } from '../../api/client'
import { useT } from '../../i18n'
import { IDLE_VISUALS, useStore, type Settings } from '../core/store'
import { AudioLines, ChartColumn, CircleDashed, Layers, Power, ScanLine, Sparkles, Waves } from 'lucide-react'
import { DEFAULT_PALETTE } from '../core/color'
import { visualTheme } from '../visual/visualTheme'
import { IdleVisual } from '../visual/IdleVisual'
import { usePlayer } from '../../store/player'
import type { LyricLine, Lyrics, Palette, Track } from '../core/types'
import { engine } from '../core/engine'
import { chrome } from '../core/chrome'
import { useFrame, clamp01 } from '../core/hooks'

export interface StyleProps {
  track: Track
  lyrics?: Lyrics
  palette: Palette
  accent: string
  settings: Settings
  album?: AlbumDetail
}

export function seekToLine(line: LyricLine) {
  if (chrome.waking || !useStore.getState().settings.lyricSeek) return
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

const visualIcons = {
  auto: Sparkles, sea: Waves, bars: ChartColumn, mirror: AudioLines,
  radial: CircleDashed, ridges: Layers, spectrogram: ScanLine, off: Power,
}

/** Shown when a song has no lyrics: title, a live audio visual and a picker for it. */
export function NoLyrics({ track, hint }: { track: Track; hint?: string }) {
  const t = useT()
  const { idleVisual: mode, style, accent } = useStore((s) => s.settings)
  const setSetting = useStore((s) => s.setSetting)
  const kind = usePlayer((s) => s.lyricsPayload?.kind ?? s.queue[s.index]?.kind)
  const loading = usePlayer((s) => s.lyricsStatus === 'loading')
  const instrumental = usePlayer((s) => s.lyricsPayload?.instrumental)
  if (loading) return null
  const shown =
    kind === 'instrumental' || (!kind && instrumental)
      ? t('lyrics.lumina.stage.instrumental')
      : kind === 'accompaniment'
        ? t('lyrics.lumina.stage.accompaniment')
        : (hint ?? t('lyrics.lumina.stage.noLyrics'))
  const theme = visualTheme(style, mode, track.palette ?? DEFAULT_PALETTE, accent)
  return (
    <div className={'no-lyrics' + (theme.shape ? ' has-visual' : '')}>
      {theme.shape && <IdleVisual theme={theme} />}
      <div className="nl-title">{track.title}</div>
      {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
      <div className="nl-artist">{track.artist}</div>
      <div className="nl-hint">{shown}</div>
      <div className="nl-visuals" role="radiogroup" aria-label={t('lyrics.lumina.stage.visualLabel')}>
        {IDLE_VISUALS.map((v) => {
          const Icon = visualIcons[v]
          const label = t(`lyrics.lumina.stage.visual.${v}`)
          return (
            <label key={v} title={label} className={mode === v ? 'on' : ''}>
              <input
                type="radio"
                name="visual"
                aria-label={label}
                checked={mode === v}
                onChange={() => setSetting('idleVisual', v)}
                onClick={e => { if (e.detail) e.currentTarget.blur() }}
              />
              <Icon size={16} strokeWidth={1.7} aria-hidden />
              <span>{label}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}
