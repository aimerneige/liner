import { useDiscArt } from '../lib/discArt'
import { AudioChainBadge, AudioChainPanel, useAudioChain } from './AudioChain'
import { AnimatePresence, motion } from 'motion/react'
import {
  ChevronUp,
  ListMusic,
  MonitorSpeaker,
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
import { useCallback, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { sized } from '../api/client'
import { engine } from '../audio/engine'
import { useFrame } from '../audio/hooks'
import { plainPlayback } from '../audio/ios'
import { useT } from '../i18n'
import { isDesktop } from '../lib/desktop'
import { fmtTime } from '../lib/format'
import { usePlayer } from '../store/player'
import { DevicesPanel } from './DevicesPanel'
import { Disc } from './Disc'
import { Pop } from './Pop'
import { QueuePanel } from './QueuePanel'
import { SleepButton, SleepPanel } from './SleepPanel'
import './playerbar.css'

export function PlayerBar() {
  const t = useT()
  const song = usePlayer((s) => s.queue[s.index])
  // the disc that spins: its uploaded label where there is one, else the cover
  const discArt = useDiscArt(song?.albumId, song?.discNumber)
  const playing = usePlayer((s) => s.playing)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  const P = usePlayer.getState()
  const [panel, setPanel] = useState<'queue' | 'chain' | 'devices' | 'sleep' | null>(null)
  const queueOpen = panel === 'queue'
  const chain = useAudioChain(song)
  // each closes only itself: on its way out, it may still see the click that opens another
  const closeQueue = useCallback(() => setPanel((p) => (p === 'queue' ? null : p)), [])
  const closeChain = useCallback(() => setPanel((p) => (p === 'chain' ? null : p)), [])
  const closeDevices = useCallback(() => setPanel((p) => (p === 'devices' ? null : p)), [])
  const closeSleep = useCallback(() => setPanel((p) => (p === 'sleep' ? null : p)), [])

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
              <button className="pb-art" onClick={() => P.setNowPlaying(true)} aria-label={t('player.bar.expandNowPlaying')}>
                <motion.span
                  className="pb-slide"
                  initial={false}
                  animate={{ x: playing ? 13 : 0 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 22 }}
                >
                  <Disc art={typeof discArt === 'object' ? discArt : sized(discArt ?? song.coverUrl, 160)} size={54} spinning={playing} className="pb-disc" />
                </motion.span>
                <motion.span layoutId="np-cover" className="pb-sleeve">
                  <img className="pb-cover" src={sized(song.coverUrl, 160)} alt="" />
                  <span className="pb-expand">
                    <ChevronUp size={16} />
                  </span>
                </motion.span>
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
              {t('player.bar.selectAlbum')}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button className={'icon-btn sm' + (shuffle ? ' on' : '')} onClick={P.toggleShuffle} aria-label={t('player.bar.shuffle')}>
            <Pop on={shuffle}>
              <Shuffle size={16} />
            </Pop>
          </button>
          <button className="icon-btn" onClick={P.prev} aria-label={t('player.bar.prev')} disabled={!song}>
            <SkipBack size={20} fill="currentColor" />
          </button>
          <motion.button
            className="pb-play"
            onClick={P.toggle}
            whileTap={{ scale: 0.88 }}
            aria-label={playing ? t('common.actions.pause') : t('common.actions.play')}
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
          <button className="icon-btn" onClick={() => P.next()} aria-label={t('player.bar.next')} disabled={!song}>
            <SkipForward size={20} fill="currentColor" />
          </button>
          <button className={'icon-btn sm' + (repeat !== 'off' ? ' on' : '')} onClick={P.cycleRepeat} aria-label={t('player.bar.repeat')}>
            <Pop on={repeat}>{repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}</Pop>
          </button>
        </div>
        <Progress />
      </div>

      <div className="pb-right">
        {chain && <AudioChainBadge chain={chain} open={panel === 'chain'} onToggle={() => setPanel((p) => (p === 'chain' ? null : 'chain'))} />}
        <button className={'icon-btn' + (queueOpen ? ' on' : '')} onClick={() => setPanel((p) => (p === 'queue' ? null : 'queue'))} aria-label={t('player.bar.queue')}>
          <ListMusic size={18} />
        </button>
        <SleepButton open={panel === 'sleep'} onToggle={() => setPanel((p) => (p === 'sleep' ? null : 'sleep'))} />
        {!isDesktop && (
          <button
            className={'icon-btn' + (panel === 'devices' ? ' on' : '')}
            onClick={() => setPanel((p) => (p === 'devices' ? null : 'devices'))}
            aria-label={t('player.devices.title')}
          >
            <MonitorSpeaker size={18} />
          </button>
        )}
        <Volume />
      </div>
      <AnimatePresence>
        {queueOpen && <QueuePanel key="queue" onClose={closeQueue} />}
        {panel === 'sleep' && <SleepPanel key="sleep" onClose={closeSleep} />}
        {panel === 'devices' && <DevicesPanel key="devices" onClose={closeDevices} />}
        {panel === 'chain' && chain && <AudioChainPanel key="chain" chain={chain} onClose={closeChain} />}
      </AnimatePresence>
    </footer>
  )
}

/** Seek bar painted from the shared ticker; scrubbing previews without seeking until release. */
export function Progress({ className }: { className?: string }) {
  const t = useT()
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
        onPointerCancel={() => { drag.current = null; bar.current?.classList.remove('drag') }}
        onPointerUp={(e) => {
          if (drag.current === null) return
          engine.seek(timeAt(e))
          drag.current = null
          bar.current?.classList.remove('drag')
        }}
        role="slider"
        aria-label={t('player.bar.progress')}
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

export function Volume() {
  const t = useT()
  const volume = usePlayer((s) => s.volume)
  const setVolume = usePlayer((s) => s.setVolume)
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  return (
    <div className="volume">
      <button
        className="icon-btn sm"
        onClick={usePlayer.getState().toggleMute}
        aria-label={t('player.bar.mute')}
      >
        <Icon size={17} />
      </button>
      {!plainPlayback && (
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(e) => setVolume(+e.target.value)}
          style={{ '--v': volume } as React.CSSProperties}
          aria-label={t('player.bar.volume')}
        />
      )}
    </div>
  )
}
