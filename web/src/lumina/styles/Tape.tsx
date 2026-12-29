import { CassetteTape, FastForward, Pause, Play, Repeat, Repeat1, Rewind, Shuffle, SkipBack, SkipForward, Square, VolumeX, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { plainPlayback } from '../../audio/ios'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { LineText } from '../components/LineText'
import { Tr } from '../components/Tr'
import { engine } from '../core/engine'
import { useFrame, useLyricScroll, useLyricState } from '../core/hooks'
import { useStore } from '../core/store'
import { Cassette } from './Cassette'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useStereoLevels, VolumeDial } from './HiFi'
import { recordTape, type Tape } from './tapeGeometry'
import './tape.css'

const SEGMENTS = 24

function LevelMeters({ still }: { still: boolean }) {
  const rows = useRef<HTMLDivElement>(null)
  const state = useRef([0, 1].map(() => ({ level: 0, peak: 0, held: 0, lit: -1, mark: -1 })))
  useStereoLevels(still, (levels, dt) => {
    state.current.forEach((m, i) => {
      m.level += (levels[i] - m.level) * (1 - Math.exp(-dt * (levels[i] > m.level ? 30 : 9)))
      m.held += dt
      if (m.level >= m.peak) {
        m.peak = m.level
        m.held = 0
      } else if (m.held > 0.9) m.peak = Math.max(m.level, m.peak - dt * 0.5)
      const lit = Math.round(m.level * SEGMENTS)
      const mark = Math.round(m.peak * SEGMENTS)
      const row = rows.current?.children[i]
      if (!row || (lit === m.lit && mark === m.mark)) return
      m.lit = lit
      m.mark = mark
      const bar = row.querySelector<HTMLElement>('.tp-lit')!
      // whole segments only: the lit row, and the held peak beyond it
      const at = (n: number) => `${(n / SEGMENTS) * 100}%`
      bar.style.clipPath = `polygon(0 0, ${at(lit)} 0, ${at(lit)} 100%, 0 100%, 0 0, ${at(mark - 1)} 0, ${at(mark)} 0, ${at(mark)} 100%, ${at(mark - 1)} 100%, ${at(mark - 1)} 0)`
      bar.style.visibility = mark ? 'visible' : 'hidden'
    })
  })
  return (
    <div className="tp-levels" ref={rows}>
      {['L', 'R'].map((channel) => (
        <div key={channel} className="tp-level">
          <b>{channel}</b>
          <div><i className="tp-lit" /></div>
        </div>
      ))}
      <div className="tp-db">
        {['−20', '−10', '−5', '−3', '0', '+3', '+6'].map((db) => <span key={db}>{db}</span>)}
      </div>
    </div>
  )
}

/** One drum of the counter. It turns the short way round, so 9 rolls on to 0. */
function Digit({ value }: { value: number }) {
  const turned = useRef(value)
  turned.current += ((((value - turned.current) % 10) + 15) % 10) - 5
  return (
    <span className="tp-digit">
      <i style={{ transform: `translateZ(-1.539em) rotateX(${turned.current * 36}deg)` }}>
        {Array.from({ length: 10 }, (_, n) => (
          <b key={n} style={{ transform: `rotateX(${n * -36}deg) translateZ(1.539em)` }}>{n}</b>
        ))}
      </i>
    </span>
  )
}

function Counter() {
  const [elapsed, setElapsed] = useState(() => Math.floor(engine.mediaTime))
  useFrame(() => {
    const second = Math.floor(engine.mediaTime)
    if (second !== elapsed) setElapsed(second)
  })
  const digits = String(Math.floor(elapsed / 60)).padStart(2, '0') + String(elapsed % 60).padStart(2, '0')
  return (
    <div className="tp-counter" aria-hidden="true" data-seconds={elapsed}>
      <div>{Array.from(digits, (d, i) => <Digit key={i - digits.length} value={Number(d)} />)}</div>
      <small>MIN &nbsp; SEC</small>
    </div>
  )
}

function Seek() {
  const t = useT()
  const duration = usePlayer((s) => s.duration)
  const slider = useRef<HTMLInputElement>(null)
  useFrame(() => {
    const bar = slider.current
    if (bar && duration && Math.abs(bar.valueAsNumber - engine.mediaTime) >= 0.05) bar.valueAsNumber = engine.mediaTime
  })
  return (
    <input
      ref={slider}
      className="tp-seek"
      type="range"
      aria-label={t('player.bar.progress')}
      min={0}
      max={duration || 1}
      step={0.01}
      disabled={!duration}
      defaultValue={0}
      onChange={(e) => engine.seek(e.currentTarget.valueAsNumber)}
      onPointerUp={(e) => e.currentTarget.blur()}
    />
  )
}

