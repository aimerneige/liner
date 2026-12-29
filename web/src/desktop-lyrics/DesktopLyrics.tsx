import { AArrowDown, AArrowUp, Lock, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { STORAGE_KEY, useI18nStore, useT, type Locale } from '../i18n'
import { client, type ClientSettings } from '../lib/desktop'
import { LYRICS_CHANNEL, type LyricsMessage } from '../lib/lyricsFeed'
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

  useEffect(() => {
    const channel = new BroadcastChannel(LYRICS_CHANNEL)
    channel.addEventListener('message', (e: MessageEvent<LyricsMessage>) => {
      const m = e.data
      if (m.type === 'song') setSong(m)
      if (m.type === 'clock') {
        clock.current = m
        setPlaying(m.playing)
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
  useEffect(() => {
    let raf = 0
    const paint = () => {
      const now = timeOf(clock.current)
      setIndex(lines ? findLineIndex(lines, now) : -1)
      const words = line.current?.children
      if (current?.wordTimed && words) current.words.forEach((w, i) => (words[i] as HTMLElement | undefined)?.style.setProperty('--sung', `${wordProgress(w, now) * 100}%`))
      raf = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(raf)
  }, [lines, current])

  const title = song?.song ? [song.song.title, song.song.artist].filter(Boolean).join(' – ') : 'Liner'
  const below = current ? (current.translation ?? lines?.[index + 1]?.text) : song?.none ? t('desktop.lyrics.none') : lines?.[0]?.text
  const size = settings?.lyrics.size ?? 34
  const locked = !!settings?.lyrics.locked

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
      <Fitted key={current ? `l${current.id}` : 'title'} className="dl-line" size={size} text={current?.text ?? title} lang={langOf(current)}>
        <div ref={line} className={current && !current.wordTimed ? 'sung' : ''}>
          {current?.wordTimed ? current.words.map((w, i) => <span key={i}>{w.text}</span>) : (current?.text ?? title)}
        </div>
      </Fitted>
      {current?.romanization && (
        <Fitted className="dl-below" size={size * 0.4} text={current.romanization}>
          <div>{current.romanization}</div>
        </Fitted>
      )}
      <Fitted className="dl-below" size={size * 0.56} text={below ?? ''} lang={current?.translation ? undefined : langOf(lines?.[index + 1])}>
        <div>{below}</div>
      </Fitted>
    </div>
  )
}

const langOf = (l: LyricLine | undefined) => (l && l.lang !== 'mixed' ? l.lang : undefined)

/** One line of text, made smaller when it is too long for the window. */
function Fitted({ className, size, text, lang, children }: { className: string; size: number; text: string; lang?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!
    const fit = () => {
      el.style.fontSize = `${size}px`
      const wide = (el.firstElementChild as HTMLElement).offsetWidth
      if (wide > el.clientWidth) el.style.fontSize = `${Math.max(size * 0.4, (size * el.clientWidth) / wide)}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [size, text])
  return (
    <div ref={box} className={className} lang={lang}>
      {children}
    </div>
  )
}
