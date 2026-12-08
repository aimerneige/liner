import { AnimatePresence, motion } from 'motion/react'
import {
  AArrowDown,
  AArrowUp,
  ChevronDown,
  Disc3,
  Image as ImageIcon,
  Languages,
  Music2,
  Pause,
  PencilLine,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sized } from '../api/client'
import { engine } from '../audio/engine'
import { qualityLabel } from '../lib/format'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { AmbientBg } from './AmbientBg'
import { Disc } from './Disc'
import { LyricsPanel } from './LyricsPanel'
import { LyricsView, type LyricsSettings } from './LyricsView'
import { Progress } from './PlayerBar'
import './nowplaying.css'

const SETTINGS_KEY = 'liner.lyrics'

function loadSettings(): LyricsSettings {
  try {
    return { translation: true, romaji: false, scale: 1, blur: true, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') }
  } catch {
    return { translation: true, romaji: false, scale: 1, blur: true }
  }
}

export function NowPlaying() {
  const song = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.playing)
  const palette = usePlayer((s) => s.palette)
  const lyrics = usePlayer((s) => s.lyrics)
  const status = usePlayer((s) => s.lyricsStatus)
  const payload = usePlayer((s) => s.lyricsPayload)
  const previewing = usePlayer((s) => s.previewing)
  const canEdit = useUI((s) => s.me?.canEdit ?? false)
  const P = usePlayer.getState()
  const navigate = useNavigate()
  const [settings, setSettings] = useState(loadSettings)
  const [discMode, setDiscMode] = useState(() => localStorage.getItem('liner.discMode') === '1')
  const [panel, setPanel] = useState(false)

  const upd = (p: Partial<LyricsSettings>) =>
    setSettings((s) => {
      const n = { ...s, ...p }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(n))
      return n
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      if (e.key === 'Escape' && !panel) P.setNowPlaying(false)
      else if (e.key === 'ArrowRight' && !e.shiftKey) engine.seek(engine.audio.currentTime + 5)
      else if (e.key === 'ArrowLeft' && !e.shiftKey) engine.seek(engine.audio.currentTime - 5)
      else if (e.key === 't' || e.key === 'T') upd({ translation: !settings.translation })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const cover = sized(song?.coverUrl, 800)
  const hasTr = lyrics?.lines.some((l) => l.translation)
  const hasRoman = lyrics?.lines.some((l) => l.romanization)

  return (
    <motion.div
      className="np"
      initial={{ y: '100%', borderRadius: 28 }}
      animate={{ y: 0, borderRadius: 0 }}
      exit={{ y: '100%', borderRadius: 28 }}
      transition={{ type: 'spring', stiffness: 220, damping: 30, mass: 0.9 }}
      style={{ '--np-accent': palette.vibrant } as React.CSSProperties}
    >
      <AmbientBg cover={cover} palette={palette} intensity={0.9} brightness={palette.isDark ? 0.7 : 0.58} meshMix={0.22} />
      <div className="np-shade" />

      <header className="np-top">
        <button className="icon-btn" onClick={() => P.setNowPlaying(false)} aria-label="收起">
          <ChevronDown size={22} />
        </button>
        <span className="spacer" />
        {hasTr && (
          <button className={'icon-btn' + (settings.translation ? ' on' : '')} onClick={() => upd({ translation: !settings.translation })} aria-label="翻译">
            <Languages size={18} />
          </button>
        )}
        {hasRoman && (
          <button className={'np-txtbtn' + (settings.romaji ? ' on' : '')} onClick={() => upd({ romaji: !settings.romaji })}>
            Rō
          </button>
        )}
        <button className="icon-btn" onClick={() => upd({ scale: Math.max(0.7, +(settings.scale - 0.1).toFixed(2)) })} aria-label="缩小歌词">
          <AArrowDown size={18} />
        </button>
        <button className="icon-btn" onClick={() => upd({ scale: Math.min(1.6, +(settings.scale + 0.1).toFixed(2)) })} aria-label="放大歌词">
          <AArrowUp size={18} />
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            setDiscMode((v) => {
              localStorage.setItem('liner.discMode', v ? '0' : '1')
              return !v
            })
          }}
          aria-label="封面 / 光盘"
        >
          {discMode ? <ImageIcon size={18} /> : <Disc3 size={18} />}
        </button>
        {canEdit && song && (
          <button className={'icon-btn' + (panel ? ' on' : '')} onClick={() => setPanel(true)} aria-label="编辑歌词">
            <PencilLine size={18} />
          </button>
        )}
      </header>

      {song ? (
        <div className="np-body">
          <section className="np-side">
            <div className="np-art">
              <AnimatePresence mode="popLayout" initial={false}>
                {discMode ? (
                  <motion.div
                    key="disc"
                    className="np-disc-wrap"
                    initial={{ opacity: 0, rotate: -40, scale: 0.85 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 40, scale: 0.85 }}
                    transition={{ type: 'spring', stiffness: 160, damping: 20 }}
                  >
                    <Disc art={cover} size="100%" spinning={playing} rpm={30} onClick={P.toggle} label="播放 / 暂停" />
                  </motion.div>
                ) : (
                  <motion.img
                    key={'cover' + song.id}
                    layoutId="np-cover"
                    className="np-cover"
                    src={cover}
                    alt=""
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: playing ? 1 : 0.9 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ type: 'spring', stiffness: 180, damping: 22 }}
                  />
                )}
              </AnimatePresence>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={song.id}
                className="np-meta"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
              >
                <div className="np-title">{song.title}</div>
                <button
                  className="np-artist"
                  onClick={() => {
                    P.setNowPlaying(false)
                    navigate(`/album/${song.albumId}`)
                  }}
                >
                  {song.artist} — {song.album}
                </button>
                <div className="np-quality">{qualityLabel(song)}</div>
              </motion.div>
            </AnimatePresence>
            <Progress className="np-progress" />
            <div className="np-controls">
              <button className="icon-btn" onClick={P.prev} aria-label="上一首">
                <SkipBack size={26} fill="currentColor" />
              </button>
              <motion.button className="np-play" onClick={P.toggle} whileTap={{ scale: 0.9 }} aria-label="播放 / 暂停">
                {playing ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" style={{ marginLeft: 3 }} />}
              </motion.button>
              <button className="icon-btn" onClick={() => P.next()} aria-label="下一首">
                <SkipForward size={26} fill="currentColor" />
              </button>
            </div>
          </section>

          <section className="np-lyrics">
            {previewing && <div className="np-preview-badge">预览中 · 未保存</div>}
            {status === 'loading' && (
              <div className="np-state">
                <div className="spinner" />
              </div>
            )}
            {status === 'ready' && lyrics && (
              <LyricsView key={song.id + (payload?.updatedAt ?? '') + (previewing ? 'p' : '')} lyrics={lyrics} settings={settings} plain={lyrics.format === 'text'} />
            )}
            {(status === 'none' || status === 'error') && (
              <motion.div className="np-state" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
                <Music2 size={40} strokeWidth={1.4} />
                <div className="np-state-title">{payload?.instrumental ? '纯音乐，请欣赏' : status === 'error' ? '歌词加载失败' : '暂无歌词'}</div>
                {canEdit && !payload?.instrumental && (
                  <button className="btn" onClick={() => setPanel(true)}>
                    搜索歌词
                  </button>
                )}
              </motion.div>
            )}
            {status === 'ready' && payload?.credits && settings.translation && <div className="np-credits">{payload.credits}</div>}
          </section>
        </div>
      ) : (
        <div className="np-state" style={{ height: '70%' }}>
          <Music2 size={40} strokeWidth={1.4} />
          <div className="np-state-title">没有正在播放的歌曲</div>
        </div>
      )}

      <AnimatePresence>{panel && song && <LyricsPanel song={song} onClose={() => setPanel(false)} />}</AnimatePresence>
    </motion.div>
  )
}
