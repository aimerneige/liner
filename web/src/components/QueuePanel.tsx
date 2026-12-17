import { motion } from 'motion/react'
import { Trash2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { sized } from '../api/client'
import { useT } from '../i18n'
import { fmtTime } from '../lib/format'
import { usePlayer } from '../store/player'
import { Cover } from './Cover'

export function QueuePanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playing = usePlayer((s) => s.playing)
  const P = usePlayer.getState()
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    list.current?.querySelector('.q-item.current')?.scrollIntoView({ block: 'center' })
    // NowPlaying handles its own Escape; native sheets get a cancel event.
    if (list.current?.closest('.np, dialog')) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <motion.aside
      className="queue"
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
    >
      <div className="q-head">
        <strong>{t('player.queue.title')}</strong>
        <span className="faint">{t('player.queue.count', { count: queue.length })}</span>
        <span className="spacer" />
        <button className="btn sm ghost" onClick={P.clear} disabled={!queue.length}>
          <Trash2 size={14} /> {t('player.queue.clear')}
        </button>
        <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={16} />
        </button>
      </div>
      <div className="q-list" ref={list}>
        {queue.map((s, i) => (
          <motion.div
            layout
            key={s.id + ':' + i}
            className={'q-item' + (i === index ? ' current' : '') + (i < index ? ' past' : '')}
            onClick={() => P.jump(i)}
          >
            <Cover src={sized(s.coverUrl, 80)} className="q-cover" />
            <div className="q-meta">
              <div className="q-title">{s.title}</div>
              <div className="q-artist">{s.artist}</div>
            </div>
            {i === index && <Bars playing={playing} />}
            <span className="q-dur">{fmtTime(s.duration)}</span>
            <button
              className="icon-btn sm q-rm"
              onClick={(e) => {
                e.stopPropagation()
                P.removeAt(i)
              }}
              aria-label={t('common.actions.remove')}
            >
              <X size={14} />
            </button>
          </motion.div>
        ))}
        {!queue.length && <div className="empty">{t('player.queue.empty')}</div>}
      </div>
    </motion.aside>
  )
}

export function Bars({ playing }: { playing: boolean }) {
  return (
    <span className={'eq' + (playing ? ' on' : '')} aria-hidden>
      <i />
      <i />
      <i />
    </span>
  )
}