/** Rewind and fast forward: a press skips five seconds, holding the key winds the tape. */
function WindKey({ name, icon: Icon, direction }: { name: string; icon: LucideIcon; direction: 1 | -1 }) {
  const hold = useRef<{ since: number; sent: number; time: number } | null>(null)
  const wound = useRef(false)
  const [down, setDown] = useState(false)
  useFrame(({ now, dt }) => {
    const h = hold.current
    if (!h || now - h.since < 350) return
    wound.current = true
    h.time = Math.max(0, Math.min(engine.audio.duration || 0, h.time + direction * dt * 24))
    // a few times a second, as each seek may ask the server for more
    if (now - h.sent < 120) return
    h.sent = now
    engine.seek(h.time)
  }, down)
  const release = () => {
    hold.current = null
    setDown(false)
  }
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        hold.current = { since: performance.now(), sent: 0, time: engine.mediaTime }
        wound.current = false
        setDown(true)
      }}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // the click that ends a hold; one from the keyboard has no detail
        if (wound.current && e.detail) return
        engine.seek(engine.mediaTime + direction * 5)
      }}
    >
      <Icon />
    </button>
  )
}

function Deck({ track, tape, tapeId, song, still }: { track: StyleProps['track']; tape: Tape; tapeId: string; song: number; still: boolean }) {
  const t = useT()
  const playing = usePlayer((s) => s.playing)
  const muted = usePlayer((s) => !s.volume)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  const tapeSound = useStore((s) => s.settings.tapeSound)
  const player = usePlayer.getState()
  const volume = useRef(0.9)
  const [open, setOpen] = useState(false)
  const [started, setStarted] = useState(false)
  useFrame(() => {
    if (engine.mediaTime > 0 !== started) setStarted(!started)
  })
  const reverse = song >= tape.turn
  const eject = t(open ? 'lyrics.lumina.tape.close' : 'lyrics.lumina.tape.open')

  // Playback from a keyboard or headset also shuts the door.
  useEffect(() => {
    if (playing) setOpen(false)
  }, [playing])

  const key = (name: string, Icon: LucideIcon, action: () => void, pressed?: boolean, className?: string) => (
    <button type="button" className={className} title={name} aria-label={name} aria-pressed={pressed} onClick={action}><Icon /></button>
  )
  return (
    <div className="tp-deck" data-playing={playing}>
      <div className="tp-well" data-open={open}>
        <div className="tp-chassis" aria-hidden="true"><i /><i /><b /></div>
        <div className="tp-door">
          <Cassette id={tapeId} tape={tape} song={song} title={track.album || track.title} artist={track.artist} still={still} />
          <div className="tp-window" />
        </div>
      </div>
      <div className="tp-screen">
        <LevelMeters still={still} />
        <Seek />
      </div>
      <div className="tp-middle">
        <div className="tp-status">
          <Counter />
          <div className="tp-direction" aria-hidden="true" data-side={reverse ? 'B' : 'A'}>
            <Play className="tp-back" data-on={reverse} />
            <Play data-on={!reverse} />
          </div>
        </div>
        <div className="tp-switches">
          {key(t('player.bar.shuffle'), Shuffle, player.toggleShuffle, shuffle)}
          {key(t('player.bar.repeat'), repeat === 'one' ? Repeat1 : Repeat, player.cycleRepeat, repeat !== 'off')}
          {key(t('player.bar.mute'), VolumeX, () => {
            const current = usePlayer.getState().volume
            if (current) volume.current = current
            player.setVolume(current ? 0 : volume.current)
          }, muted)}
          {!plainPlayback && key(t('lyrics.lumina.tape.sound'), CassetteTape, () => useStore.getState().setSetting('tapeSound', !tapeSound), tapeSound)}
        </div>
        <VolumeDial />
      </div>
      <div className="tp-brand" aria-hidden="true">
        <b>Liner</b>
        <span>LK-70 &nbsp; STEREO CASSETTE DECK</span>
        <span>AUTO REVERSE</span>
      </div>
      <div className="tp-keys">
        <button
          type="button"
          title={eject}
          aria-label={eject}
          aria-expanded={open}
          onClick={() => {
            if (!open) engine.pause()
            setOpen(!open)
          }}
        >
          <svg viewBox="0 0 20 20"><path d="M2 12L10 3 18 12ZM2 14H18V17H2Z" /></svg>
        </button>
        {key(t('player.bar.prev'), SkipBack, player.prev)}
        <WindKey name={t('lyrics.lumina.tape.rewind')} icon={Rewind} direction={-1} />
        {key(t('common.actions.play'), Play, () => { if (!usePlayer.getState().playing) player.toggle() }, playing, 'tp-play')}
        <WindKey name={t('lyrics.lumina.tape.wind')} icon={FastForward} direction={1} />
        {key(t('player.bar.next'), SkipForward, () => player.next())}
        {key(t('lyrics.lumina.cd.stop'), Square, () => {
          engine.pause()
          engine.seek(0)
        })}
        {key(t('common.actions.pause'), Pause, player.toggle, !playing && started)}
      </div>
    </div>
  )
}

