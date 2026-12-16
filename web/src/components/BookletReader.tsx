import { motion, useAnimationControls } from 'motion/react'
import { ChevronLeft, ChevronRight, Disc3, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { sized, type AlbumDetail } from '../api/client'
import { useT } from '../i18n'
import type { LookFrom } from '../lib/history'
import { useLastingLook } from './useCaseLooks'
import './booklet.css'

interface Page {
  key: string
  image?: string
  title?: string
  text?: string
  songId?: string
  kind: 'cover' | 'page' | 'back' | 'blank'
}

function PageFace({ page, album }: { page?: Page; album: AlbumDetail }) {
  if (!page || page.kind === 'blank') return <div className="bk-page bk-blank" />
  if (page.image)
    return (
      <div className="bk-page bk-image">
        <img src={page.image} alt={page.title ?? ''} draggable={false} />
        {page.text && <div className="bk-caption">{page.text}</div>}
      </div>
    )
  if (page.kind === 'cover')
    return (
      <div className="bk-page bk-gen">
        <div className="bk-gen-title">{album.name}</div>
        <div className="bk-gen-artist">{album.artist}</div>
      </div>
    )
  return (
    <div className="bk-page bk-text">
      {page.title && <h3>{page.title}</h3>}
      <div className="bk-text-body">{page.text}</div>
    </div>
  )
}

/**
 * Square CD booklet with real page turns. Wide screens show a two-page spread:
 * spread s has page 2s-1 on the left and 2s on the right; a turning leaf carries
 * the old right page on its front and the next left page on its back.
 */
export function BookletReader({
  album,
  start = 0,
  songId,
  embedded = false,
  lookFrom,
  onClose,
}: {
  album: AlbumDetail
  start?: number
  songId?: string
  embedded?: boolean
  /** where it was opened, for the listening history; none: not recorded */
  lookFrom?: LookFrom
  onClose: () => void
}) {
  const t = useT()
  const turned = useLastingLook(album, 'booklet', lookFrom)
  const pages = useMemo<Page[]>(() => {
    const ps: Page[] = [{ key: 'cover', kind: 'cover', image: sized(album.coverUrl, 1200) }]
    for (const b of album.booklet)
      ps.push({ key: 'p' + b.id, kind: 'page', image: b.imageUrl, title: b.title, text: b.text, songId: b.songId })
    if (!album.booklet.length) {
      // a generated page with liner notes / the track listing
      const lines = album.discs.flatMap((d) => d.tracks.map((t) => `${album.discs.length > 1 ? d.no + '-' : ''}${t.track}. ${t.title}`))
      ps.push({ key: 'tracks', kind: 'page', title: album.name, text: (album.notes ? album.notes + '\n\n' : '') + lines.join('\n') })
    }
    if (album.backUrl) ps.push({ key: 'back', kind: 'back', image: album.backUrl })
    return ps
  }, [album])

  const [wide, setWide] = useState(() => window.innerWidth > 900)
  useEffect(() => {
    const on = () => setWide(window.innerWidth > 900)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  const spreads = wide ? Math.floor(pages.length / 2) + 1 : pages.length
  const spreadForPage = useCallback(
    (pageIndex: number) => Math.max(0, Math.min(wide ? Math.ceil(pageIndex / 2) : pageIndex, spreads - 1)),
    [spreads, wide],
  )

  const boundPageIndex = useMemo(() => {
    if (!songId) return -1
    return pages.findIndex((p) => p.songId === songId)
  }, [pages, songId])
  const boundSpread = boundPageIndex >= 0 ? spreadForPage(boundPageIndex) : -1

  const [spread, setSpread] = useState(() => spreadForPage(boundPageIndex >= 0 ? boundPageIndex : start))
  const [turn, setTurn] = useState<null | 'next' | 'prev'>(null)
  const leaf = useAnimationControls()
  const busy = useRef(false)

  // Keep spread in bounds when viewport switches between wide/single or album changes.
  useEffect(() => {
    setTurn(null)
    busy.current = false
    setSpread((s) => Math.min(s, spreads - 1))
  }, [spreads])

  // Auto-navigate when the bound song or album changes.
  const prevTarget = useRef({ albumId: album.id, songId })
  useEffect(() => {
    const prev = prevTarget.current
    if (prev.albumId === album.id && prev.songId === songId) return
    prevTarget.current = { albumId: album.id, songId }
    setTurn(null)
    busy.current = false
    if (boundSpread >= 0) setSpread(boundSpread)
    else if (prev.albumId !== album.id) setSpread(spreadForPage(start))
  }, [album.id, songId, boundSpread, start, spreadForPage])

  const flip = useCallback(
    async (dir: 'next' | 'prev') => {
      if (busy.current) return
      if (dir === 'next' && spread >= spreads - 1) return
      if (dir === 'prev' && spread <= 0) return
      busy.current = true
      turned()
      if (!wide) {
        setTurn(dir)
        setSpread((s) => s + (dir === 'next' ? 1 : -1))
        busy.current = false
        return
      }
      setTurn(dir)
      leaf.set({ rotateY: dir === 'next' ? 0 : -180 })
      await leaf.start({ rotateY: dir === 'next' ? -180 : 0 }, { type: 'spring', stiffness: 70, damping: 16, mass: 0.9 })
      setSpread((s) => s + (dir === 'next' ? 1 : -1))
      setTurn(null)
      busy.current = false
    },
    [leaf, spread, spreads, wide, turned],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, .ui-select, [contenteditable]')) return
      if (e.key === 'Escape' && !embedded) onClose()
      else if (e.key === 'ArrowRight' && !e.shiftKey) void flip('next')
      else if (e.key === 'ArrowLeft' && !e.shiftKey) void flip('prev')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [embedded, flip, onClose])

  const P = (i: number) => (i >= 0 && i < pages.length ? pages[i] : undefined)

  let left: Page | undefined, right: Page | undefined, leafFront: Page | undefined, leafBack: Page | undefined
  if (wide) {
    const s = spread
    if (turn === 'next') {
      left = P(2 * s - 1)
      right = P(2 * s + 2)
      leafFront = P(2 * s)
      leafBack = P(2 * s + 1)
    } else if (turn === 'prev') {
      left = P(2 * s - 3)
      right = P(2 * s)
      leafFront = P(2 * s - 2)
      leafBack = P(2 * s - 1)
    } else {
      left = P(2 * s - 1)
      right = P(2 * s)
    }
  }

  const pageNo = wide ? [2 * spread - 1, 2 * spread].filter((i) => i >= 0 && i < pages.length).map((i) => i + 1).join('–') : String(spread + 1)

  const content = (
    <motion.div
      className={'bk' + (embedded ? ' embedded' : '')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={embedded ? undefined : onClose}
    >
      {!embedded && (
        <button className="icon-btn bk-close" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={22} />
        </button>
      )}
      <motion.div
        className={'bk-book' + (wide ? ' wide' : '')}
        onClick={(e) => e.stopPropagation()}
        initial={{ scale: 0.85, y: 40, rotateX: 12 }}
        animate={{ scale: 1, y: 0, rotateX: 0 }}
        exit={{ scale: 0.9, y: 30, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 160, damping: 22 }}
      >
        {wide ? (
          <div className={'bk-spread' + (spread === 0 && !turn ? ' closed-left' : '') + (!right && !turn ? ' closed-right' : '')}>
            <div className="bk-half bk-left" onClick={() => void flip('prev')}>
              {left ? <PageFace page={left} album={album} /> : null}
            </div>
            <div className="bk-half bk-right" onClick={() => void flip('next')}>
              {right ? <PageFace page={right} album={album} /> : null}
            </div>
            {turn && (
              <motion.div className="bk-leaf" animate={leaf} initial={{ rotateY: turn === 'next' ? 0 : -180 }}>
                <div className="bk-leaf-face front">
                  <PageFace page={leafFront} album={album} />
                  <div className="bk-leaf-shade" />
                </div>
                <div className="bk-leaf-face back">
                  <PageFace page={leafBack} album={album} />
                  <div className="bk-leaf-shade" />
                </div>
              </motion.div>
            )}
            <div className="bk-gutter" />
          </div>
        ) : (
          <div className="bk-single">
            <motion.div
              key={spread}
              initial={{ x: turn === 'prev' ? -60 : 60, opacity: 0, rotateY: turn === 'prev' ? 20 : -20 }}
              animate={{ x: 0, opacity: 1, rotateY: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.4}
              onDragEnd={(_, i) => {
                if (i.offset.x < -60) void flip('next')
                else if (i.offset.x > 60) void flip('prev')
              }}
              style={{ width: '100%', height: '100%' }}
            >
              <PageFace page={pages[spread]} album={album} />
            </motion.div>
          </div>
        )}
      </motion.div>
      <div className="bk-nav" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn" onClick={() => void flip('prev')} disabled={spread <= 0} aria-label={t('player.booklet.prevPage')}>
          <ChevronLeft size={22} />
        </button>
        <span className="bk-count">
          {pageNo} / {pages.length}
        </span>
        <button className="icon-btn" onClick={() => void flip('next')} disabled={spread >= spreads - 1} aria-label={t('player.booklet.nextPage')}>
          <ChevronRight size={22} />
        </button>
        {boundSpread >= 0 && spread !== boundSpread && (
          <button
            className="bk-jump"
            onClick={() => {
              setTurn(null)
              busy.current = false
              setSpread(boundSpread)
            }}
          >
            <Disc3 size={14} /> {t('player.booklet.jumpToCurrentSong')}
          </button>
        )}
      </div>
    </motion.div>
  )

  return embedded ? content : createPortal(content, document.body)
}
