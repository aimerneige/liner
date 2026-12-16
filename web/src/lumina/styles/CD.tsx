import { FastForward, Pause, Play, Repeat, Repeat1, Rewind, Shuffle, SkipBack, SkipForward, Square } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { printedCover, sized, type AlbumDetail } from '../../api/client'
import { Cover } from '../../components/Cover'
import { Disc } from '../../components/Disc'
import { CaseInspector } from '../../components/CaseInspector'
import { JewelCase } from '../../components/JewelCase'
import { caseArt } from '../../packaging/caseArt'
import { packAlbum } from '../../packaging/liner'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { CDDisplay } from './CDDisplay'
import { engine } from '../core/engine'
import { clamp01, useFrame } from '../core/hooks'
import { fmtTime } from '../core/text'
import type { StyleProps } from './common'
import { SpectrumUnit, StereoMeters } from './CDMeters'
import { fitCanvas, segments } from './segment'
import { fitGrid, icons, loadFont, matrix, type Font } from './vfd'
import { useStore } from '../core/store'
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

// The deck's own VFD: TRACK, the counter and the progress row share one
// fixed dot grid with the LD-80 monitor, its glyphs and its drive levels.
function Display({ number, playing, open }: { number: string; playing: boolean; open: boolean }) {
  const t = useT()
  const duration = usePlayer((s) => s.duration)
  const view = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const paint = useRef<(time: number) => void>(undefined)
  const [font, setFont] = useState<Font>()
  const [failed, setFailed] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const tubes = useStore((s) => s.settings.cdDisplay === 'segment')

  useEffect(() => {
    let mounted = true
    loadFont().then(
      (loaded) => mounted && setFont(() => loaded),
      () => mounted && setFailed(true),
    )
    return () => {
      mounted = false
    }
  }, [])

  useLayoutEffect(() => {
    const box = view.current!
    const el = canvas.current!
    const bar = slider.current!
    if (tubes) return
    const ctx = el.getContext('2d')
    if (!ctx) setFailed(true)
    if (!ctx || !font) return
    const counter = (time: number) => fmtTime(time).padStart(5, '0')
    // TRACK 01 ▶ 00:00 in double-size glyphs above the progress row. A narrow
    // deck drops the legend, then halves the glyphs, rather than cropping.
    const tiers = [
      { zoom: 2, legend: true },
      { zoom: 2, legend: false },
      { zoom: 1, legend: true },
      { zoom: 1, legend: false },
    ].map(({ zoom, legend }) => {
      const cell = 6 * zoom
      const gap = 2 * zoom
      const lead = legend ? 30 + 2 * zoom : 0
      return { zoom, legend, lead, gap, width: lead + number.length * cell + 2 * gap + 7 + 2 * gap + 5 * cell, height: 10 * zoom + 2 }
    })
    let tier = tiers[0]
    let grid: ReturnType<typeof fitGrid> | undefined
    let glass: ReturnType<typeof matrix> | undefined
    let shown = ''
    const draw = (time: number, force = false) => {
      if (!grid || !glass) return
      const { cols, rows } = grid
      const { zoom, legend, lead, gap, width, height } = tier
      const cell = 6 * zoom
      const clock = counter(time)
      const span = Math.min(cols - 4, Math.max(width, Math.round(cols * 0.87)))
      const start = Math.floor((cols - span) / 2)
      const done = duration && !open ? Math.round(span * clamp01(time / duration)) : 0
      const key = [clock, done, playing, open, number].join('/')
      if (!force && key === shown) return
      shown = key
      const m = glass
      // Ascii ink occupies glyph rows 2 to 9, so centre that band, not the cell.
      const top = Math.floor((rows - height) / 2) - 2 * zoom
      const middle = top + 6 * zoom
      const y = top + 12 * zoom + 1
      const left = Math.floor((cols - width) / 2)
      m.frame(() => {
        if (legend) m.label('TRACK', left, middle - 6, 30, 3)
        m.label(number, left + lead, top, number.length * cell, 5, zoom)
        const x = left + lead + number.length * cell + 2 * gap
        if (open) m.label('OPEN', x, top, 4 * cell + 7 + 2 * gap, 5, zoom)
        else {
          m.icon(playing ? icons.play : time ? icons.pause : icons.stop, x, middle - 3)
          m.label(clock, x + 7 + 2 * gap, top, 5 * cell, 5, zoom)
        }
        for (let dx = 0; dx < span; dx++) m.dot(start + dx, y, dx < done ? 4 : 1)
        if (done) m.dot(start + done - 1, y, 5)
      })
      // Lay the transparent range input over exactly the dotted progress row.
      const offset = (box.clientWidth - el.clientWidth) / 2
      const above = (box.clientHeight - el.clientHeight) / 2
      bar.style.left = offset + start * grid.scale + 'px'
      bar.style.width = span * grid.scale + 'px'
      bar.style.top = above + (y + 0.5) * grid.scale + 'px'
    }
    const layout = () => {
      const dpr = window.devicePixelRatio
      const room = (n: number, pitch: number) => Math.floor((n * dpr) / pitch)
      const fits = (t: (typeof tiers)[number], pitch: number, pad: number) =>
        t.width + pad <= room(box.clientWidth, pitch) && t.height + 2 <= room(box.clientHeight, pitch)
      // At each glyph size, solid 3 px dots before 2 px specks; the legend
      // goes before either.
      const zooms = [2, 1].map((zoom) => tiers.filter((t) => t.zoom === zoom))
      tier =
        zooms.flatMap((group) => [...group.filter((t) => fits(t, 3, 8)), ...group.filter((t) => fits(t, 2, 4))])[0] ?? tiers.at(-1)!
      el.dataset.zoom = String(tier.zoom * (tier.legend ? 1 : -1))
      const next = fitGrid(box, el, tier.width + 8, tier.height + 2)
      if (next.key !== grid?.key) {
        grid = next
        glass = matrix(ctx, next.pitch, next.cols, next.rows, font)
      }
      draw(engine.mediaTime, true)
    }
    paint.current = draw
    layout()
    const observer = new ResizeObserver(layout)
    observer.observe(box)
    return () => {
      paint.current = undefined
      observer.disconnect()
    }
  }, [font, number, playing, open, duration, tubes])

  // Segment tube: TRACK, MIN and SEC legends over fixed seven-segment digits,
  // ▶ and ❚❚ annunciators, and a 30-segment progress bar.
  useLayoutEffect(() => {
    if (!tubes) return
    const box = view.current!
    const el = canvas.current!
    const bar = slider.current!
    const ctx = el.getContext('2d')
    if (!ctx) return
    let size: ReturnType<typeof fitCanvas> | undefined
    let shown = ''
    const steps = 30
    const draw = (time: number, force = false) => {
      if (!size) return
      const { width, height, dpr } = size
      const clock = fmtTime(time).padStart(5, '0').replace(':', '')
      const done = duration && !open ? Math.round(steps * clamp01(time / duration)) : 0
      // While paused mid-track the colon blinks, as on the hardware.
      const blink = !playing && time > 0 && !open && Math.floor(performance.now() / 500) % 2 === 1
      const key = [clock, done, playing, open, number, blink, time > 0].join('/')
      if (!force && key === shown) return
      shown = key
      const s = segments(ctx, width, height, dpr)
      const minutes = clock.length - 2
      // Whole device pixels throughout, so every digit is the same picture.
      const shape = (size: number) => {
        const dh = Math.round(size)
        const dw = Math.round(dh * 0.54)
        const gap = Math.round(dw * 0.32)
        const icon = Math.round(dw * 0.7)
        const colon = Math.round(dw * 0.55)
        const group = (n: number) => n * dw + (n - 1) * gap
        return { dh, dw, gap, icon, colon, group, total: group(number.length) + 2.4 * gap + icon + 2.4 * gap + group(clock.length) + colon }
      }
      let g = shape(height * 0.58)
      g = shape(g.dh * Math.min(1, (width * 0.9) / g.total))
      const { dh, dw, gap, icon, group } = g
      const top = Math.round(height * 0.22)
      const legend = height * 0.11
      const legendSize = Math.min(height * 0.13, dw * 0.62)
      let x = Math.round((width - g.total) / 2)
      s.label('TRACK', x + group(number.length) / 2, legend, legendSize)
      for (const c of number) {
        s.digit(c, x, top, dw, dh)
        x += dw + gap
      }
      x += Math.round(1.4 * gap)
      s.poly(playing && !open ? 1 : 0, [x, top + dh * 0.04, x + icon, top + dh * 0.23, x, top + dh * 0.42])
      const paused = !playing && time > 0 && !open ? 1 : 0
      s.rect(paused, x, top + dh * 0.58, icon * 0.36, dh * 0.38)
      s.rect(paused, x + icon * 0.64, top + dh * 0.58, icon * 0.36, dh * 0.38)
      x += icon + Math.round(2.4 * gap)
      s.label('MIN', x + group(minutes) / 2, legend, legendSize)
      s.label('SEC', x + group(minutes) + g.colon + gap + group(2) / 2, legend, legendSize)
      const text = open ? 'OPEn'.padStart(clock.length, ' ') : clock
      Array.from(text).forEach((c, i) => {
        if (i === minutes) {
          s.colon(x - gap / 2 + g.colon / 2, top, dh, open || blink ? 0 : 1)
          x += g.colon
        }
        s.digit(c, x, top, dw, dh)
        x += dw + gap
      })
      // Thirty equal whole-pixel cells, each with the same dark gap.
      const cell = Math.floor((width * 0.86) / steps)
      const lit = Math.max(1, Math.round(cell * 0.78))
      const span = cell * steps - (cell - lit)
      const start = Math.round((width - span) / 2)
      const y = Math.round(height * 0.87)
      const h = Math.max(2, Math.round(height * 0.05))
      for (let i = 0; i < steps; i++) s.rect(i < done ? 1 : 0, start + i * cell, y, lit, h)
      s.flush()
      bar.style.left = start / dpr + 'px'
      bar.style.width = span / dpr + 'px'
      bar.style.top = (y + h / 2) / dpr + 'px'
    }
    const layout = () => {
      size = fitCanvas(box, el)
      draw(engine.mediaTime, true)
    }
    paint.current = draw
    layout()
    const observer = new ResizeObserver(layout)
    observer.observe(box)
    return () => {
      paint.current = undefined
      observer.disconnect()
    }
  }, [tubes, number, playing, open, duration])

  useFrame(() => {
    const time = engine.mediaTime
    if (Math.floor(time) !== elapsed) setElapsed(Math.floor(time))
    paint.current?.(time)
    const bar = slider.current
    if (bar && duration && Math.abs(bar.valueAsNumber - time) >= 0.1) bar.valueAsNumber = time
  })

  return (
    <div className="hf-display hf-glass" data-failed={failed && !tubes}>
      <div className="hf-dots" ref={view}>
        <canvas ref={canvas} key={tubes ? 'segment' : 'matrix'} data-tube={tubes || undefined} aria-hidden="true" />
        <span className="hf-readout">
          TRACK {number} · {open ? 'OPEN' : fmtTime(elapsed).padStart(5, '0')}
        </span>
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
    </div>
  )
}