/** The cassettes on top of the deck: this album's case, over two blank ones. */
function Cases({ track, tape }: { track: StyleProps['track']; tape: Tape }) {
  return (
    <div className="tp-cases" aria-hidden="true">
      <div className="tp-case tp-album">
        {track.cover && <img src={track.cover} alt="" />}
        <b>{track.album || track.title}</b>
        <span>{track.artist}</span>
        <em>C-{tape.minutes}</em>
      </div>
      <div className="tp-case"><b>Liner</b><span>LN-90 &nbsp; HIGH BIAS</span><em>90</em></div>
      <div className="tp-case"><b>Liner</b><span>LN-60 &nbsp; NORMAL BIAS</span><em>60</em></div>
      <div className="tp-pencil" />
    </div>
  )
}

// The lines sung last keep the highlighter on them; those further up are out of sight.
const MARKED = 12

function InlayCard({ track, lyrics, settings, side, minutes }: StyleProps & { side: string; minutes: number }) {
  const t = useT()
  const number = usePlayer((s) => s.queue[s.index]?.track || s.index + 1)
  const { index } = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const { viewRef, listRef, y } = useLyricScroll(lines, index, index <= 0 ? 0.08 : 0.36, settings)
  return (
    <section className="tp-inlay" aria-label={t('lyrics.lumina.settings.lyricsDisplay')}>
      <i className="tp-masking" aria-hidden="true" />
      <div className="tp-spine" aria-hidden="true">
        <b>{side}</b>
        <span>{track.album || track.title}</span>
        <em>C-{minutes}</em>
      </div>
      <div className="tp-card">
        <div className="tp-heading">
          {track.cover && <img src={track.cover} alt="" />}
          <div className="tp-info">
            <div className="tp-track"><b>SIDE {side}</b>TRACK {String(number).padStart(2, '0')}</div>
            <div className="tp-title" title={track.title}>{track.title}</div>
            {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
            <div className="tp-artist" title={track.artist}>{track.artist}</div>
          </div>
        </div>
        <div className="tp-stripes" />
        <div className="tp-scroll" ref={viewRef}>
          {!lines.length ? (
            <NoLyrics track={track} hint={t('lyrics.lumina.tape.noLyricsHint')} />
          ) : (
            <div className="tp-list" ref={listRef} style={{ transform: `translateY(${-y}px)` }}>
              {lines.map((line, i) => (
                <div
                  key={line.id}
                  data-line={i}
                  className="tp-line"
                  aria-current={i === index}
                  data-sung={i < index && i >= index - MARKED ? '' : undefined}
                  data-swipe={line.wordTimed ? undefined : ''}
                  style={line.wordTimed ? undefined : ({ '--n': line.words.length } as CSSProperties)}
                  onClick={() => seekToLine(line)}
                >
                  <LineText sync={i === index} className="tp-main" words={line.words} text={line.text} pangu={settings.pangu} />
                  {settings.showRoman && line.romanization && <div className="tp-roman lyr-roman">{line.romanization}</div>}
                  {settings.showTranslation && line.translation && <Tr className="tp-tr">{line.translation}</Tr>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="tp-foot">
          <span title={track.album}>{track.album}</span>
          <b>TYPE II &nbsp; CrO₂</b>
        </div>
      </div>
      <i className="tp-marker" aria-hidden="true" />
    </section>
  )
}

export default function TapeStyle(props: StyleProps) {
  const { track, palette, settings } = props
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const current = queue[index]
  // one cassette for each disc of the album, in the order it plays
  const { tape, song } = useMemo(() => {
    const songs = queue.filter((s) => s.discNumber === current?.discNumber)
    return { tape: recordTape(songs.map((s) => s.duration)), song: Math.max(0, songs.indexOf(current)) }
  }, [queue, current])
  const side = song >= tape.turn ? 'B' : 'A'
  return (
    <div className="st-tape" style={{ '--c1': palette.vibrant, '--c2': palette.muted } as CSSProperties}>
      <div className="tp-layout">
        <div className="tp-shelf">
          <Cases track={track} tape={tape} />
          <Deck track={track} tape={tape} tapeId={`${current?.albumId}/${current?.discNumber}`} song={song} still={!settings.intensity} />
        </div>
        <InlayCard {...props} side={side} minutes={tape.minutes} />
      </div>
    </div>
  )
}
