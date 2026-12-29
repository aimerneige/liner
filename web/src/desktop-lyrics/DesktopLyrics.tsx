import { AArrowDown, AArrowUp, Lock, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { STORAGE_KEY, useI18nStore, useT, type Locale } from '../i18n'
import { client, type ClientSettings } from '../lib/desktop'
import { LYRICS_CHANNEL, type LyricsMessage } from '../lib/lyricsChannel'
import { observeLyricFit } from '../lumina/core/fit'
import { findLineIndex, wordProgress } from '../lumina/core/lines'
import type { LyricLine } from '../lyrics/types'

type Song = Extract<LyricsMessage, { type: 'song' }>
type Clock = Extract<LyricsMessage, { type: 'clock' }>

const STEP = 4

const timeOf = (c: Clock) => (c.playing ? c.time + ((Date.now() - c.at) / 1000) * c.rate : c.time)

export function DesktopLyrics() {
  const t = useT()
  const [song, setSong] = useState<Song>()
  const [playing, setPlaying] = useState(false)
  const [index, setIndex] = useState(-1)
  const [settings, setSettings] = useState<ClientSettings>()
  const clock = useRef<Clock>({ type: 'clock', time: 0, at: 0, rate: 1, playing: false })
  const line = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const refresh = useRef<() => void>(undefined)

  useEffect(() => {
    const channel = new BroadcastChannel(LYRICS_CHANNEL)
    channel.addEventListener('message', (e: MessageEvent<LyricsMessage>) => {
      const m = e.data
      if (m.type === 'song') setSong(m)
      if (m.type === 'clock') {
        clock.current = m
        setPlaying(m.playing)
        refresh.current?.()
      }
    })
    channel.postMessage({ type: 'hello' } satisfies LyricsMessage)
    void client?.settings().then(setSettings)
    const off = client?.on('settings', setSettings)
    // the language is changed in the other window
    const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && e.newValue && useI18nStore.setState({ locale: e.newValue as Locale })
    window.addEventListener('storage', onStorage)
    return () => {
      channel.close()
      off?.()
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const lines = song?.lines
  const current = lines?.[index]
  useLayoutEffect(() => {
    let raf = 0
    const words = line.current?.children
    const last = new Int16Array(current?.words.length ?? 0).fill(-1)
    const paint = () => {
      const now = timeOf(clock.current)
      const next = lines ? findLineIndex(lines, now) : -1
      if (next !== index) {
        setIndex(next)
        return
      }
      if (current?.wordTimed && words) {
        current.words.forEach((w, i) => {
          const sung = Math.round(wordProgress(w, now) * 1000)
          if (sung === last[i]) return
          last[i] = sung
          ;(words[i] as HTMLElement).style.setProperty('--sung', `${sung / 10}%`)
        })
      }
      if (clock.current.playing && lines?.length) raf = requestAnimationFrame(paint)
    }
    refresh.current = () => {
      cancelAnimationFrame(raf)
      paint()
    }
    paint()
    return () => {
      refresh.current = undefined
      cancelAnimationFrame(raf)
    }
  }, [lines, current, index])

  const title = song?.song ? [song.song.title, song.song.artist].filter(Boolean).join(' – ') : 'Liner'
  const below = current ? (current.translation ?? lines?.[index + 1]?.text) : song?.none ? t('desktop.lyrics.none') : lines?.[0]?.text
  const size = settings?.lyrics.size ?? 34
  const locked = !!settings?.lyrics.locked

  useLayoutEffect(() => observeLyricFit(text.current!), [size, current, title, below])

  const drag = {
    onPointerDown: (e: PointerEvent) => {
      if (locked || e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      client?.dragLyrics('start')
    },
    onPointerMove: (e: PointerEvent) => e.currentTarget.hasPointerCapture(e.pointerId) && client?.dragLyrics('move'),
    onLostPointerCapture: () => client?.dragLyrics('end'),
  }
  const change = (lyrics: Partial<ClientSettings['lyrics']>) => void client?.change({ lyrics })

  return (
    <div className={'dl' + (locked ? ' locked' : '')} style={{ '--size': `${size}px`, '--accent': song?.accent } as CSSProperties} {...drag}>
      <div className="dl-bar ui-dark" onPointerDown={(e) => e.stopPropagation()}>
        <button onClick={() => client?.command('previous')} aria-label={t('desktop.tray.previous')}>
          <SkipBack size={16} />
        </button>
        <button onClick={() => client?.command('toggle')} aria-label={t(playing ? 'desktop.tray.pause' : 'desktop.tray.play')}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button onClick={() => client?.command('next')} aria-label={t('desktop.tray.next')}>
          <SkipForward size={16} />
        </button>
        <i />
        <button onClick={() => change({ size: size - STEP })} aria-label={t('desktop.lyrics.smaller')} title={t('desktop.lyrics.smaller')}>
          <AArrowDown size={17} />
        </button>
        <button onClick={() => change({ size: size + STEP })} aria-label={t('desktop.lyrics.larger')} title={t('desktop.lyrics.larger')}>
          <AArrowUp size={17} />
        </button>
        <i />
        <button onClick={() => change({ locked: true })} aria-label={t('desktop.lyrics.lock')} title={t('desktop.lyrics.lock')}>
          <Lock size={15} />
        </button>
        <button onClick={() => change({ on: false })} aria-label={t('desktop.lyrics.close')} title={t('desktop.lyrics.close')}>
          <X size={17} />
        </button>
      </div>
      <div className="dl-area">
        <div ref={text} className="dl-text">
          <div ref={line} className={'dl-line' + (current && !current.wordTimed ? ' sung' : '')} lang={langOf(current)}>
            {current?.wordTimed ? current.words.map((w, i) => <span key={i}>{w.text}</span>) : (current?.text ?? title)}
          </div>
          {current?.romanization && <div className="dl-roman">{current.romanization}</div>}
          {below && <div className="dl-below" lang={current?.translation ? undefined : langOf(lines?.[index + 1])}>{below}</div>}
        </div>
      </div>
    </div>
  )
}

const langOf = (l: LyricLine | undefined) => (l && l.lang !== 'mixed' ? l.lang : undefined)
