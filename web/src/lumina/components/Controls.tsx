// Ported from lumina-lyrics/src/components/Controls.tsx; playback, volume and
// the queue come from Liner's player store.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Minus, Plus, Repeat, Repeat1, RotateCcw, Shuffle, Sparkles, Timer } from 'lucide-react'
import { plainPlayback } from '../../audio/ios'
import { engine } from '../core/engine'
import { useFrame, findLineIndex } from '../core/hooks'
import { currentOffsetMs, useStore } from '../core/store'
import { fmtTime } from '../core/text'
import { styleById, styleText } from '../styles/registry'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { sized } from '../../api/client'
import { IBooklet, IExitFull, IFull, IList, ILyrics, INext, IPause, IPlay, IPrev, ISettings, ITrans, IVolume, StyleLogo } from './Icons'
import { Select } from '../../components/Select'
import { useTranslationChoice } from '../../lyrics/useTranslationChoice'

export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen?.().catch(() => {})
}

/** Seek bar. Dragging only previews the time and its lyric line; letting go seeks. */
function Timeline() {
  const t = useT()
  const duration = usePlayer((s) => s.duration)
  const lyrics = usePlayer((s) => s.lyrics)
  const bar = useRef<HTMLDivElement>(null)
  const cur = useRef<HTMLSpanElement>(null)
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null)
  const drag = useRef<number | null>(null)
  const lines = lyrics?.lines ?? []
  const total = () => engine.audio.duration || duration || 0

  useFrame(() => {
    const now = drag.current ?? engine.mediaTime
    bar.current?.style.setProperty('--prog', String(Math.min(1, now / (total() || 1))))
    const s = fmtTime(now)
    if (cur.current && cur.current.textContent !== s) cur.current.textContent = s
    if (bar.current && bar.current.getAttribute('aria-valuetext') !== s) {
      bar.current.setAttribute('aria-valuetext', s)
      bar.current.setAttribute('aria-valuenow', String(Math.floor(now)))
    }
  })

  const tAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect()
    const x = Math.max(0, Math.min(r.width, clientX - r.left))
    return { x, t: (x / r.width) * total() }
  }
  const release = () => {
    drag.current = null
    bar.current?.classList.remove('drag')
  }

  const hoverLine = hover ? lines[findLineIndex(lines, hover.t + engine.offset)] : undefined

  return (
    <div className="tl">
      <span className="tl-time" ref={cur}>
        0:00
      </span>
      <div
        className="tl-bar"
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label={t('player.bar.progress')}
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration)}
        aria-valuenow={0}
        // a click must not take the focus: the page's shortcuts skip sliders
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.classList.add('drag')
          const h = tAt(e.clientX)
          drag.current = h.t
          setHover(h)
        }}
        onPointerMove={(e) => {
          const h = tAt(e.clientX)
          setHover(h)
          if (drag.current !== null) drag.current = h.t
        }}
        onPointerUp={(e) => {
          if (drag.current === null) return
          engine.seek(tAt(e.clientX).t)
          release()
          if (e.pointerType !== 'mouse') setHover(null)
        }}
        onPointerCancel={() => {
          release()
          setHover(null)
        }}
        onPointerLeave={() => drag.current === null && setHover(null)}
        onKeyDown={(e) => {
          if (e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
          e.preventDefault()
          engine.seek(Math.max(0, engine.mediaTime + (e.key === 'ArrowLeft' ? -5 : 5)))
        }}
      >
        <div className="tl-track">
          <div className="tl-fill" />
        </div>
        {duration > 0 &&
          lines.map((l) => (
            <i key={l.id} className="tl-mark" style={{ left: `${(Math.max(0, l.start - engine.offset) / duration) * 100}%` }} />
          ))}
        <div className="tl-knob" />
        {hover && (
          <div className="tl-tip" style={{ left: hover.x }}>
            <b>{fmtTime(hover.t)}</b>
            {hoverLine && <span>{hoverLine.text}</span>}
          </div>
        )}
      </div>
      <span className="tl-time dim">{fmtTime(duration)}</span>
    </div>
  )
}

