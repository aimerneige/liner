import { BookOpen, FastForward, Pause, Play, Repeat, Repeat1, Rewind, Shuffle, SkipBack, SkipForward, Square } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { sized } from '../../api/client'
import { Cover } from '../../components/Cover'
import { Disc } from '../../components/Disc'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { LineText } from '../components/LineText'
import { engine } from '../core/engine'
import { clamp01, useFrame, useLyricScroll, useLyricState } from '../core/hooks'
import { fmtTime } from '../core/text'
import { seekToLine, type StyleProps } from './common'
import { SpectrumUnit, StereoMeters } from './CDMeters'
import './cd.css'

function Amplifier({ still }: { still: boolean }) {
  const t = useT()
  const volume = usePlayer((s) => s.volume)
  const setVolume = usePlayer((s) => s.setVolume)
  const unmute = useRef(0.9)
  const dial = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left - r.width / 2
    const y = e.clientY - r.top - r.height / 2
    if (Math.hypot(x, y) < r.width * 0.12) return
    const angle = (Math.atan2(x, -y) * 180) / Math.PI
    if (Math.abs(angle) <= 155) setVolume(Math.round(clamp01((angle + 135) / 270) * 100) / 100)
  }

  return (
    <div className="hf-unit hf-amp">
      <div className="hf-amp-left">
        <strong>LA-80</strong>
        <span>
          INTEGRATED
          <br />
          AMPLIFIER
        </span>
        <button
          className="hf-mute"
          aria-label={t('player.bar.mute')}
          title={t('player.bar.mute')}
          aria-pressed={!volume}
          onClick={() => {
            if (volume) unmute.current = volume
            setVolume(volume ? 0 : unmute.current)
          }}
        >
          <i />
          MUTING
        </button>
      </div>
      <StereoMeters still={still} />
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
    </div>
  )
}

const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg']
function Digits({ value }: { value: string }) {
  return (
    <span className="hf-digits" aria-label={value}>
      {Array.from(value, (c, i) =>
        c === ':' ? (
          <i className="hf-colon" key={i} />
        ) : (
          <span key={i}>
            {Array.from('abcdefg', (seg) => (
              <i key={seg} className={segments[+c]?.includes(seg) ? 'lit' : ''} />
            ))}
          </span>
        ),
      )}
    </span>
  )
}

function Display({ number, playing, open }: { number: string; playing: boolean; open: boolean }) {
  const t = useT()
  const duration = usePlayer((s) => s.duration)
  const [elapsed, setElapsed] = useState(0)
  const slider = useRef<HTMLInputElement>(null)
  const previous = useRef(-1)
  useFrame(() => {
    const time = engine.mediaTime
    if (Math.floor(time) !== elapsed) setElapsed(Math.floor(time))
    const bar = slider.current
    if (!bar || !duration) return
    const position = Math.round(1000 * clamp01(time / duration))
    if (position === previous.current && Math.abs(bar.valueAsNumber - time) < 0.1) return
    previous.current = position
    bar.valueAsNumber = time
    bar.style.setProperty('--position', `${position / 10}%`)
  })

  return (
    <div className="hf-display hf-glass">
      <div>
        <small>TRACK</small>
        <Digits value={number} />
      </div>
      {open ? (
        <b>OPEN</b>
      ) : (
        <>
          {playing ? <Play /> : elapsed ? <Pause /> : <Square />}
          <Digits value={fmtTime(elapsed).padStart(5, '0')} />
        </>
      )}
      <input
        ref={slider}
        aria-label={t('player.bar.progress')}
        type="range"
        min={0}
        step={0.01}
        max={duration || 1}
        defaultValue={0}
        disabled={!duration || open}
        onPointerUp={(e) => e.currentTarget.blur()}
        onChange={(e) => engine.seek(e.currentTarget.valueAsNumber)}
      />
    </div>
  )
}

function CDUnit({ number, art }: { number: string; art?: string }) {
  const t = useT()
  const playing = usePlayer((s) => s.playing)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  const player = usePlayer.getState()
  const [open, setOpen] = useState(false)
  const eject = open ? t('lyrics.lumina.cd.close') : t('lyrics.lumina.cd.open')

  // Also retract the tray on playback from a keyboard or headset.
  useEffect(() => {
    if (playing) setOpen(false)
  }, [playing])

  const transport = [
    [t('player.bar.prev'), SkipBack, player.prev],
    [t('lyrics.lumina.cd.back'), Rewind, () => engine.seek(engine.mediaTime - 5)],
    [t('lyrics.lumina.cd.forward'), FastForward, () => engine.seek(engine.mediaTime + 5)],
    [t('player.bar.next'), SkipForward, () => player.next()],
    [
      t('lyrics.lumina.cd.stop'),
      Square,
      () => {
        engine.pause()
        engine.seek(0)
      },
    ],
    [playing ? t('common.actions.pause') : t('common.actions.play'), playing ? Pause : Play, player.toggle],
  ] as const

  return (
    <div className="hf-unit hf-player">
      <div className="hf-slot" data-open={open}>
        <div className="hf-tray">
          <Disc size="88%" art={art} />
        </div>
        <div className="hf-drawer">
          <span>
            COMPACT<b>disc</b>DIGITAL AUDIO
          </span>
        </div>
      </div>
      <button
        className="hf-eject hf-key"
        title={eject}
        aria-label={eject}
        aria-expanded={open}
        onClick={() => {
          if (!open) engine.pause()
          setOpen(!open)
        }}
      >
        <svg viewBox="0 0 20 20">
          <path d="M2 12L10 3 18 12ZM2 14H18V17H2Z" />
        </svg>
      </button>
      <Display number={number} playing={playing} open={open} />
      <div className="hf-deck-label">
        <b>LC-80</b> COMPACT DISC PLAYER
      </div>
      <div className="hf-options">
        <button
          className="hf-key"
          disabled={open}
          aria-pressed={shuffle}
          title={t('player.bar.shuffle')}
          aria-label={t('player.bar.shuffle')}
          onClick={player.toggleShuffle}
        >
          <Shuffle />
        </button>
        <button
          className="hf-key"
          disabled={open}
          aria-pressed={repeat !== 'off'}
          title={t('player.bar.repeat')}
          aria-label={t('player.bar.repeat')}
          onClick={player.cycleRepeat}
        >
          {repeat === 'one' ? <Repeat1 /> : <Repeat />}
        </button>
      </div>
      <div className="hf-transport">
        {transport.map(([label, Icon, action], i) => (
          <button
            key={i}
            className="hf-key"
            title={label}
            aria-label={label}
            onClick={action}
            disabled={open && i < transport.length - 1}
          >
            <Icon />
          </button>
        ))}
      </div>
    </div>
  )
}

