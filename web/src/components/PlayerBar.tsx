import { useDiscArt } from '../lib/discArt'
import { AnimatePresence, motion } from 'motion/react'
import {
  ChevronUp,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { sized } from '../api/client'
import { engine } from '../audio/engine'
import { useFrame } from '../audio/hooks'
import { fmtTime } from '../lib/format'
import { usePlayer } from '../store/player'
import { Disc } from './Disc'
import { QueuePanel } from './QueuePanel'
import './playerbar.css'

export function PlayerBar() {
  const song = usePlayer((s) => s.queue[s.index])
  // the disc that spins: its uploaded label where there is one, else the cover
  const discArt = useDiscArt(song?.albumId, song?.discNumber)
  const playing = usePlayer((s) => s.playing)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  const P = usePlayer.getState()
  const [queueOpen, setQueueOpen] = useState(false)

  return (
    <footer className="playerbar">
      <div className="pb-left">
        <AnimatePresence mode="popLayout" initial={false}>
          {song ? (
            <motion.div
              key={song.id}
              className="pb-now"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            >
              <button className="pb-art" onClick={() => P.setNowPlaying(true)} aria-label="展开正在播放">
                <Disc art={discArt ?? sized(song.coverUrl, 160)} size={54} spinning={playing} className="pb-disc" />
                <motion.img
                  layoutId="np-cover"
                  className="pb-cover"
                  src={sized(song.coverUrl, 160)}
                  alt=""
                  animate={{ x: playing ? -16 : 0 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 22 }}
                />
                <span className="pb-expand">
                  <ChevronUp size={16} />
                </span>
              </button>
              <div className="pb-meta">
                <div className="pb-title">{song.title}</div>
                <div className="pb-artist">
                  <Link to={`/album/${song.albumId}`}>{song.artist}</Link>
                  <span className="faint"> · {song.album}</span>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div key="none" className="pb-now faint" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              选择一张唱片开始播放
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button className={'icon-btn sm' + (shuffle ? ' on' : '')} onClick={P.toggleShuffle} aria-label="随机播放">
            <Shuffle size={16} />
          </button>
          <button className="icon-btn" onClick={P.prev} aria-label="上一首" disabled={!song}>
            <SkipBack size={20} fill="currentColor" />
          </button>
          <motion.button
            className="pb-play"
            onClick={P.toggle}
            whileTap={{ scale: 0.88 }}
            aria-label={playing ? '暂停' : '播放'}
            disabled={!song}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={playing ? 'pause' : 'play'}
                initial={{ scale: 0.4, opacity: 0, rotate: -40 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.4, opacity: 0, rotate: 40 }}
                transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                style={{ display: 'grid' }}
              >
                {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
              </motion.span>
            </AnimatePresence>
          </motion.button>
          <button className="icon-btn" onClick={() => P.next()} aria-label="下一首" disabled={!song}>
            <SkipForward size={20} fill="currentColor" />
          </button>
          <button className={'icon-btn sm' + (repeat !== 'off' ? ' on' : '')} onClick={P.cycleRepeat} aria-label="循环模式">
            {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
          </button>
        </div>
        <Progress />
      </div>

      <div className="pb-right">
        <button className={'icon-btn' + (queueOpen ? ' on' : '')} onClick={() => setQueueOpen((v) => !v)} aria-label="播放队列">
          <ListMusic size={18} />
        </button>
        <Volume />
      </div>
      <AnimatePresence>{queueOpen && <QueuePanel onClose={() => setQueueOpen(false)} />}</AnimatePresence>
    </footer>
  )
}

/** Seek bar painted from the shared ticker; scrubbing previews without seeking until release. */
export function Progress({ className }: { className?: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const cur = useRef<HTMLSpanElement>(null)
  const total = useRef<HTMLSpanElement>(null)
  const drag = useRef<number | null>(null)
  const duration = usePlayer((s) => s.duration)

  useFrame(() => {
    const d = isFinite(engine.audio.duration) && engine.audio.duration > 0 ? engine.audio.duration : duration
    const t = drag.current ?? engine.mediaTime
    const p = d > 0 ? Math.min(1, t / d) : 0
    bar.current?.style.setProperty('--prog', p.toFixed(4))
    const b = engine.audio.buffered
    if (b.length && d > 0) bar.current?.style.setProperty('--buf', (b.end(b.length - 1) / d).toFixed(3))
    if (cur.current) cur.current.textContent = fmtTime(t)
    if (total.current) total.current.textContent = fmtTime(d)
  })

  const timeAt = (e: React.PointerEvent) => {
    const r = bar.current!.getBoundingClientRect()
    const d = isFinite(engine.audio.duration) ? engine.audio.duration : duration
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d
  }

  return (
    <div className={'progress ' + (className ?? '')}>
      <span ref={cur} className="pg-time">0:00</span>
      <div
        ref={bar}
        className="pg-bar"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = timeAt(e)
          bar.current?.classList.add('drag')
        }}
        onPointerMove={(e) => {
          if (drag.current !== null) drag.current = timeAt(e)
        }}
        onPointerUp={(e) => {
          if (drag.current === null) return
          engine.seek(timeAt(e))
          drag.current = null
          bar.current?.classList.remove('drag')
        }}
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={duration}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') engine.seek(engine.audio.currentTime + 5)
          if (e.key === 'ArrowLeft') engine.seek(engine.audio.currentTime - 5)
        }}
      >
        <div className="pg-track">
          <div className="pg-buf" />
          <div className="pg-fill" />
        </div>
        <div className="pg-knob" />
      </div>
      <span ref={total} className="pg-time">0:00</span>
    </div>
  )
}

function Volume() {
  const volume = usePlayer((s) => s.volume)
  const setVolume = usePlayer((s) => s.setVolume)
  const last = useRef(1)
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  return (
    <div className="volume">
      <button
        className="icon-btn sm"
        onClick={() => {
          if (volume > 0) {
            last.current = volume
            setVolume(0)
          } else setVolume(last.current || 1)
        }}
        aria-label="静音"
      >
        <Icon size={17} />
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(e) => setVolume(+e.target.value)}
        style={{ '--v': volume } as React.CSSProperties}
        aria-label="音量"
      />
    </div>
  )
}