function CDUnit({ number, art }: { number: string; art?: string }) {
  const t = useT()
  const playing = usePlayer((s) => s.playing)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  // the disc was put back in its case: the tray is empty until play
  const ejected = usePlayer((s) => s.ejected)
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
        <div className="hf-tray-cam">
          <div className="hf-tray-carriage">
            <div className="hf-tray">
              {!ejected && <Disc size="88%" art={art} />}
            </div>
            <div className="hf-tray-side" aria-hidden="true" />
            <div className="hf-drawer-top" aria-hidden="true" />
            <div className="hf-drawer-side" aria-hidden="true" />
            <div className="hf-drawer">
              <span>
                COMPACT<b>disc</b>DIGITAL AUDIO
              </span>
            </div>
          </div>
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

// The album's own case, closed and square to the viewer on the stand above
// the deck: its real format, printed cover, spine, OBI and slipcase. Clicking
// it opens the 360° inspector over Now Playing. Until the album has loaded, a
// plain cover stands in.
function DeckCase({ album, cover, title, discNo }: { album?: AlbumDetail; cover?: string; title: string; discNo: number }) {
  const t = useT()
  const top = useRef<HTMLButtonElement>(null)
  const [height, setHeight] = useState(0)
  const [inspect, setInspect] = useState(false)
  const discIndex = Math.max(0, album?.discs.findIndex((disc) => disc.no === discNo) ?? 0)
  const art = useMemo(() => {
    if (!album) return undefined
    const art = caseArt(packAlbum(album), discIndex)
    return { ...art, frontCover: sized(printedCover(album), 600) ?? art.frontCover }
  }, [album, discIndex])

  useLayoutEffect(() => {
    const box = top.current?.parentElement
    if (!box) return
    const measure = () => {
      const style = getComputedStyle(box)
      setHeight(Math.floor(box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const H = Math.round(height)
  const real = art && H > 0
  const label = t('packaging.caseActions.openFullscreenInspect')
  return (
    <>
      <button
        ref={top}
        type="button"
        className={'hf-case' + (real ? ' hf-case-real' : '')}
        title={label}
        aria-label={`${label} · ${album?.name ?? title}`}
        disabled={!album}
        onClick={() => setInspect(true)}
        style={real ? { width: (H * art.widthMm) / art.heightMm } : undefined}
      >
        {real ? (
          <JewelCase height={H} view="front" art={art} title={album!.name} discIndex={discIndex} playing={false} hiddenDisc={discIndex} />
        ) : (
          <Cover src={cover} alt={title} fallback={title} />
        )}
      </button>
      {inspect && album && <CaseInspector album={album} initialDiscNo={discNo} overNowPlaying lookFrom="nowplaying" onClose={() => setInspect(false)} />}
    </>
  )
}

function LyricMonitor({ track, lyrics, settings, number }: StyleProps & { number: string }) {
  const t = useT()
  const duration = usePlayer((s) => s.duration)
  const kind = usePlayer((s) => s.lyricsPayload?.kind ?? s.queue[s.index]?.kind)
  const loading = usePlayer((s) => s.lyricsStatus === 'loading')
  const playing = usePlayer((s) => s.playing)
  return (
    <section className="hf-monitor" aria-label={t('lyrics.lumina.settings.lyricsDisplay')}>
      <div className="hf-unit hf-panel">
        <CDDisplay
          track={track}
          lyrics={lyrics}
          settings={settings}
          number={number}
          playing={playing}
          duration={duration}
          message={
            loading
              ? t('player.nowPlaying.loadingLyrics')
              : kind
                ? t(`lyrics.lumina.stage.${kind}`)
                : t('lyrics.lumina.stage.noLyrics')
          }
        />
        <div className="hf-panel-strip">
          <b>Liner</b>
          <span>LD-80 &nbsp; DOT MATRIX DISPLAY</span>
        </div>
      </div>
    </section>
  )
}

export default function CDStyle(props: StyleProps) {
  const { track, settings, album } = props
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
            <DeckCase
              album={album?.id === song?.albumId ? album : undefined}
              cover={track.cover}
              title={track.album || track.title}
              discNo={song?.discNumber || 1}
            />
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
