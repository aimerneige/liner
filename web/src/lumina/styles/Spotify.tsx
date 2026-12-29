import { useMemo, useRef, type CSSProperties } from 'react'
import { lineProgress, useFrame, useLyricScroll, useLyricState } from '../core/hooks'
import { hexToRgb, hslToRgb, rgbToHsl, toHex } from '../core/color'
import { formatLabel } from '../core/store'
import { useT } from '../../i18n'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { Spectrum } from '../visual/Spectrum'
import { panguSpace } from '../core/text'
import './spotify.css'
import { Tr } from '../components/Tr'

export default function SpotifyStyle({ track, lyrics, palette, settings, accent }: StyleProps) {
  const t = useT()
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const idx = st.index
  const { viewRef, listRef, y } = useLyricScroll(lines, idx, 0.32, settings)
  const meter = useRef<HTMLSpanElement>(null)
  useFrame(({ t }) => {
    if (meter.current && lines[idx]) meter.current.style.transform = `scaleY(${lineProgress(lines[idx], t)})`
  })

  const card = useMemo(() => {
    const [h, s] = rgbToHsl(hexToRgb(settings.accent ?? palette.dominant))
    return {
      bg: toHex(hslToRgb(h, Math.min(0.75, s * 0.9 + 0.2), 0.36)),
      deep: toHex(hslToRgb(h, Math.min(0.7, s * 0.8 + 0.15), 0.2)),
    }
  }, [palette, settings.accent])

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
            {!!lines.length && <span className="sp-pill">Lyrics</span>}
          </header>
          <div className="sp-box" ref={viewRef}>
            {!lines.length ? (
              <NoLyrics track={track} hint={t('lyrics.lumina.spotify.noLyricsHint')} />
            ) : (
              <div className="sp-list" ref={listRef} style={{ transform: `translateY(${-y}px)` }}>
                {lines.map((l, i) => (
                  <div
                    key={l.id}
                    data-line={i}
                    aria-current={i === idx}
                    className={'sp-line' + (i === idx ? ' active' : i < idx ? ' past' : '')}
                    onClick={() => seekToLine(l)}
                  >
                    {i === idx && <span className="sp-meter" aria-hidden><span ref={meter} /></span>}
                    <span className="sp-text">{settings.pangu ? panguSpace(l.text) : l.text}</span>
                    {settings.showRoman && l.romanization && <span className="sp-roman lyr-roman">{l.romanization}</span>}
                    {settings.showTranslation && l.translation && <Tr as="span" className="sp-tr">{l.translation}</Tr>}
                  </div>
                ))}
                <div style={{ height: '50vh' }} />
              </div>
            )}
          </div>
          {lyrics && !!lines.length && (
            <footer className="sp-foot">
              Lyrics · {formatLabel(lyrics, t)}
              {settings.showSpectrum && <Spectrum variant="mirror" bars={28} color="rgba(255,255,255,.9)" className="sp-spec" />}
            </footer>
          )}
        </section>
        <aside className="sp-card sp-now">
          <div className="sp-now-label">{t('lyrics.lumina.spotify.nowPlaying')}</div>
          {track.cover ? <img className="sp-now-cover" src={track.cover} alt="" /> : <div className="sp-now-cover ph" />}
          <div className="sp-now-title">{track.title}</div>
          {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
          <div className="sp-now-artist">{track.artist}</div>
          {track.album && <div className="sp-now-album">{track.album}</div>}
          {!!lines.length && (
            <div className="sp-now-next">
              <div className="sp-now-label">{t('lyrics.lumina.spotify.nextLine')}</div>
              <div className="sp-next-text" key={idx}>{lines[idx + 1]?.text ?? '—'}</div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
