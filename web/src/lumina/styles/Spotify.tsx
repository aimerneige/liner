import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLyricState } from '../core/hooks'
import { hexToRgb, hslToRgb, rgbToHsl, toHex } from '../core/color'
import { formatLabel } from '../core/store'
import { useT } from '../../i18n'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { Spectrum } from '../visual/Spectrum'
import { panguSpace } from '../core/text'
import './spotify.css'

export default function SpotifyStyle({ track, lyrics, palette, settings, accent }: StyleProps) {
  const t = useT()
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const idx = st.index
  const listRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [y, setY] = useState(0)

  const card = useMemo(() => {
    const [h, s] = rgbToHsl(hexToRgb(settings.accent ?? palette.dominant))
    return {
      bg: toHex(hslToRgb(h, Math.min(0.75, s * 0.9 + 0.2), 0.36)),
      deep: toHex(hslToRgb(h, Math.min(0.7, s * 0.8 + 0.15), 0.2)),
    }
  }, [palette, settings.accent])

  useLayoutEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-line="${Math.max(0, idx)}"]`)
    const box = boxRef.current
    if (!el || !box) return
    setY(Math.max(0, el.offsetTop - box.clientHeight * 0.3))
  }, [idx, lines.length, settings.fontScale, settings.showTranslation])

  return (
    <div className="st-spotify" style={{ '--card': card.bg, '--deep': card.deep, '--acc': accent } as CSSProperties}>
      <div className="sp-bg" />
      <div className="sp-layout">
        <section className="sp-card sp-lyrics-card">
          <header className="sp-head">
            <div className="sp-head-left">
              {track.cover && <img src={track.cover} alt="" />}
              <div>
                <div className="sp-t">{track.title}</div>
                <div className="sp-a">{track.artist}</div>
              </div>
            </div>
            <span className="sp-pill">Lyrics</span>
          </header>
          <div className="sp-box" ref={boxRef}>
            {!lines.length ? (
              <NoLyrics track={track} hint={t('lyrics.lumina.spotify.noLyricsHint')} />
            ) : (
              <div className="sp-list" ref={listRef} style={{ transform: `translateY(${-y}px)` }}>
                {lines.map((l, i) => (
                  <div
                    key={l.id}
                    data-line={i}
                    className={'sp-line' + (i === idx ? ' active' : i < idx ? ' past' : '')}
                    onClick={() => seekToLine(l)}
                  >
                    <span className="sp-text">{settings.pangu ? panguSpace(l.text) : l.text}</span>
                    {settings.showTranslation && l.translation && <span className="sp-tr">{l.translation}</span>}
                  </div>
                ))}
                <div style={{ height: '50vh' }} />
              </div>
            )}
          </div>
          <footer className="sp-foot">
            {lyrics ? `Lyrics · ${formatLabel(lyrics, t)}` : t('lyrics.lumina.stage.noLyrics')}
            {settings.showSpectrum && <Spectrum variant="mirror" bars={28} color="rgba(255,255,255,.9)" className="sp-spec" />}
          </footer>
        </section>
        <aside className="sp-card sp-now">
          <div className="sp-now-label">{t('lyrics.lumina.spotify.nowPlaying')}</div>
          {track.cover ? <img className="sp-now-cover" src={track.cover} alt="" /> : <div className="sp-now-cover ph" />}
          <div className="sp-now-title">{track.title}</div>
          <div className="sp-now-artist">{track.artist}</div>
          {track.album && <div className="sp-now-album">{track.album}</div>}
          <div className="sp-now-next">
            <div className="sp-now-label">{t('lyrics.lumina.spotify.nextLine')}</div>
            <div className="sp-next-text">{lines[idx + 1]?.text ?? '—'}</div>
          </div>
        </aside>
      </div>
    </div>
  )
}
