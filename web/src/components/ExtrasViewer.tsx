import { motion, useReducedMotion } from 'motion/react'
import { ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { DISPLAY_COPY, sized, type AlbumDetail, type BookletPage, type Extra } from '../api/client'
import { useT } from '../i18n'
import { cardsOf, extraName, shownExtras } from '../lib/extras'
import { AIMark } from './AIMark'
import { BookletReader } from './BookletReader'
import './extras.css'

/**
 * Looking through what else came with the album: photo books turn their pages
 * like the booklet, cards and tickets are turned over. A strip below changes
 * from one thing to the next.
 */
export function ExtrasViewer({ album, start, onClose }: { album: AlbumDetail; /** id of the extra shown first */ start?: number; onClose: () => void }) {
  const t = useT()
  const extras = shownExtras(album)
  const [id, setId] = useState(start)
  const extra = extras.find((x) => x.id === id) ?? extras[0]
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const prior = document.activeElement
    root.current?.focus({ preventScroll: true })
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!extra) return null
  const kind = t(`packaging.extras.kinds.${extra.kind}`)
  return createPortal(
    <motion.div
      ref={root}
      className="xv"
      role="dialog"
      aria-modal="true"
      aria-label={t('packaging.extras.title')}
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onKeyDown={(e) => {
        // the space bar presses the focused button; it must not stop the music too
        if (e.key === ' ' && (e.target as Element).closest('button')) e.stopPropagation()
      }}
    >
      <header className="xv-head">
        <div>
          <b>{extraName(extra, t)}</b>
          {extra.title && <span>{kind}</span>}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={22} />
        </button>
      </header>
      <div className="xv-stage">
        {extra.format === 'card' ? (
          <Cards key={extra.id} extra={extra} />
        ) : (
          <BookletReader key={extra.id} album={album} extra={extra} embedded onClose={onClose} />
        )}
      </div>
      {extras.length > 1 && (
        <div className="xv-strip" role="group" aria-label={t('packaging.extras.title')}>
          {extras.map((x) => (
            <button key={x.id} type="button" className={x === extra ? 'on' : ''} aria-pressed={x === extra} onClick={() => setId(x.id)}>
              <img src={sized(x.pages.find((p) => p.imageUrl)!.imageUrl, 200)} alt="" draggable={false} />
              <span>{extraName(x, t)}</span>
            </button>
          ))}
        </div>
      )}
    </motion.div>,
    document.body,
  )
}

const shape = (p: BookletPage) => (p.width && p.height ? p.width / p.height : 1)

function Cards({ extra }: { extra: Extra }) {
  const t = useT()
  const reduced = useReducedMotion()
  const cards = cardsOf(extra)
  const [at, setAt] = useState(0)
  /** half turns so far: it goes on round rather than back */
  const [turns, setTurns] = useState(0)
  const touch = useRef<number>(undefined)
  const { front, back } = cards[Math.min(at, cards.length - 1)]
  const shown = turns % 2 && back ? back : front

  const go = (to: number) => {
    if (to < 0 || to >= cards.length) return
    setAt(to)
    setTurns(0)
  }
  const flip = () => back && setTurns(turns + 1)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(at + 1)
      else if (e.key === 'ArrowLeft') go(at - 1)
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') flip()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const ratio = shape(front)
  const face = (p: BookletPage, side: 'front' | 'back') => (
    // a side scanned in another shape is shown whole rather than cropped
    <span className={'xv-face ' + side + (Math.abs(Math.log(shape(p) / ratio)) > 0.08 ? ' whole' : '')}>
      <img src={sized(p.imageUrl, DISPLAY_COPY)} alt={p.title || t(side === 'front' ? 'packaging.extras.front' : 'packaging.extras.back', { no: at + 1 })} draggable={false} />
    </span>
  )
  const label = t('packaging.extras.flip')

  return (
    <>
      <div
        className="xv-table"
        style={{ '--ratio': ratio } as CSSProperties}
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - (touch.current ?? e.changedTouches[0].clientX)
          if (Math.abs(dx) > 55) go(at + (dx < 0 ? 1 : -1))
        }}
      >
        <motion.div
          key={front.id}
          className="xv-tilt"
          initial={reduced ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 220, damping: 26 }}
          onPointerMove={(e) => {
            if (reduced || e.pointerType !== 'mouse') return
            const box = e.currentTarget.getBoundingClientRect()
            e.currentTarget.style.setProperty('--tilt-y', ((e.clientX - box.left) / box.width - 0.5) * 14 + 'deg')
            e.currentTarget.style.setProperty('--tilt-x', (0.5 - (e.clientY - box.top) / box.height) * 10 + 'deg')
          }}
          onPointerLeave={(e) => {
            e.currentTarget.style.removeProperty('--tilt-x')
            e.currentTarget.style.removeProperty('--tilt-y')
          }}
        >
          <div className="xv-lean">
            <motion.button
              type="button"
              className="xv-card"
              disabled={!back}
              aria-label={label}
              data-side={shown === front ? 'front' : 'back'}
              initial={false}
              animate={{ rotateY: turns * 180 }}
              transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 16 }}
              onClick={flip}
            >
              {face(front, 'front')}
              {back && face(back, 'back')}
            </motion.button>
          </div>
        </motion.div>
      </div>
      {(shown.title || shown.text) && (
        <p className="xv-caption">
          {shown.title && <b>{shown.title}</b>} {shown.text}
        </p>
      )}
      <div className="bk-nav">
        {cards.length > 1 && (
          <button className="icon-btn" disabled={at === 0} onClick={() => go(at - 1)} aria-label={t('packaging.extras.prev')}>
            <ChevronLeft size={22} />
          </button>
        )}
        {cards.length > 1 && (
          <span className="bk-count">
            {at + 1} / {cards.length}
          </span>
        )}
        {cards.length > 1 && (
          <button className="icon-btn" disabled={at === cards.length - 1} onClick={() => go(at + 1)} aria-label={t('packaging.extras.next')}>
            <ChevronRight size={22} />
          </button>
        )}
        {shown.ai && <AIMark />}
        {back && (
          <button className="bk-jump" onClick={flip}>
            <RefreshCw size={14} /> {label}
          </button>
        )}
      </div>
    </>
  )
}
