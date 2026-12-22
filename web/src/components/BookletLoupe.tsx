import { motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { AlbumDetail } from '../api/client'
import { useT } from '../i18n'
import { foldGrid } from '../packaging/booklet'
import type { BookletFormat } from '../packaging/types'
import { PageFace, type Page } from './BookletReader'

export const LOUPE_MIN_ZOOM = 1.8
export const LOUPE_MAX_ZOOM = 5.0
export const LOUPE_DEFAULT_ZOOM = 2.5

interface TargetMetrics {
  relLeft: number
  relTop: number
  width: number
  height: number
  textScale: number
  rootW: number
  rootH: number
  focusX: number
  focusY: number
}

interface Props {
  rootRef: React.RefObject<HTMLDivElement | null>
  album: AlbumDetail
  pages: Page[]
  folded: boolean
  format?: BookletFormat
  wide: boolean
  top: boolean
  singleScan: boolean
  left?: Page
  right?: Page
  activePage?: Page
  closed: boolean
  zoom: number
  onZoomChange: (zoom: number) => void
  onClose: () => void
  syncKey: string
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const roundZoom = (v: number) => Math.round(clamp(v, LOUPE_MIN_ZOOM, LOUPE_MAX_ZOOM) * 100) / 100

/**
 * Physical optical magnifying glass for the booklet reader.
 * Renders a native-resolution mirror of the active booklet spread, single page,
 * or unfolded sheet inside a circular glass lens framed by brushed brass and a
 * turned walnut handle. Dragging updates transforms directly via refs for smooth
 * 60/120fps motion with zero React re-renders per frame.
 */
export function BookletLoupe({
  rootRef,
  album,
  pages,
  folded,
  format,
  wide,
  top,
  singleScan,
  left,
  right,
  activePage,
  closed,
  zoom,
  onZoomChange,
  onClose,
  syncKey,
}: Props) {
  const t = useT()
  const uid = useId().replace(/:/g, '')
  const reduced = useReducedMotion()

  const posElRef = useRef<HTMLDivElement>(null)
  const worldElRef = useRef<HTMLDivElement>(null)
  const bodyElRef = useRef<HTMLDivElement>(null)

  const posRef = useRef<{ x: number; y: number } | null>(null)
  const metricsRef = useRef<TargetMetrics | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const onZoomChangeRef = useRef(onZoomChange)
  onZoomChangeRef.current = onZoomChange

  const [dragging, setDragging] = useState(false)
  const [lensDia, setLensDia] = useState(() => (window.innerWidth <= 900 ? 164 : 204))
  const lensDiaRef = useRef(lensDia)
  lensDiaRef.current = lensDia

  useEffect(() => {
    const onResize = () => setLensDia(window.innerWidth <= 900 ? 164 : 204)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Dismiss magnifier first on Escape (capture phase so BookletReader / NowPlaying / ExtrasViewer don't also close).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, .ui-select, [contenteditable]')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        onClose()
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        onZoomChangeRef.current(roundZoom(zoomRef.current + 0.5))
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault()
        onZoomChangeRef.current(roundZoom(zoomRef.current - 0.5))
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const grid = folded ? foldGrid(format === 'sheet' ? 'sheet' : 'accordion', pages.length, top) : null
  const gridColumns = grid?.columns ?? 0

  const applyTransform = useCallback(() => {
    const posEl = posElRef.current
    const worldEl = worldElRef.current
    const pos = posRef.current
    const m = metricsRef.current
    if (!posEl || !pos) return

    posEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`
    if (!worldEl || !m) return

    const z = zoomRef.current
    const r = lensDiaRef.current / 2
    const u = pos.x - m.relLeft
    const v = pos.y - m.relTop
    const tx = r - u * z
    const ty = r - v * z

    worldEl.style.width = `${m.width * z}px`
    worldEl.style.height = `${m.height * z}px`
    worldEl.style.setProperty('--lz', String(m.textScale * z))
    worldEl.style.transform = `translate3d(${tx}px, ${ty}px, 0)`
  }, [])

  const measure = useCallback(
    (recenterIfMissing = false) => {
      const root = rootRef.current
      if (!root) return
      const rootRect = root.getBoundingClientRect()
      if (!rootRect.width || !rootRect.height) return

      let targetRect: DOMRect | null = null
      let textScale = 1
      let focusRect: DOMRect | null = null

      if (folded) {
        const panels = root.querySelectorAll<HTMLElement>('.bk-panel')
        const paper = root.querySelector<HTMLElement>('.bk-paper')
        if (panels.length > 0) {
          const first = panels[0].getBoundingClientRect()
          const last = panels[panels.length - 1].getBoundingClientRect()
          const minL = Math.min(first.left, last.left)
          const minT = Math.min(first.top, last.top)
          const maxR = Math.max(first.right, last.right)
          const maxB = Math.max(first.bottom, last.bottom)
          targetRect = new DOMRect(minL, minT, Math.max(1, maxR - minL), Math.max(1, maxB - minT))
          focusRect = targetRect
          if (paper && paper.offsetWidth > 0 && gridColumns > 0) {
            textScale = targetRect.width / gridColumns / paper.offsetWidth
          }
        }
      } else if (wide) {
        const spreadEl = root.querySelector<HTMLElement>('.bk-spread')
        if (spreadEl) {
          targetRect = spreadEl.getBoundingClientRect()
          if (!left && right) {
            focusRect = root.querySelector<HTMLElement>('.bk-right')?.getBoundingClientRect() ?? targetRect
          } else if (left && !right) {
            focusRect = root.querySelector<HTMLElement>('.bk-left')?.getBoundingClientRect() ?? targetRect
          } else {
            focusRect = targetRect
          }
        }
      } else {
        const singleEl = root.querySelector<HTMLElement>('.bk-single')
        if (singleEl) {
          targetRect = singleEl.getBoundingClientRect()
          focusRect = targetRect
        }
      }

      if (!targetRect || !targetRect.width || !targetRect.height) return

      const f = focusRect ?? targetRect
      const bothSpreadPages = !folded && wide && !!left && !!right
      const focusX =
        bothSpreadPages && !top
          ? targetRect.left - rootRect.left + targetRect.width * 0.3
          : f.left - rootRect.left + f.width / 2
      const focusY =
        bothSpreadPages && top
          ? targetRect.top - rootRect.top + targetRect.height * 0.3
          : f.top - rootRect.top + f.height * 0.44
      const metrics: TargetMetrics = {
        relLeft: targetRect.left - rootRect.left,
        relTop: targetRect.top - rootRect.top,
        width: targetRect.width,
        height: targetRect.height,
        textScale,
        rootW: rootRect.width,
        rootH: rootRect.height,
        focusX,
        focusY,
      }
      metricsRef.current = metrics

      // Sync exact rendered image boxes for non-folded pages so images smaller than the page
      // or capped by natural size match 1:1 under magnification.
      const worldEl = worldElRef.current
      if (worldEl && !folded) {
        const z = zoomRef.current
        const syncSlot = (realSel: string, mirrorSel: string) => {
          const realImg = root.querySelector<HTMLImageElement>(realSel)
          const mirrorImg = worldEl.querySelector<HTMLImageElement>(mirrorSel)
          if (realImg && mirrorImg) {
            const ir = realImg.getBoundingClientRect()
            if (ir.width > 0 && ir.height > 0) {
              mirrorImg.style.width = `${ir.width * z}px`
              mirrorImg.style.height = `${ir.height * z}px`
            }
          }
        }
        if (wide) {
          syncSlot('.bk-left .bk-image img', '.bk-loupe-half.left .bk-image img')
          syncSlot('.bk-right .bk-image img', '.bk-loupe-half.right .bk-image img')
        } else {
          syncSlot('.bk-single .bk-image img', '.bk-loupe-single .bk-image img')
        }

        // Sync scroll offset of any scrollable text pages.
        const syncScroll = (realSel: string, mirrorSel: string) => {
          const realText = root.querySelector<HTMLElement>(realSel)
          const mirrorText = worldEl.querySelector<HTMLElement>(mirrorSel)
          if (realText && mirrorText) {
            mirrorText.scrollTop = realText.scrollTop * z
          }
        }
        if (wide) {
          syncScroll('.bk-left .bk-text', '.bk-loupe-half.left .bk-text')
          syncScroll('.bk-right .bk-text', '.bk-loupe-half.right .bk-text')
        } else {
          syncScroll('.bk-single .bk-text', '.bk-loupe-single .bk-text')
        }
      }

      const margin = Math.min(48, Math.min(metrics.rootW, metrics.rootH) * 0.15)
      if (!posRef.current && recenterIfMissing) {
        posRef.current = {
          x: clamp(metrics.focusX, margin, metrics.rootW - margin),
          y: clamp(metrics.focusY, margin, metrics.rootH - margin),
        }
      } else if (posRef.current) {
        posRef.current = {
          x: clamp(posRef.current.x, margin, metrics.rootW - margin),
          y: clamp(posRef.current.y, margin, metrics.rootH - margin),
        }
      }
      applyTransform()
    },
    [rootRef, folded, wide, top, left, right, gridColumns, applyTransform],
  )

  // Measure on mount, zoom change, lens diameter change, and track CSS transitions during page turns / foldout focus.
  useLayoutEffect(() => {
    measure(true)
    const duration = folded ? 1350 : 720
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      measure(false)
      if (now - start < duration) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [measure, zoom, lensDia, syncKey, folded])

  // Track viewport resize, root resize, image loads, and text page scrolling.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const ro = new ResizeObserver(() => measure(false))
    ro.observe(root)
    const onScroll = () => measure(false)
    const onLoad = () => measure(false)
    root.addEventListener('scroll', onScroll, true)
    root.addEventListener('load', onLoad, true)
    window.addEventListener('resize', onScroll)
    return () => {
      ro.disconnect()
      root.removeEventListener('scroll', onScroll, true)
      root.removeEventListener('load', onLoad, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [rootRef, measure])

  // Non-passive wheel listener to adjust magnification smoothly without scrolling behind.
  useEffect(() => {
    const el = bodyElRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const delta = -Math.sign(e.deltaY) * 0.25
      if (delta !== 0) onZoomChangeRef.current(roundZoom(zoomRef.current + delta))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const dragRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startX: number
    startY: number
  } | null>(null)

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    if (!posRef.current) measure(true)
    const cur = posRef.current ?? { x: 0, y: 0 }
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: cur.x,
      startY: cur.y,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    e.stopPropagation()
    const m = metricsRef.current
    const rootW = m?.rootW ?? window.innerWidth
    const rootH = m?.rootH ?? window.innerHeight
    const margin = Math.min(48, Math.min(rootW, rootH) * 0.15)
    posRef.current = {
      x: clamp(d.startX + (e.clientX - d.startClientX), margin, rootW - margin),
      y: clamp(d.startY + (e.clientY - d.startClientY), margin, rootH - margin),
    }
    applyTransform()
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    setDragging(false)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    const z = zoomRef.current
    const next = z < 3.2 ? 3.5 : z < 4.2 ? 4.5 : LOUPE_DEFAULT_ZOOM
    onZoomChange(next)
  }

  const handleLength = Math.round(lensDia * 0.62)
  const bezelPad = 11

  return (
    <div
      ref={posElRef}
      className="bk-loupe-pos"
      style={{ '--lens': `${lensDia}px`, '--bezel': `${bezelPad}px` } as CSSProperties}
      onClick={(e) => e.stopPropagation()}
    >
      <motion.div
        ref={bodyElRef}
        className={'bk-loupe-body' + (dragging ? ' dragging' : '')}
        role="region"
        aria-label={t('player.booklet.magnifier')}
        title={t('player.booklet.magnifierHint')}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.45, rotate: -18, y: 28 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, scale: dragging ? 1.03 : 1, rotate: 0, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.55, rotate: -12, y: 20 }}
        transition={reduced ? { duration: 0.14 } : { type: 'spring', stiffness: 320, damping: 24, mass: 0.85 }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={onDoubleClick}
      >
        {/* Turned walnut handle + machined brass ferrule (rotated 42deg down-right) */}
        <div className="bk-loupe-handle" style={{ width: handleLength + 34, height: 38 }}>
          <svg
            viewBox="0 0 166 40"
            width="100%"
            height="100%"
            aria-hidden="true"
            className="bk-loupe-handle-svg"
          >
            <defs>
              <linearGradient id={`brass-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6b5026" />
                <stop offset="18%" stopColor="#d9be83" />
                <stop offset="34%" stopColor="#f9edd0" />
                <stop offset="56%" stopColor="#b99654" />
                <stop offset="82%" stopColor="#6c5024" />
                <stop offset="100%" stopColor="#3e2c11" />
              </linearGradient>
              <linearGradient id={`brass-dark-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4c3818" />
                <stop offset="30%" stopColor="#c5a463" />
                <stop offset="55%" stopColor="#896934" />
                <stop offset="100%" stopColor="#2e200c" />
              </linearGradient>
              <linearGradient id={`wood-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2c1910" />
                <stop offset="16%" stopColor="#5f3823" />
                <stop offset="31%" stopColor="#7b4a2e" />
                <stop offset="46%" stopColor="#4c2b1a" />
                <stop offset="76%" stopColor="#2a160c" />
                <stop offset="100%" stopColor="#160b06" />
              </linearGradient>
              <linearGradient id={`wood-sheen-${uid}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="28%" stopColor="#ffe5c4" stopOpacity="0.16" />
                <stop offset="68%" stopColor="#ffd7a8" stopOpacity="0.09" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>
            {/* Brass ferrule neck seated into the bezel */}
            <path d="M 2 14 L 22 12 L 22 28 L 2 26 Z" fill={`url(#brass-${uid})`} />
            {/* Stepped collar rings */}
            <rect x="20" y="10.5" width="7" height="19" rx="2.5" fill={`url(#brass-${uid})`} />
            <rect x="27" y="12.5" width="4" height="15" rx="1" fill={`url(#brass-dark-${uid})`} />
            <rect x="31" y="11" width="6" height="18" rx="2" fill={`url(#brass-${uid})`} />
            {/* Contoured lathe-turned dark walnut handle */}
            <path
              d="M 36 12 C 62 10.5, 98 7.5, 132 8.5 C 142 8.8, 148 10.5, 150 12.2 L 150 27.8 C 148 29.5, 142 31.2, 132 31.5 C 98 32.5, 62 29.5, 36 28 Z"
              fill={`url(#wood-${uid})`}
            />
            {/* Soft specular highlight streak along upper ridge of handle */}
            <path
              d="M 42 14.5 C 72 13, 108 11.2, 144 12.8 C 144 15.2, 108 14.2, 42 16.5 Z"
              fill={`url(#wood-sheen-${uid})`}
            />
            {/* Brass pommel cap at tail end */}
            <path
              d="M 149 11.5 C 156 12.2, 162 15.2, 162 20 C 162 24.8, 156 27.8, 149 28.5 Z"
              fill={`url(#brass-${uid})`}
            />
            <rect x="147.5" y="11" width="3" height="18" rx="1" fill={`url(#brass-dark-${uid})`} />
          </svg>
        </div>

        {/* Machined satin-brass bezel ring */}
        <div className="bk-loupe-bezel" aria-hidden="true">
          <div className="bk-loupe-bezel-lip" />
        </div>

        {/* Circular optical glass viewport (outside any CSS filter so mirror stays HiDPI razor-sharp) */}
        <div className="bk-loupe-aperture">
          <div ref={worldElRef} className="bk-loupe-world" aria-hidden="true">
            {folded && grid ? (
              singleScan ? (
                <div className="bk-loupe-fold bk-loupe-single-scan">
                  <PageFace page={pages[0]} album={album} original />
                  {(grid.columns > 1 || grid.rows > 1) && (
                    <div
                      className="bk-loupe-creases"
                      style={{
                        gridTemplateColumns: `repeat(${grid.columns}, 1fr)`,
                        gridTemplateRows: `repeat(${grid.rows}, 1fr)`,
                      }}
                    >
                      {Array.from({ length: grid.columns * grid.rows }, (_, idx) => (
                        <div key={idx} className="bk-loupe-crease-cell" />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className="bk-loupe-fold bk-loupe-fold-grid"
                  style={{
                    gridTemplateColumns: `repeat(${grid.columns}, 1fr)`,
                    gridTemplateRows: `repeat(${grid.rows}, 1fr)`,
                  }}
                >
                  {Array.from({ length: grid.columns * grid.rows }, (_, idx) => (
                    <div key={idx} className="bk-loupe-fold-cell">
                      {idx < pages.length ? <PageFace page={pages[idx]} album={album} original /> : null}
                    </div>
                  ))}
                </div>
              )
            ) : wide ? (
              <div className={'bk-loupe-spread' + (top ? ' top' : '')}>
                <div className="bk-loupe-half left">{left ? <PageFace page={left} album={album} original /> : null}</div>
                <div className="bk-loupe-half right">{right ? <PageFace page={right} album={album} original /> : null}</div>
                {!closed && <div className="bk-loupe-gutter" />}
              </div>
            ) : (
              <div className="bk-loupe-single">{activePage ? <PageFace page={activePage} album={album} original /> : null}</div>
            )}
          </div>

          {/* Convex optical glass dome reflections & inner rim shading (center stays 100% clear) */}
          <div className="bk-loupe-glass" aria-hidden="true">
            <svg viewBox="0 0 200 200" width="100%" height="100%" className="bk-loupe-glare">
              <defs>
                <linearGradient id={`glare-main-${uid}`} x1="0.1" y1="0" x2="0.6" y2="0.55">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.42" />
                  <stop offset="45%" stopColor="#e8f3ff" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id={`glare-rim-${uid}`} x1="0.85" y1="0.85" x2="0.45" y2="0.55">
                  <stop offset="0%" stopColor="#fff4dc" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
              </defs>
              {/* Upper-left curved studio specular highlight along glass curvature */}
              <path
                d="M 22 92 C 24 44, 58 18, 114 19 C 122 19, 124 27, 115 30 C 72 34, 42 56, 35 95 C 33 103, 22 101, 22 92 Z"
                fill={`url(#glare-main-${uid})`}
              />
              {/* Subtle secondary crescent reflection on opposing bottom-right rim */}
              <path
                d="M 176 118 C 173 156, 146 179, 108 180 C 102 180, 102 174, 109 173 C 140 169, 163 150, 169 117 C 170 112, 176 112, 176 118 Z"
                fill={`url(#glare-rim-${uid})`}
              />
            </svg>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
