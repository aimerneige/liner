// Ported from lumina-lyrics/src/components/Controls.tsx; playback, volume and
// the queue come from Liner's player store.
import { useRef, useState, type CSSProperties } from 'react'
import { Sparkles } from 'lucide-react'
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

function Timeline() {
  const duration = usePlayer((s) => s.duration)
  const lyrics = usePlayer((s) => s.lyrics)
  const bar = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const cur = useRef<HTMLSpanElement>(null)
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null)
  const dragging = useRef(false)
  const lines = lyrics?.lines ?? []

  useFrame(() => {
    const d = engine.audio.duration || duration || 1
    const p = Math.min(1, engine.mediaTime / d)
    if (fill.current) fill.current.style.transform = `scaleX(${p})`
    if (bar.current) bar.current.style.setProperty('--prog', String(p))
    if (cur.current) {
      const s = fmtTime(engine.mediaTime)
      if (cur.current.textContent !== s) cur.current.textContent = s
    }
  })

  const tAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect()
    const x = Math.max(0, Math.min(r.width, clientX - r.left))
    return { x, t: (x / r.width) * (engine.audio.duration || 0) }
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
        onPointerDown={(e) => {
          dragging.current = true
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          engine.seek(tAt(e.clientX).t)
        }}
        onPointerMove={(e) => {
          const h = tAt(e.clientX)
          setHover(h)
          if (dragging.current) engine.seek(h.t)
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => setHover(null)}
      >
        <div className="tl-track">
          <div className="tl-fill" ref={fill} />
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
  const volume = usePlayer((s) => s.volume)
  const P = usePlayer.getState()
  const settings = useStore((s) => s.settings)
  const set = useStore((s) => s.set)
  const translations = useTranslationChoice()
  const setSetting = useStore((s) => s.setSetting)
  const panel = useStore((s) => s.panel)
  const setOffset = useStore((s) => s.setOffset)
  const toast = useStore((s) => s.toast)
  useStore((s) => s.currentKey)
  const [fs, setFs] = useState(!!document.fullscreenElement)
  const offset = currentOffsetMs()
  document.onfullscreenchange = () => setFs(!!document.fullscreenElement)

  const togglePanel = (p: typeof panel) => set({ panel: panel === p ? null : p })
  const cur = styleById(settings.style)
  const cover = sized(song?.coverUrl, 120)
  const deck = (cur.id === 'cd' || cur.id === 'vinyl') && !!song && !bookletOpen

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
              <button className="ib" onClick={P.prev} title={t('player.bar.prev')}>
                <IPrev />
              </button>
              <button className="ib play" onClick={P.toggle} title={t('lyrics.lumina.controls.playPauseTitle')}>
                {playing ? <IPause /> : <IPlay />}
              </button>
              <button className="ib" onClick={() => P.next()} title={t('player.bar.next')}>
                <INext />
              </button>
            </div>
            <Timeline />
          </div>
        )}
        <div className="dock-right">
          {(!deck || cur.id === 'vinyl') && (
            <div className="offset" title={t('lyrics.lumina.controls.offsetTitle')}>
              <button onClick={() => setOffset(offset - 100)}>−</button>
              <span
                onClick={() => {
                  setOffset(0)
                  toast(t('lyrics.lumina.controls.offsetReset'))
                }}
              >
                {offset > 0 ? '+' : ''}
                {(offset / 1000).toFixed(2)}s
              </span>
              <button onClick={() => setOffset(offset + 100)}>+</button>
            </div>
          )}
          {!deck && (
            <div className="vol">
              <button className="ib" onClick={() => P.setVolume(volume > 0 ? 0 : 0.9)}>
                <IVolume muted={volume === 0} />
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => P.setVolume(+e.target.value)}
                style={{ '--v': volume } as CSSProperties}
              />
            </div>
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
          {canEdit && song && (
            <button className={'ib' + (panel === 'lyrics' ? ' on' : '')} onClick={() => togglePanel('lyrics')} title={t('lyrics.lumina.controls.editLyricsTitle')}>
              <ILyrics />
            </button>
          )}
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
