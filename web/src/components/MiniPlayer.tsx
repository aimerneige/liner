import { AnimatePresence, motion } from 'motion/react'
import { ListMusic, Pause, Play } from 'lucide-react'
import { useRef, useState } from 'react'
import { sized } from '../api/client'
import { engine } from '../audio/engine'
import { useFrame } from '../audio/hooks'
import { useT } from '../i18n'
import { useDiscArt } from '../lib/discArt'
import { useSwipe } from '../lib/mobile'
import { springs } from '../lib/motion'
import { usePlayer } from '../store/player'
import { AudioChainBadge, AudioChainPanel, useAudioChain } from './AudioChain'
import { Cover } from './Cover'
import { Disc } from './Disc'
import { MobileSheet } from './MobileSheet'
import { QueuePanel } from './QueuePanel'

export function MiniPlayer() {
  const t = useT()
  const song = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.playing)
  const discArt = useDiscArt(song?.albumId, song?.discNumber)
  const chain = useAudioChain(song)
  const [panel, setPanel] = useState<'chain' | 'queue' | null>(null)
  const close = () => setPanel(null)
  const P = usePlayer.getState()
  const expand = () => P.setNowPlaying(true)
  const swipe = useSwipe({ up: expand, left: () => P.next(), right: () => P.jump(P.index > 0 ? P.index - 1 : P.queue.length - 1) })

  return (
    <>
      {song && (
        <footer className="playerbar mini-player">
          <button className="pb-left" {...swipe} aria-label={t('player.bar.expandNowPlaying') + ' · ' + song.title} onClick={expand}>
            <span className="mini-art">
              <Disc art={typeof discArt === 'object' ? discArt : sized(discArt ?? song.coverUrl, 120)} size={40} spinning={playing} className="pb-disc" />
              <Cover src={sized(song.coverUrl, 120)} className="pb-cover" />
            </span>
            <motion.span key={song.id} className="pb-meta" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={springs.settle}>
              <span className="pb-title">{song.title}</span>
              <span className="pb-artist">{song.artist}</span>
            </motion.span>
          </button>
          {chain && <AudioChainBadge chain={chain} open={panel === 'chain'} onToggle={() => setPanel('chain')} />}
          <button className="icon-btn" onClick={P.toggle} aria-label={t(playing ? 'common.actions.pause' : 'common.actions.play')}>
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <button className="icon-btn" onClick={() => setPanel('queue')} aria-label={t('player.bar.queue')}>
            <ListMusic size={22} />
          </button>
          <MiniProgress />
        </footer>
      )}
      <AnimatePresence>
      {panel === 'queue' && (
        <MobileSheet key="queue" panel title={t('player.bar.queue')} onClose={close}>
          <QueuePanel onClose={close} />
        </MobileSheet>
      )}
      {panel === 'chain' && chain && (
        <MobileSheet key="chain" panel title={t('player.chain.title')} onClose={close}>
          <AudioChainPanel chain={chain} onClose={close} />
        </MobileSheet>
      )}
      </AnimatePresence>
    </>
  )
}

function MiniProgress() {
  const ref = useRef<HTMLSpanElement>(null)
  useFrame(() => {
    const duration = engine.audio.duration || usePlayer.getState().duration
    if (ref.current) ref.current.style.transform = `scaleX(${duration ? Math.min(1, engine.mediaTime / duration) : 0})`
  })
  return (
    <span className="mini-progress">
      <span ref={ref} />
    </span>
  )
}
