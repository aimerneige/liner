import { motion, useAnimate } from 'motion/react'
import { Disc3, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { printedCover, sized, type Album } from '../api/client'
import { useT } from '../i18n'
import { samplePicture } from '../lib/caseColor'
import { fmtLong } from '../lib/format'
import { reducedMotion } from '../lib/motion'
import type { BoxEntry } from '../lib/shelf'
import { caseColors } from '../packaging/liner'
import { usePlayer } from '../store/player'
import { BOX_HEIGHT_MM, BOX_WALL_MM, BoxPrint, boxArtist, boxCover, boxWidthMm } from './BoxPrint'
import { ShelfLens } from './CabinetControls'
import { useSpine } from './useSpine'
import './caseviewer.css'

interface Props {
  box: BoxEntry
  /** where the box stood; it comes out of and goes back to it */
  from: DOMRect
  /** look up its place when putting it back */
  findSlot: () => DOMRect | undefined
  /** an album to take out as soon as the box is open */
  pull?: string
  /** the album that is out of the box at the moment */
  taken?: string
  onTake: (album: Album, el: HTMLElement) => void
  onClosed: () => void
}

/** Pixels per mm that let the box and its open lid fit into the frame. */
function useBoxScale(frame: RefObject<HTMLElement | null>, widthMm: number) {
  const [mm, setMm] = useState(0)
  useLayoutEffect(() => {
    const el = frame.current
    if (!el) return
    const measure = () => setMm(Math.max(0.4, Math.min(3.4, el.clientWidth / (widthMm * 1.06), el.clientHeight / (BOX_HEIGHT_MM * 1.44))))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [frame, widthMm])
  return mm
}

/**
 * A box set taken off the shelf: it comes forward, its lid opens, and the cases
 * stand in it side by side. Taking one out opens that album's own viewer,
 * which puts the case back into the box; then the box goes back to the shelf.
 */
export function BoxViewer({ box, from, findSlot, pull, taken, onTake, onClosed }: Props) {
  const t = useT()
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const frame = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const widthMm = boxWidthMm(box.albums)
  const mm = useBoxScale(frame, widthMm)
  const ready = mm > 0
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const artist = boxArtist(box)
  // the board goes with what is printed on it
  const [color, setColor] = useState(() => caseColors(boxCover(box)).color)
  useEffect(() => {
    let alive = true
    void samplePicture(box.image).then((c) => alive && c && setColor(c.color))
    return () => {
      alive = false
    }
  }, [box.image])

  useLayoutEffect(() => {
    const prior = document.activeElement
    scope.current.closest<HTMLElement>('.cv')?.focus({ preventScroll: true })
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true })
    }
  }, [scope])

  useLayoutEffect(() => {
    if (!ready) return
    if (reducedMotion()) {
      setOpen(true)
      return
    }
    const to = scope.current.getBoundingClientRect()
    const flight = animate(
      scope.current,
      {
        x: [from.x + from.width / 2 - (to.x + to.width / 2), 0],
        y: [from.y + from.height / 2 - (to.y + to.height / 2), 0],
        scale: [from.height / to.height, 1],
      },
      { type: 'spring', stiffness: 170, damping: 24, mass: 0.9 },
    )
    const timer = window.setTimeout(() => setOpen(true), 420)
    return () => {
      window.clearTimeout(timer)
      flight.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const spineOf = (id: string) => row.current?.querySelector<HTMLElement>(`[data-spine="${CSS.escape(id)}"]`)
  const take = (album: Album) => {
    const el = spineOf(album.id)
    if (el && open && !closing && !taken) onTake(album, el)
  }

  // asked for from the album page: straight on to the case once the lid is up
  const wanted = useRef(pull)
  const takeRef = useRef(take)
  takeRef.current = take
  useEffect(() => {
    const album = open && box.albums.find((a) => a.id === wanted.current)
    if (!album) return
    const timer = window.setTimeout(() => {
      wanted.current = undefined
      takeRef.current(album)
    }, reducedMotion() ? 0 : 520)
    return () => window.clearTimeout(timer)
  }, [open, box])

  // the case is back in the box: go on from there with the keyboard
  const last = useRef<string>(undefined)
  useEffect(() => {
    if (!taken && last.current) spineOf(last.current)?.focus({ preventScroll: true })
    last.current = taken
  }, [taken])

  const leaving = useRef(false)
  const close = async () => {
    if (leaving.current) return
    leaving.current = true
    setClosing(true)
    setOpen(false)
    const el = scope.current
    if (!reducedMotion()) {
      await new Promise((resolve) => window.setTimeout(resolve, 380))
      if (!el.isConnected) return
      const slot = findSlot() ?? from
      const at = el.getBoundingClientRect()
      await animate(
        el,
        { x: slot.x + slot.width / 2 - (at.x + at.width / 2), y: slot.y + slot.height / 2 - (at.y + at.height / 2), scale: slot.height / at.height },
        { type: 'spring', stiffness: 220, damping: 29 },
      )
    }
    onClosed()
  }

  // lyrics come up over the page: nothing stays out of the cabinet behind them
  const npOpen = usePlayer((s) => s.nowPlayingOpen)
  useEffect(() => {
    if (npOpen) void close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [npOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the case taken out comes first
      if (e.key === 'Escape' && !taken && !e.defaultPrevented) void close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return createPortal(
    <div
      className={'cv bx' + (closing ? ' closing' : '')}
      role="dialog"
      tabIndex={-1}
      aria-label={box.name || t('library.cabinet.box')}
      inert={!!taken}
      onKeyDown={(e) => {
        if (e.key === ' ' && (e.target as Element).closest('button')) e.stopPropagation()
      }}
      style={{ '--cv-bg': color } as CSSProperties}
    >
      <motion.div
        className="cv-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: closing ? 0 : 1 }}
        transition={{ duration: closing ? 0.5 : 0.35, delay: closing ? 0.25 : 0 }}
        onClick={() => void close()}
      />
      <div className="cv-stage">
        <div ref={frame} className="cv-frame bx-frame">
          <div
            ref={scope}
            className={'bx-box' + (open ? ' open' : '')}
            style={{ '--mm': `${mm}px`, '--box-w': widthMm, '--box-h': BOX_HEIGHT_MM, '--wall': BOX_WALL_MM, '--sbg': color } as CSSProperties}
          >
            {ready && (
              <>
                <div className="bx-in">
                  <div ref={row} className="shelf bx-row" inert={!open}>
                    {open && !taken && <ShelfLens root={row} albums={box.albums} />}
                    {box.albums.map((a) => (
                      <BoxedSpine key={a.id} album={a} taken={taken === a.id} playing={nowAlbum === a.id} onTake={take} />
                    ))}
                  </div>
                </div>
                <div className="bx-lid" aria-hidden="true">
                  <BoxPrint box={box} mm={widthMm} />
                  <span className="bx-lid-in" />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <motion.aside
        className="cv-panel"
        initial={{ opacity: 0, y: 24 }}
        animate={closing ? { opacity: 0, y: 24 } : { opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 28, delay: closing ? 0 : 0.35 }}
      >
        <div className="cv-head">
          <div className="cv-titles">
            <div className="cv-kicker">
              <span>{t('library.cabinet.box')}</span>
              <span>{t('library.cabinet.count', { count: box.albums.length })}</span>
              <span>{fmtLong(box.albums.reduce((s, a) => s + a.duration, 0))}</span>
            </div>
            <h2 className="cv-title">{box.name || t('library.cabinet.box')}</h2>
            {artist && <div className="cv-artist">{artist}</div>}
          </div>
          <button className="icon-btn" onClick={() => void close()} aria-label={t('packaging.caseActions.putBackInCabinet')}>
            <X size={18} />
          </button>
        </div>
        <ol className="cv-tracks bx-list">
          {box.albums.map((a) => {
            const src = sized(printedCover(a), 96)
            return (
              <li key={a.id} className={nowAlbum === a.id ? 'on' : ''}>
                <button type="button" onClick={() => take(a)} disabled={!open} title={t('library.cabinet.pullOut', { name: a.name })}>
                  {src ? <img src={src} loading="lazy" alt="" /> : <Disc3 size={18} />}
                  <span>
                    <b>{a.name}</b>
                    {!artist && <i>{a.artist}</i>}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </motion.aside>
    </div>,
    document.body,
  )
}

function BoxedSpine({ album, taken, playing, onTake }: { album: Album; taken: boolean; playing: boolean; onTake: (album: Album) => void }) {
  const t = useT()
  const ref = useRef<HTMLButtonElement>(null)
  const { thickMm, caseType, vars, face } = useSpine(album, ref)
  return (
    <div className="spine-slot" data-case-type={caseType} style={{ '--thick-mm': thickMm } as CSSProperties}>
      <button
        ref={ref}
        type="button"
        data-spine={album.id}
        data-case-type={caseType}
        className={'spine' + (playing ? ' playing' : '') + (taken ? ' pulled' : '')}
        style={vars}
        onClick={() => onTake(album)}
        aria-label={t('library.cabinet.pullOut', { name: album.name })}
      >
        {face}
        <span className="spine-hit" aria-hidden="true" />
      </button>
    </div>
  )
}