/** The listener's own lyric offset: a button that opens the − / + controls. */
function Offset() {
  const t = useT()
  const setOffset = useStore((s) => s.setOffset)
  const toast = useStore((s) => s.toast)
  useStore((s) => s.currentKey)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const offset = currentOffsetMs()
  const value = `${offset > 0 ? '+' : ''}${(offset / 1000).toFixed(2)}s`

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    // before the page's own Escape, which would leave Now Playing
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return (
    <div className="offset" ref={root}>
      <button
        className={'ib' + (open || offset ? ' on' : '')}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={t('lyrics.lumina.controls.offsetTitle')}
        title={open ? undefined : t('lyrics.lumina.controls.offsetTitle')}
      >
        {offset ? <span className="offset-now">{value}</span> : <Timer size={19} strokeWidth={1.8} />}
      </button>
      {open && (
        <div className="dock-pop" role="group" aria-label={t('lyrics.lumina.controls.offsetTitle')}>
          <small>{t('lyrics.lumina.controls.offsetTitle')}</small>
          <div className="offset-row">
            <button className="ib" onClick={() => setOffset(offset - 100)} aria-label="−0.1s">
              <Minus size={17} />
            </button>
            <output>{value}</output>
            <button className="ib" onClick={() => setOffset(offset + 100)} aria-label="+0.1s">
              <Plus size={17} />
            </button>
            <button
              className="ib"
              disabled={!offset}
              onClick={() => {
                setOffset(0)
                toast(t('lyrics.lumina.controls.offsetReset'))
              }}
              aria-label={t('lyrics.panel.offsetPersonalClear')}
              title={t('lyrics.panel.offsetPersonalClear')}
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function DockVolume() {
  const t = useT()
  const volume = usePlayer((s) => s.volume)
  const P = usePlayer.getState()
  return (
    <div className="vol" onWheel={(e) => e.deltaY && P.setVolume(volume - Math.sign(e.deltaY) * 0.05)}>
      <button className="ib" onClick={P.toggleMute} aria-label={t('player.bar.mute')} aria-pressed={volume === 0}>
        <IVolume muted={volume === 0} />
      </button>
      {!plainPlayback && (
        <div className="vol-slider">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => P.setVolume(+e.target.value)}
            // give the keyboard back to the page's shortcuts
            onPointerUp={(e) => e.currentTarget.blur()}
            style={{ '--v': volume } as CSSProperties}
            aria-label={t('player.bar.volume')}
          />
        </div>
      )}
    </div>
  )
}

export function Controls({
  canEdit,
  onCollapse,
  bookletOpen,
  onToggleBooklet,
  hasBooklet,
  hasBoundPage,
}: {
  canEdit: boolean
  onCollapse: () => void
  bookletOpen?: boolean
  onToggleBooklet?: () => void
  hasBooklet?: boolean
  hasBoundPage?: boolean
}) {
  const t = useT()
  const song = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.playing)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  const P = usePlayer.getState()
  const settings = useStore((s) => s.settings)
  const set = useStore((s) => s.set)
  const translations = useTranslationChoice()
  const setSetting = useStore((s) => s.setSetting)
  const panel = useStore((s) => s.panel)
  const [fs, setFs] = useState(!!document.fullscreenElement)
  document.onfullscreenchange = () => setFs(!!document.fullscreenElement)

  const togglePanel = (p: typeof panel) => set({ panel: panel === p ? null : p })
  const cur = styleById(settings.style)
  const cover = sized(song?.coverUrl, 120)
  const deck = (cur.id === 'cd' || cur.id === 'vinyl' || cur.id === 'tape') && !!song && !bookletOpen

  return (
    <div className={deck ? 'dock-wrap deck-tools' : 'dock-wrap'}>
      <div className="dock">
        <div className="dock-track" onClick={() => togglePanel('queue')}>
          <button
            className="ib dock-collapse"
            onClick={(e) => {
              e.stopPropagation()
              onCollapse()
            }}
            title={t('lyrics.lumina.controls.collapseTitle')}
            aria-label={t('lyrics.lumina.controls.collapse')}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {!deck && (
            <>
              {cover ? <img src={cover} alt="" /> : <div className="ph" />}
              <div className="dt-meta">
                <div className="dt-title">{song?.title ?? t('player.nowPlaying.empty')}</div>
                <div className="dt-artist">{song ? `${song.artist} — ${song.album}` : ''}</div>
              </div>
            </>
          )}
        </div>
        {!deck && (
          <div className="dock-center">
            <div className="dock-btns">
              <button className={'ib' + (shuffle ? ' on' : '')} onClick={P.toggleShuffle} disabled={!song} aria-pressed={shuffle} aria-label={t('player.bar.shuffle')} title={t('player.bar.shuffle')}>
                <Shuffle size={17} />
              </button>
              <button className="ib" onClick={P.prev} disabled={!song} aria-label={t('player.bar.prev')} title={t('player.bar.prev')}>
                <IPrev />
              </button>
              <button
                className="ib play"
                onClick={P.toggle}
                disabled={!song}
                aria-label={t(playing ? 'common.actions.pause' : 'common.actions.play')}
                title={t('lyrics.lumina.controls.playPauseTitle')}
              >
                {playing ? <IPause /> : <IPlay />}
              </button>
              <button className="ib next" onClick={() => P.next()} disabled={!song} aria-label={t('player.bar.next')} title={t('player.bar.next')}>
                <INext />
              </button>
              <button className={'ib' + (repeat !== 'off' ? ' on' : '')} onClick={P.cycleRepeat} aria-pressed={repeat !== 'off'} aria-label={t('player.bar.repeat')} title={t('player.bar.repeat')}>
                {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
              </button>
            </div>
            <Timeline />
          </div>
        )}
        <div className="dock-right">
          {!deck && <DockVolume />}
          <button
            className={'ib' + (settings.showTranslation ? ' on' : '')}
            onClick={() => setSetting('showTranslation', !settings.showTranslation)}
            title={t('lyrics.lumina.controls.translationTitle')}
          >
            <ITrans />
          </button>
          {translations.options.length > 1 && settings.showTranslation && (
            <Select
              className="ib tr-lang"
              value={translations.value}
              options={translations.options}
              onChange={translations.choose}
              releaseFocus
              title={t('lyrics.translations.switch', { lang: translations.name })}
              aria-label={t('lyrics.translations.switch', { lang: translations.name })}
              display={
                <>
                  {translations.shown?.lang}
                  {translations.shown?.ai && <Sparkles size={11} aria-hidden />}
                </>
              }
            />
          )}
          {song && (!deck || cur.id !== 'cd') && <Offset />}
          {canEdit && song && (
            <button className={'ib' + (panel === 'lyrics' ? ' on' : '')} onClick={() => togglePanel('lyrics')} title={t('lyrics.lumina.controls.editLyricsTitle')}>
              <ILyrics />
            </button>
          )}
          {song && onToggleBooklet && (
            <button
              className={'ib' + (bookletOpen ? ' on' : '') + (hasBoundPage ? ' has-dot' : '')}
              onClick={onToggleBooklet}
              title={
                bookletOpen
                  ? t('lyrics.lumina.controls.backToLyrics')
                  : hasBoundPage
                    ? t('lyrics.lumina.controls.viewBookletBound')
                    : hasBooklet
                      ? t('lyrics.lumina.controls.viewBooklet')
                      : t('lyrics.lumina.controls.viewAlbumBooklet')
              }
            >
              <IBooklet />
            </button>
          )}
          <button
            className={'ib style-btn' + (panel === 'styles' ? ' on' : '')}
            onClick={() => togglePanel('styles')}
            aria-expanded={panel === 'styles'}
            aria-label={t('lyrics.lumina.controls.styleTitle')}
            title={t('lyrics.lumina.controls.styleTitle')}
          >
            <StyleLogo style={cur} />
            <span className="lbl">{styleText(cur.id, t).name}</span>
          </button>
          <button className={'ib' + (panel === 'queue' ? ' on' : '')} onClick={() => togglePanel('queue')} title={t('lyrics.lumina.controls.queueTitle')}>
            <IList />
          </button>
          <button className={'ib' + (panel === 'settings' ? ' on' : '')} onClick={() => togglePanel('settings')} title={t('lyrics.lumina.controls.settingsTitle')}>
            <ISettings />
          </button>
          <button className="ib" onClick={toggleFullscreen} title={t('lyrics.lumina.controls.fullscreenTitle')}>
            {fs ? <IExitFull /> : <IFull />}
          </button>
        </div>
      </div>
    </div>
  )
}
