import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Disc3, Grid2X2, Minus, Plus, RotateCcw, Search, ZoomIn, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { DISPLAY_COPY, sized, type AlbumDetail, type Extra } from '../api/client'
import { useT } from '../i18n'
import type { LookFrom } from '../lib/history'
import { useLastingLook } from './useCaseLooks'
import { getCaseSpec } from '../packaging/album'
import type { BookletFormat } from '../packaging/types'
import { foldGrid, getBookletLayout, swapSpreadPairs } from '../packaging/booklet'
import { AIMark } from './AIMark'
import { BookletLoupe, LOUPE_DEFAULT_ZOOM, LOUPE_MAX_ZOOM, LOUPE_MIN_ZOOM } from './BookletLoupe'
import { Foldout } from './Foldout'
import './booklet.css'

export interface Page {
  key: string
  /** the picture as uploaded; pages show a compressed copy, the magnifier this */
  image?: string
  title?: string
  text?: string
  songId?: string
  kind: 'cover' | 'page' | 'back' | 'blank'
  /** the picture is no scan but an image model's work */
  ai?: boolean
}

export function PageFace({ page, album, original = false }: { page?: Page; album: AlbumDetail; original?: boolean }) {
  if (!page || page.kind === 'blank') return <div className="bk-page bk-blank" />
  if (page.image) {
    const copy = sized(page.image, page.kind === 'cover' ? 1200 : DISPLAY_COPY)
    return (
      <div className="bk-page bk-image">
        {original ? (
          // the copy shows until the original is there; of a foldout only what the glass is over loads
          <img src={page.image} loading="lazy" style={{ background: `url("${copy}") center / contain no-repeat` }} alt="" draggable={false} />
        ) : (
          <img src={copy} alt={page.title ?? ''} draggable={false} />
        )}
        {page.text && <div className="bk-caption">{page.text}</div>}
      </div>
    )
  }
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
 * Square CD booklet with real page turns, or a photo book that comes with the
 * album (`extra`), whose pages may have any shape. Wide screens show a two-page spread:
 * spread s has page 2s-1 on the left and 2s on the right; a turning leaf carries
 * the old right page on its front and the next left page on its back.
 * A booklet that opens top to bottom is creased along the bottom of its cover:
 * the spread stacks, page 2s above and 2s-1 below, and leaves swing down over
 * the fold (see swapSpreadPairs for reading order). An accordion that opens
 * that way unfolds downward.
 */
export function BookletReader({
  album,
  start = 0,
  songId,
  extra,
  embedded = false,
  lookFrom,
  onClose,
}: {
  album: AlbumDetail
  start?: number
  songId?: string
  /** read this instead of the booklet */
  extra?: Extra
  embedded?: boolean
  /** where it was opened, for the listening history; none: not recorded */
  lookFrom?: LookFrom
  onClose: () => void
}) {
  const t = useT()
  const turned = useLastingLook(album, 'booklet', lookFrom)
  const format = extra ? (extra.format as BookletFormat) : album.packaging?.bookletFormat
  const id = extra ? `extra-${extra.id}` : album.id
  const first = extra?.pages[0]
  /** width of a page by its height; the booklet's are square */
  const ratio = first?.width && first.height ? Math.max(0.25, Math.min(4, first.width / first.height)) : 1
  const folded = format === 'accordion' || format === 'sheet'
  /** opens top to bottom: leaves swing down, panels unfold downward */
  const top = (extra ? extra.opens : album.packaging?.bookletOpens) === 'top' && format !== 'sheet'
  const reduced = useReducedMotion()
  const pages = useMemo<Page[]>(() => {
    if (extra) return extra.pages.map((p) => ({ key: 'p' + p.id, kind: 'page', image: p.imageUrl, title: p.title, text: p.text, ai: p.ai }))
    const asset = (kind: 'cover' | 'booklet_back') => album.assets.find((a) => a.kind === kind)
    const ps: Page[] = [{ key: 'cover', kind: 'cover', image: album.coverUrl || undefined, ai: asset('cover')?.ai }]
    for (const b of album.booklet) ps.push({ key: 'p' + b.id, kind: 'page', image: b.imageUrl, title: b.title, text: b.text, songId: b.songId, ai: b.ai })
    if (!album.booklet.length) {
      // a generated page with liner notes / the track listing
      const lines = album.discs.flatMap((d) => d.tracks.map((t) => `${album.discs.length > 1 ? d.no + '-' : ''}${t.track}. ${t.title}`))
      ps.push({ key: 'tracks', kind: 'page', title: album.name, text: (album.notes ? album.notes + '\n\n' : '') + lines.join('\n') })
    }
    if (folded) return ps.slice(1)
    const back = getCaseSpec(album.packaging ?? {}).hasPlasticShell ? asset('booklet_back') : undefined
    if (back) ps.push({ key: 'back', kind: 'back', image: back.url, ai: back.ai })
    return ps
  }, [album, extra, folded])

  const [desktop, setDesktop] = useState(() => window.innerWidth > 900)
  useEffect(() => {
    const on = () => setDesktop(window.innerWidth > 900)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const wide = desktop && !folded
  const singleScan = folded && pages.length === 1 && !!pages[0].image
  const grid = singleScan ? foldGrid(format, 1, top) : null
  const count = grid ? grid.columns * grid.rows : pages.length
  const layout = useMemo(() => {
    const physical =
      !wide || pages.at(-1)?.kind !== 'back'
        ? pages
        : getBookletLayout(pages.length).physical.map((i): Page => (i === null ? { kind: 'blank', key: 'inside' } : pages[i]))
    return wide && top ? swapSpreadPairs(physical) : physical
  }, [pages, wide, top])
  const spreads = wide ? Math.floor(layout.length / 2) + 1 : count
  const bound = songId ? layout.findIndex((p) => p.songId === songId) : -1
  const boundSpread = wide && bound >= 0 ? Math.ceil(bound / 2) : bound
  const initial = Math.min(spreads - 1, wide ? Math.ceil(start / 2) : Math.max(0, start - Number(folded)))
  const [spread, setSpread] = useState(boundSpread >= 0 ? boundSpread : initial)
  const [target, setTarget] = useState(spread)
  const [overview, setOverview] = useState(bound < 0 || count === 1)
  const [replay, setReplay] = useState(0)
  const [loupe, setLoupe] = useState(false)
  const [loupeZoom, setLoupeZoom] = useState(LOUPE_DEFAULT_ZOOM)
  const rootRef = useRef<HTMLDivElement>(null)
  const prev = useRef({ id, wide, format, songId })
  useEffect(() => {
    const old = prev.current
    prev.current = { id, wide, format, songId }
    if (old.id !== id || old.format !== format || old.wide !== wide) {
      const next = boundSpread >= 0 ? boundSpread : initial
      setSpread(next)
      setTarget(next)
      setOverview(bound < 0 || count === 1)
      if (old.id !== id) setLoupe(false)
    } else if (old.songId !== songId && boundSpread >= 0) {
      setTarget(boundSpread)
      setOverview(count === 1)
    } else {
      setTarget((i) => Math.min(i, spreads - 1))
      setSpread((i) => Math.min(i, spreads - 1))
    }
  }, [id, wide, format, songId, boundSpread, initial, spreads, count, bound])

  const turn = reduced || spread === target ? null : target > spread ? 'next' : 'prev'
  useEffect(() => {
    if (!wide || reduced) setSpread(target)
  }, [wide, reduced, target])
  const flip = useCallback(
    (dir: 'next' | 'prev') => {
      if (folded && overview && count > 1) {
        setOverview(false)
        setTarget(dir === 'next' ? 0 : count - 1)
      } else {
        const next = target + (dir === 'next' ? 1 : -1)
        if (next < 0 || next >= spreads) return
        setTarget(next)
      }
      turned()
    },
    [folded, overview, count, spreads, target, turned],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, .ui-select, [contenteditable]')) return
      if (e.key === 'Escape' && !embedded) onClose()
      else if (e.shiftKey) return
      else if (e.key === 'ArrowRight' || (top && e.key === 'ArrowDown')) void flip('next')
      else if (e.key === 'ArrowLeft' || (top && e.key === 'ArrowUp')) void flip('prev')
      else return
      if (top) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [embedded, flip, onClose, top])

  const P = (i: number) => (i >= 0 && i < layout.length ? layout[i] : undefined)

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

  const all = folded && overview
  const pageNo = all
    ? count > 1
      ? '1–' + count
      : '1'
    : wide
      ? [P(2 * spread - 1), P(2 * spread)]
          .flatMap((p) => (p && p.kind !== 'blank' ? [pages.indexOf(p) + 1] : []))
          .sort((a, b) => a - b)
          .join('–')
      : String(target + 1)
  // which of the pages in view are no scans: all of them, or these
  const inView = (all ? pages : wide ? [P(2 * spread - 1), P(2 * spread)] : [pages[target]]).filter((p) => p?.image)
  const made = inView.filter((p) => p!.ai).map((p) => pages.indexOf(p!) + 1).sort((a, b) => a - b)
  const closing = turn === 'prev' ? spread - 1 : turn === 'next' ? spread + 1 : spread
  const toggleLabel = t(all ? 'packaging.editor.booklet.focus' : 'packaging.editor.booklet.overview')
  const replayLabel = t('packaging.editor.booklet.replay')
  const loupeLabel = t(loupe ? 'player.booklet.magnifierClose' : 'player.booklet.magnifier')
  const stepLoupeZoom = (delta: number) =>
    setLoupeZoom((z) => Math.round(Math.max(LOUPE_MIN_ZOOM, Math.min(LOUPE_MAX_ZOOM, z + delta)) * 100) / 100)
  const loupeSyncKey = `${id}:${spread}:${target}:${closing}:${overview}:${wide}:${top}:${folded}:${replay}`

  const content = (
    <motion.div
      ref={rootRef}
      className={'bk' + (embedded ? ' embedded' : '') + (folded ? ' folded' : '')}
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
      {folded ? (
        <Foldout
          key={id}
          ratio={ratio}
          format={format}
          top={top}
          count={pages.length}
          singleScan={singleScan}
          focus={overview ? null : target}
          replay={replay}
          renderPage={(i) => <PageFace page={pages[i]} album={album} />}
          select={(i) => {
            turned()
            setOverview(!overview && target === i)
            setTarget(i)
          }}
        />
      ) : (
        <motion.div
          className={'bk-book' + (wide ? ' wide' : '') + (top ? ' top' : '')}
          style={ratio === 1 ? undefined : ({ '--ratio': ratio } as CSSProperties)}
          onClick={(e) => e.stopPropagation()}
          initial={reduced ? false : { scale: 0.85, y: 40, rotateX: 12 }}
          animate={{ scale: 1, y: 0, rotateX: 0 }}
          exit={{ scale: 0.9, y: 30, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 160, damping: 22 }}
        >
          {wide ? (
            <div className={'bk-spread' + (closing === 0 ? ' closed-left' : '') + (closing * 2 === layout.length ? ' closed-right' : '')}>
              <div className="bk-half bk-left" onClick={() => void flip('prev')}>
                {left ? <PageFace page={left} album={album} /> : null}
              </div>
              <div className="bk-half bk-right" onClick={() => void flip('next')}>
                {right ? <PageFace page={right} album={album} /> : null}
              </div>
              {turn && (
                <motion.div
                  key={spread}
                  className="bk-leaf"
                  // a side-bound leaf swings left, one creased at the bottom down, both towards the reader
                  initial={top ? { rotateX: turn === 'next' ? 0 : -180 } : { rotateY: turn === 'next' ? 0 : -180 }}
                  animate={top ? { rotateX: turn === 'next' ? -180 : 0 } : { rotateY: turn === 'next' ? -180 : 0 }}
                  transition={{ duration: Math.abs(target - spread) > 1 ? 0.18 : 0.62, ease: 'easeInOut' }}
                  onAnimationComplete={() => setSpread(spread + (turn === 'next' ? 1 : -1))}
                >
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
                key={target}
                initial={reduced ? false : top ? { opacity: 0, rotateX: turn === 'prev' ? -88 : 88 } : { opacity: 0, rotateY: turn === 'prev' ? -88 : 88 }}
                animate={top ? { y: 0, opacity: 1, rotateX: 0 } : { x: 0, opacity: 1, rotateY: 0 }}
                transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                drag={top ? 'y' : 'x'}
                dragConstraints={top ? { top: 0, bottom: 0 } : { left: 0, right: 0 }}
                dragElastic={0.4}
                onDragEnd={(_, i) => {
                  const d = top ? i.offset.y : i.offset.x
                  if (d < -60) void flip('next')
                  else if (d > 60) void flip('prev')
                }}
                style={{ width: '100%', height: '100%', transformOrigin: top ? 'center bottom' : 'left center' }}
              >
                <PageFace page={pages[target]} album={album} />
              </motion.div>
            </div>
          )}
        </motion.div>
      )}
      <AnimatePresence>
        {loupe && (
          <BookletLoupe
            rootRef={rootRef}
            album={album}
            pages={pages}
            folded={folded}
            format={format}
            wide={wide}
            top={top}
            singleScan={singleScan}
            left={left}
            right={right}
            activePage={pages[target]}
            closed={closing === 0 || closing * 2 === layout.length}
            zoom={loupeZoom}
            onZoomChange={setLoupeZoom}
            onClose={() => setLoupe(false)}
            syncKey={loupeSyncKey}
          />
        )}
      </AnimatePresence>
      <div className="bk-nav" onClick={(e) => e.stopPropagation()}>
        <button
          className="icon-btn"
          onClick={() => void flip('prev')}
          disabled={count === 1 || (!all && target <= 0)}
          aria-label={t('player.booklet.prevPage')}
        >
          {top ? <ChevronUp size={22} /> : <ChevronLeft size={22} />}
        </button>
        <span className="bk-count">
          {pageNo} / {count}
        </span>
        {made.length > 0 && <AIMark where={made.length < inView.length ? t('packaging.ai.pages', { no: made.join(', ') }) : undefined} />}
        <button
          className="icon-btn"
          onClick={() => void flip('next')}
          disabled={count === 1 || (!all && target >= spreads - 1)}
          aria-label={t('player.booklet.nextPage')}
        >
          {top ? <ChevronDown size={22} /> : <ChevronRight size={22} />}
        </button>
        <button
          className={'icon-btn' + (loupe ? ' on' : '')}
          aria-pressed={loupe}
          aria-label={loupeLabel}
          title={loupeLabel}
          onClick={() => setLoupe((on) => !on)}
        >
          <Search size={19} />
        </button>
        {loupe && (
          <div className="bk-loupe-zoom" role="group" aria-label={t('packaging.caseActions.zoomScale')}>
            <button
              className="icon-btn sm"
              disabled={loupeZoom <= LOUPE_MIN_ZOOM}
              aria-label={t('packaging.caseActions.zoomOut')}
              title={t('packaging.caseActions.zoomOut')}
              onClick={() => stepLoupeZoom(-0.5)}
            >
              <Minus size={14} />
            </button>
            <span className="bk-loupe-zoom-val">{loupeZoom.toFixed(1)}×</span>
            <button
              className="icon-btn sm"
              disabled={loupeZoom >= LOUPE_MAX_ZOOM}
              aria-label={t('packaging.caseActions.zoomIn')}
              title={t('packaging.caseActions.zoomIn')}
              onClick={() => stepLoupeZoom(0.5)}
            >
              <Plus size={14} />
            </button>
          </div>
        )}
        {folded && count > 1 && (
          <button className="icon-btn" aria-label={toggleLabel} title={toggleLabel} onClick={() => setOverview(!overview)}>
            {all ? <ZoomIn size={19} /> : <Grid2X2 size={19} />}
          </button>
        )}
        {folded && !reduced && (
          <button
            className="icon-btn"
            aria-label={replayLabel}
            title={replayLabel}
            onClick={() => {
              setOverview(true)
              setReplay(replay + 1)
            }}
          >
            <RotateCcw size={18} />
          </button>
        )}
        {boundSpread >= 0 && (target !== boundSpread || (all && count > 1)) && (
          <button
            className="bk-jump"
            onClick={() => {
              setOverview(false)
              setTarget(boundSpread)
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