function LyricMonitor({ track, lyrics, settings, album, onOpenBooklet, number }: StyleProps & { number: string }) {
  const t = useT()
  const lines = lyrics?.lines ?? []
  const { index } = useLyricState(lyrics)
  const { viewRef, listRef, y } = useLyricScroll(lines, index, 0.38)
  const duration = usePlayer((s) => s.duration)
  const kind = usePlayer((s) => s.lyricsPayload?.kind ?? s.queue[s.index]?.kind)
  const loading = usePlayer((s) => s.lyricsStatus === 'loading')
  const playing = usePlayer((s) => s.playing)
  return (
    <section className="hf-monitor" aria-label={t('lyrics.lumina.settings.lyricsDisplay')}>
      <div className="hf-unit hf-panel">
        <div className="hf-vfd">
          <header>
            <div className="hf-track">
              <small>TRACK</small>
              <b>{number}</b>
            </div>
            <div className="hf-info">
              <h2 title={track.title}>{track.title}</h2>
              <span title={track.artist}>{track.artist}</span>
            </div>
            {playing ? <Play /> : <Pause />}
          </header>
          {lines.length ? (
            <div className="hf-lyrics" ref={viewRef}>
              <div className="hf-lines" ref={listRef} style={{ transform: `translateY(${-Math.max(0, y)}px)` }}>
                {lines.map((line, i) => (
                  <button
                    key={line.id}
                    data-line={i}
                    tabIndex={i === Math.max(0, index) ? 0 : -1}
                    aria-current={index === i}
                    onClick={() => seekToLine(line)}
                  >
                    <LineText sync={i === index} words={line.words} text={line.text} pangu={settings.pangu} />
                    {settings.showRoman && line.romanization && <small>{line.romanization}</small>}
                    {settings.showTranslation && line.translation && <span className="hf-translation">{line.translation}</span>}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="hf-blank">
              <div className="hf-disc-icon" aria-hidden="true" />
              <span>
                {loading
                  ? t('player.nowPlaying.loadingLyrics')
                  : kind
                    ? t(`lyrics.lumina.stage.${kind}`)
                    : t('lyrics.lumina.stage.noLyrics')}
              </span>
            </div>
          )}
          <footer>
            <span>{track.album}</span>
            <time>{fmtTime(duration)}</time>
          </footer>
        </div>
        <div className="hf-panel-strip">
          <b>Liner</b>
          <span>LD-80 &nbsp; DOT MATRIX DISPLAY</span>
          {album && onOpenBooklet && (
            <button
              className="hf-key hf-booklet"
              onClick={onOpenBooklet}
              title={t('lyrics.lumina.controls.viewBooklet')}
              aria-label={t('player.booklet.openBooklet')}
            >
              <BookOpen /> BOOKLET
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

export default function CDStyle(props: StyleProps) {
  const { track, settings, album } = props
  const t = useT()
  const song = usePlayer((s) => s.queue[s.index])
  const index = usePlayer((s) => s.index)
  const number = String(song?.track || index + 1).padStart(2, '0')
  const label = album?.discs.find((disc) => disc.no === (song?.discNumber || 1))?.artUrl ?? album?.discUrl
  const art = sized(label, 400) ?? track.cover
  return (
    <div className="st-cd">
      <div className="hf-scene">
        <div className="hf-rack">
          <div className="hf-top">
            <Link
              className="hf-case"
              title={t('library.album.albumPage')}
              to={`/album/${song?.albumId}`}
              onClick={() => usePlayer.getState().setNowPlaying(false)}
            >
              <Cover src={track.cover} alt={track.album} fallback={track.album || track.title} />
            </Link>
          </div>
          <SpectrumUnit settings={settings} />
          <Amplifier still={!settings.intensity} />
          <CDUnit number={number} art={art} />
        </div>
        <LyricMonitor {...props} number={number} />
      </div>
    </div>
  )
}
