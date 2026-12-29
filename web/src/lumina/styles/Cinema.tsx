import { useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useFrame, useLyricState } from '../core/hooks'
import { engine } from '../core/engine'
import { LineText } from '../components/LineText'
import { AmbientBg } from '../visual/AmbientBg'
import { backdropPhotos, PhotoBackdrop } from '../visual/PhotoBackdrop'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useFitPhrase } from './cue'
import './cinema.css'
import { Tr } from '../components/Tr'

function timecode(t: number) {
  t = Math.max(0, t)
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = Math.floor(t % 60)
  const f = Math.floor((t % 1) * 24)
  return [h, m, s, f].map((v) => String(v).padStart(2, '0')).join(':')
}

export default function CinemaStyle({ track, lyrics, palette, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const photos = backdropPhotos(track, settings.bgMode)
  const lines = lyrics?.lines ?? []
  const tcRef = useRef<HTMLSpanElement>(null)
  const [opening, setOpening] = useState(() => engine.time < (lines[0]?.start ?? 8) - 0.8)
  const idx = st.index
  const cur = idx >= 0 && !st.gap ? lines[idx] : undefined
  const phrase = useFitPhrase(cur, settings)
  useFrame((f) => {
    const tc = tcRef.current
    const code = timecode(f.t)
    if (tc && tc.textContent !== code) tc.textContent = code

    const first = lines[0]?.start ?? 8
    const o = f.t < first - 0.8
    if (o !== opening) setOpening(o)
  })

  const ending = lines.length > 0 && idx === lines.length - 1 && st.gap

  return (
    <div className="st-cinema" style={{ '--int': settings.intensity } as CSSProperties}>
      <div className="cn-weave">
        {photos ? (
          <PhotoBackdrop photos={photos === 'wait' ? [] : photos} still={settings.intensity === 0} />
        ) : track.cover && settings.bgMode !== 'palette' ? (
          <div className="cn-bg" style={{ backgroundImage: `url(${track.cover})` }} />
        ) : (
          <AmbientBg palette={palette} meshMix={1} brightness={0.5} saturate={0.8} intensity={0.5 * settings.intensity} speed={0.4} />
        )}
        <div className="cn-grade" />
        <div className="cn-vignette" style={{ opacity: 0.6 + settings.bgDim * 0.5 }} />
      </div>
      <div className="grain cn-grain" />

      <div className="cn-bar top">
        <span>
          SCENE {String(Math.max(1, idx + 1)).padStart(2, '0')} <i>·</i> TAKE 1
        </span>
        <span className="cn-tc" ref={tcRef}>
          00:00:00:00
        </span>
      </div>
      <div className="cn-bar bottom">
        <span>{track.title.toUpperCase()}</span>
        <span>2.39 : 1 · 24 FPS</span>
      </div>

      {!lines.length && <NoLyrics track={track} />}
      <div className={'cn-opening' + (opening && lines.length ? ' show' : '')}>
        <div className="cn-op-small">A SONG BY</div>
        <div className="cn-op-artist">{track.artist}</div>
        <div className="cn-op-rule" />
        <div className="cn-op-title">{track.title}</div>
        {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
        {track.album && <div className="cn-op-small">{track.album}</div>}
      </div>

      {st.interlude && !opening && (
        <div className="cn-inter" key={'i' + idx}>
          <span>— instrumental —</span>
        </div>
      )}
      {ending && (
        <div className="cn-end" key="end">
          <div>THE END</div>
          <small>{track.artist}</small>
        </div>
      )}

      <div className="cn-subs">
        {cur && <div className="cn-flare" key={'f' + cur.id} />}
        <AnimatePresence>
          {cur && (
            <motion.div
              className="cn-sub"
              ref={phrase}
              key={cur.id}
              exit={{ opacity: 0, y: -18, scale: 1.035, transition: { duration: settings.intensity ? 0.26 : 0 } }}
              onClick={() => seekToLine(cur)}
            >
              <div className="cn-cur">
                <LineText className="cn-main" words={cur.words} text={cur.text} pangu={settings.pangu} />
                {settings.showRoman && cur.romanization && <div className="cn-roman lyr-roman">{cur.romanization}</div>}
                {cur.background && <div className="cn-bgv">({cur.background.text})</div>}
                {settings.showTranslation && cur.translation && <Tr className="cn-tr">{cur.translation}</Tr>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
