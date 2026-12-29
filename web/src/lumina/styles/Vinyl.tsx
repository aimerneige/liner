import { Pause, Play, SkipBack, SkipForward, Square, VolumeX } from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { LineText } from '../components/LineText'
import { Tr } from '../components/Tr'
import { engine } from '../core/engine'
import { useFrame, useLyricScroll, useLyricState } from '../core/hooks'
import { fmtTime } from '../core/text'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { StereoMeters, VolumeDial } from './HiFi'
import { Tonearm } from './Tonearm'
import './vinyl.css'

function Record({ cover, still }: { cover?: string; still: boolean }) {
  const disc = useRef<HTMLDivElement>(null)
  const motor = useRef({ angle: 0, speed: 0 })
  useFrame(({ dt }) => {
    const m = motor.current
    const playing = !engine.audio.paused
    if (!playing && m.speed < 0.1) return
    // At 33⅓ rpm the label travels 200°/s. Let the platter coast on pause.
    m.speed += ((playing ? 200 : 0) - m.speed) * (1 - Math.exp(-dt * (playing ? 5 : 2.6)))
    m.angle = (m.angle + m.speed * dt) % 360
    if (disc.current) disc.current.style.transform = `rotate(${m.angle.toFixed(2)}deg)`
  }, !still)
  return (
    <div className="vn-platter" aria-hidden="true">
      <div className="vn-record">
        <div className="vn-grooves" />
        <div className="vn-cut" ref={disc}>
          <div className="vn-label">
            {cover && <img src={cover} alt="" draggable={false} />}
            <b>Liner</b>
            <small>33⅓ &nbsp; STEREO</small>
          </div>
        </div>
        <div className="vn-spindle" />
      </div>
    </div>
  )
}

function Turntable({ cover, still }: { cover?: string; still: boolean }) {
  const t = useT()
  const playing = usePlayer((s) => s.playing)
  const muted = usePlayer((s) => !s.volume)
  const player = usePlayer.getState()
  const volume = useRef(0.9)
  const keys = [
    [t('player.bar.prev'), SkipBack, player.prev],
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
    <div className="vn-deck" data-playing={playing}>
      <div className="vn-plinth">
        <Record cover={cover} still={still} />
        <div className="vn-speed" aria-hidden="true"><i />33⅓ <small>RPM</small></div>
        <Tonearm still={still} />
      </div>
      <div className="vn-panel">
        <div className="vn-brand">
          <b>Liner</b>
          LT-33 &nbsp; DIRECT DRIVE
        </div>
        <div className="vn-keys">
          {keys.map(([name, Icon, action], i) => (
            <button key={i} type="button" title={name} aria-label={name} onClick={action}><Icon /></button>
          ))}
        </div>
        <StereoMeters still={still} />
        <button
          className="vn-mute"
          aria-pressed={muted}
          aria-label={t('player.bar.mute')}
          title={t('player.bar.mute')}
          onClick={() => {
            const current = usePlayer.getState().volume
            if (current) volume.current = current
            player.setVolume(current ? 0 : volume.current)
          }}
        >
          <VolumeX />
        </button>
        <VolumeDial />
      </div>
    </div>
  )
}

function Progress() {
  const t = useT()
  const duration = usePlayer((s) => s.duration)
  const elapsed = useRef<HTMLSpanElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  useFrame(() => {
    const time = engine.mediaTime
    const label = fmtTime(time)
    if (elapsed.current && elapsed.current.textContent !== label) elapsed.current.textContent = label
    const bar = slider.current
    if (bar && duration && Math.abs(bar.valueAsNumber - time) >= 0.05) bar.valueAsNumber = time
  })
  return (
    <div className="vn-progress">
      <span ref={elapsed}>0:00</span>
      <input
        ref={slider}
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
      <span>{fmtTime(duration)}</span>
    </div>
  )
}

function Insert({ track, lyrics, settings }: StyleProps) {
  const t = useT()
  const number = usePlayer((s) => s.queue[s.index]?.track || s.index + 1)
  const { index } = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const { viewRef, listRef, y } = useLyricScroll(lines, index, index <= 0 ? 0.12 : 0.36, settings)
  return (
    <section className="vn-insert" aria-label={t('lyrics.lumina.settings.lyricsDisplay')}>
      <div className="vn-sheet">
        <div className="vn-heading">
          <div className="vn-info">
            <div className="vn-catalog">
              <b>SIDE A</b>TRACK {String(number).padStart(2, '0')}
            </div>
            <div className="vn-title" title={track.title}>{track.title}</div>
            {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
            <div className="vn-artist" title={track.artist}>{track.artist}</div>
          </div>
          {track.cover && <div className="vn-photo"><img src={track.cover} alt="" /></div>}
        </div>
        <div className="vn-scroll" ref={viewRef}>
          {!lines.length ? (
            <NoLyrics track={track} hint={t('lyrics.lumina.vinyl.noLyricsHint')} />
          ) : (
            <div className="vn-list" ref={listRef} style={{ transform: `translateY(${-y}px)` }}>
              {lines.map((line, i) => (
                <div
                  key={line.id}
                  data-line={i}
                  className="vn-line"
                  aria-current={i === index}
                  onClick={() => seekToLine(line)}
                >
                  <span className="vn-no" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <LineText sync={i === index} className="vn-main" words={line.words} text={line.text} pangu={settings.pangu} />
                    {settings.showRoman && line.romanization && <div className="vn-roman lyr-roman">{line.romanization}</div>}
                    {settings.showTranslation && line.translation && <Tr className="vn-tr">{line.translation}</Tr>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="vn-colophon">
          <span title={track.album}>{track.album}</span>
          <b>STEREO</b>
        </div>
        <Progress />
      </div>
    </section>
  )
}

export default function VinylStyle(props: StyleProps) {
  return (
    <div className="st-vinyl">
      <div className="vn-layout">
        <Turntable cover={props.track.cover} still={!props.settings.intensity} />
        <Insert {...props} />
      </div>
    </div>
  )
}
