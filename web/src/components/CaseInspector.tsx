import { motion } from 'motion/react'
import { BookOpen, Box, Gift, Orbit, Package, PackageOpen, Pause, Pencil, Play, RefreshCcw, Rotate3d, RotateCcw, RotateCw, Tag, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { api, printedCover, sized, type Album, type AlbumDetail } from '../api/client'
import { useT } from '../i18n'
import { albumCache } from '../lib/cache'
import { shownExtras } from '../lib/extras'
import { getCaseTypeLabel } from '../packaging/labels'
import { discTag, isSilentDisc } from '../packaging/liner'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { BookletReader } from './BookletReader'
import { ExtrasViewer } from './ExtrasViewer'
import { useCaseArt, useCloseUp } from './useCaseArt'
import { useCaseLooks, useLastingLook } from './useCaseLooks'
import type { LookFrom } from '../lib/history'
import { findPlayerDiscRect, FlyingDisc, type DiscFlight } from './FlyingDisc'
import { DEFAULT_ORBIT, JewelCase, rollOrbit, type OrbitState } from './JewelCase'
import './caseinspector.css'

type ActiveFlight = DiscFlight & { landed?: boolean }

interface Props {
  album: Album | AlbumDetail
  initialDiscNo?: number
  /** opened from inside Now Playing: stand above it and take its keys */
  overNowPlaying?: boolean
  /** where it was opened, for the listening history; none: not recorded */
  lookFrom?: LookFrom
  onClose: () => void
}

const ANGLE_PRESETS = [
  { id: 'hero', labelKey: 'packaging.angles.hero', rotX: 12, rotY: -28 },
  { id: 'front', labelKey: 'packaging.angles.front', rotX: 4, rotY: 0 },
  { id: 'left', labelKey: 'packaging.angles.left', rotX: 4, rotY: 90 },
  { id: 'back', labelKey: 'packaging.angles.back', rotX: 4, rotY: 180 },
  { id: 'right', labelKey: 'packaging.angles.right', rotX: 4, rotY: -90 },
  { id: 'top', labelKey: 'packaging.angles.top', rotX: -72, rotY: -12 },
  { id: 'bottom', labelKey: 'packaging.angles.bottom', rotX: 72, rotY: -12 },
] as const

function nearestAngle(current: number, targetMod: number): number {
  const delta = ((((targetMod - current) % 360) + 540) % 360) - 180
  return current + delta
}

/**
 * Dedicated 360° free inspection viewer: drag to rotate across all faces and
 * edges, scroll to zoom, open/close lid, flip multi-disc trays, remove/attach
 * the OBI sash, or turn on the showcase turntable.
 */
export function CaseInspector({ album: initial, initialDiscNo = 1, overNowPlaying = false, lookFrom, onClose }: Props) {
  const t = useT()
  const navigate = useNavigate()
  const [detail, setDetail] = useState<AlbumDetail | undefined>(() => ('discs' in initial ? initial : undefined))
  const [orbit, setOrbit] = useState<OrbitState>(DEFAULT_ORBIT)
  const [lidOpen, setLidOpen] = useState(false)
  const [obiOff, setObiOff] = useState(false)
  const [slipcaseOff, setSlipcaseOff] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [discNo, setDiscNo] = useState(initialDiscNo)
  const [booklet, setBooklet] = useState<number | null>(null)
  const [extras, setExtras] = useState(false)
  const [flight, setFlight] = useState<ActiveFlight | null>(null)
  useLastingLook(initial, 'inspect', lookFrom)
  useCaseLooks(initial, lookFrom && 'inspector', { open: lidOpen, obiOff, slipcaseOff })
  const flightSeq = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageH, setStageH] = useState(() =>
    Math.round(Math.max(200, Math.min(380, window.innerHeight * 0.44, window.innerWidth / 2.7))),
  )

  useEffect(() => {
    const onResize = () =>
      setStageH(Math.round(Math.max(200, Math.min(380, window.innerHeight * 0.44, window.innerWidth / 2.7))))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // a rolled open case stands two cases tall: fit it between header and dock
  const [frameH, setFrameH] = useState(Infinity)
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => setFrameH(el.clientHeight || Infinity)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if ('discs' in initial) return
    let alive = true
    api
      .album(initial.id)
      .then((d) => {
        albumCache.set(initial.id, d)
        if (alive) setDetail(d)
      })
      .catch((e) => toast((e as Error).message, 'error'))
    return () => {
      alive = false
    }
  }, [initial])

  const base = detail ?? initial
  const discIndex = Math.max(0, detail?.discs.findIndex((d) => d.no === discNo) ?? 0)
  const closeUp = useCloseUp(orbit.zoom)
  const art = useCaseArt(base, discIndex, closeUp)
  /** in its paper outer case: that comes off first, the lid opens on the next go */
  const slipOn = !!art.slipcase && !slipcaseOff && !lidOpen
  const toggleLid = useCallback(() => (slipOn ? setSlipcaseOff(true) : setLidOpen((v) => !v)), [slipOn])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Now Playing (lyrics) can be pulled up over the inspector: its keys win,
      // unless the inspector was opened from it and stands on top.
      if (booklet !== null || extras || (!overNowPlaying && usePlayer.getState().nowPlayingOpen)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setAutoRotate(false)
        setOrbit((o) => ({ ...o, rotY: o.rotY - 15 }))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setAutoRotate(false)
        setOrbit((o) => ({ ...o, rotY: o.rotY + 15 }))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setAutoRotate(false)
        setOrbit((o) => ({ ...o, rotX: Math.min(82, o.rotX + 12) }))
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setAutoRotate(false)
        setOrbit((o) => ({ ...o, rotX: Math.max(-82, o.rotX - 12) }))
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[qe]$/i.test(e.key)) {
        e.preventDefault()
        if (!e.repeat) setOrbit((o) => rollOrbit(o, e.key.toLowerCase() === 'e' ? 'cw' : 'ccw'))
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        setOrbit((o) => ({ ...o, zoom: Math.min(2.4, Math.round((o.zoom + 0.15) * 100) / 100) }))
      } else if (e.key === '-') {
        e.preventDefault()
        setOrbit((o) => ({ ...o, zoom: Math.max(0.65, Math.round((o.zoom - 0.15) * 100) / 100) }))
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault()
        if (!e.repeat) toggleLid()
      } else if (e.key === 'r' || e.key === 'R' || e.key === '0') {
        e.preventDefault()
        setAutoRotate(false)
        setOrbit((o) => ({ rotX: DEFAULT_ORBIT.rotX, rotY: nearestAngle(o.rotY, DEFAULT_ORBIT.rotY), roll: 0, zoom: 1 }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [booklet, extras, onClose, overNowPlaying, toggleLid])

  // an OBI around the outer case is off whenever that is
  const obiGone = !!art.slipcase && slipcaseOff
  const songs = useMemo(() => detail?.discs.flatMap((d) => d.tracks) ?? [], [detail])

  const current = usePlayer((s) => s.queue[s.index])
  const isPlaying = usePlayer((s) => s.playing)
  // put back from the CD deck: still loaded, but its disc lies in the case
  const ejected = usePlayer((s) => s.ejected)
  const playingHere = current?.albumId === base.id
  const discPlaying = playingHere && isPlaying && current?.discNumber === discNo
  const P = usePlayer.getState()

  const loadedDiscIndex =
    playingHere && current && !ejected
      ? detail
        ? detail.discs.findIndex((d) => d.no === current.discNumber)
        : current.discNumber === 1
          ? 0
          : -1
      : -1
  const hiddenDiscs = useMemo(() => {
    const list: number[] = []
    if (loadedDiscIndex >= 0) list.push(loadedDiscIndex)
    if (flight && !flight.landed && !list.includes(flight.index)) list.push(flight.index)
    return list
  }, [loadedDiscIndex, flight])

  const playDiscNo = (no: number) => {
    if (!songs.length) return
    if (playingHere && current?.discNumber === no) {
      P.toggle()
      return
    }
    const first = songs.findIndex((s) => s.discNumber === no)
    if (first >= 0) P.playList(songs, first, { source: 'inspector' })
  }

  const handleDiscClick = (i: number, discEl: HTMLDivElement) => {
    if (flight) return
    const no = detail?.discs[i]?.no
    if (no === undefined) return
    // a video disc has nothing to play: clicking it just brings it to the front
    if (isSilentDisc(detail?.discs[i])) {
      setDiscNo(no)
      return
    }
    if (!songs.length) return
    if (playingHere && !ejected && current?.discNumber === no) {
      P.toggle()
      return
    }
    if (no !== discNo) setDiscNo(no)
    const startPlayback = () => {
      const state = usePlayer.getState()
      const cur = state.queue[state.index]
      if (cur?.albumId === base.id && cur.discNumber === no) {
        if (!state.playing) state.toggle()
      } else {
        const first = songs.findIndex((s) => s.discNumber === no)
        if (first >= 0) state.playList(songs, first, { source: 'inspector' })
      }
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      startPlayback()
      return
    }
    const fromRect = discEl.getBoundingClientRect()
    if (!fromRect.width || !fromRect.height) {
      startPlayback()
      return
    }
    setFlight({
      id: ++flightSeq.current,
      direction: 'out',
      index: i,
      art: art.discLabels[i] ?? art.discLabel,
      format: art.discFormats[i],
      from: fromRect,
      to: findPlayerDiscRect(),
      onLand: startPlayback,
    })
  }

  const handleReturnDisc = (i: number, trayEl: HTMLElement) => {
    if (flight) return
    const fromRect = findPlayerDiscRect()
    const toRect = trayEl.getBoundingClientRect()
    // Over Now Playing the song stays loaded, stopped, so the deck behind
    // keeps its place; elsewhere the player is emptied.
    if (overNowPlaying) P.eject()
    else P.clear()
    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !fromRect.width ||
      !fromRect.height ||
      !toRect.width ||
      !toRect.height
    ) {
      return
    }
    const id = ++flightSeq.current
    setFlight({
      id,
      direction: 'return',
      index: i,
      art: art.discLabels[i] ?? art.discLabel,
      format: art.discFormats[i],
      from: fromRect,
      to: toRect,
      onLand: () => setFlight((cur) => (cur?.id === id ? { ...cur, landed: true } : cur)),
    })
  }

  const handlePlayAction = () => {
    if (playingHere && !ejected && current?.discNumber === discNo) return P.toggle()
    if (lidOpen && !hiddenDiscs.includes(discIndex)) {
      const discEl = stageRef.current?.querySelector<HTMLDivElement>(`.jc-disc[data-disc-index="${discIndex}"]`)
      if (discEl) {
        handleDiscClick(discIndex, discEl)
        return
      }
    }
    playDiscNo(discNo)
  }

  // Edge angles name a side of the case, which only faces that way unrolled.
  const snapAngle = ({ id, rotX, rotY }: (typeof ANGLE_PRESETS)[number]) => {
    setAutoRotate(false)
    const faceOn = id === 'hero' || id === 'front' || id === 'back'
    setOrbit((o) => ({ ...o, rotX, rotY: nearestAngle(o.rotY, rotY), roll: faceOn ? o.roll : 0 }))
  }

  const normYaw = Math.round(((((orbit.rotY % 360) + 540) % 360) - 180))
  const specLabel = `${getCaseTypeLabel(art.caseType, t).name} · ${art.widthMm} × ${art.heightMm} × ${art.thicknessMm.toFixed(1)} mm`

  return createPortal(
    <motion.div
      className={'ci' + (overNowPlaying ? ' over-np' : '')}
      style={{ '--ci-bg': art.color } as CSSProperties}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="ci-scrim" onClick={onClose} />

      <header className="ci-top">
        <div className="ci-meta">
          <div className="ci-badge">
            <Rotate3d size={14} /> {t('library.album.inspect360')} · {specLabel}
          </div>
          <h2 className="ci-title">{base.name}</h2>
          <div className="ci-artist">{base.artist}</div>
        </div>
        <div className="ci-top-actions">
          {detail && songs.length > 0 && (
            <button className="btn sm primary" onClick={handlePlayAction} disabled={isSilentDisc(detail.discs[discIndex])}>
              {discPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              {discPlaying
                ? t('common.actions.pause')
                : detail.discs.length > 1
                  ? t('packaging.caseActions.playDisc', { no: discNo })
                  : t('common.actions.play')}
            </button>
          )}
          {detail && (art.frontCover || art.insideFrontCover) && (
            <button className="btn sm" onClick={() => setBooklet(0)}>
              <BookOpen size={14} /> {t('library.album.booklet')}
            </button>
          )}
          {shownExtras(detail).length > 0 && (
            <button className="btn sm" onClick={() => setExtras(true)}>
              <Gift size={14} /> {t('packaging.extras.title')}
            </button>
          )}
          {detail?.canEdit && (
            <button
              className="btn sm ghost"
              onClick={() => {
                onClose()
                navigate(`/album/${encodeURIComponent(base.id)}/edit`)
              }}
            >
              <Pencil size={14} /> {t('packaging.caseActions.editPackaging')}
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label={t('packaging.caseActions.closeInspect')}>
            <X size={19} />
          </button>
        </div>
      </header>

      <div ref={stageRef} className="ci-stage-wrap">
        <JewelCase
          height={stageH}
          frameHeight={frameH}
          view="free"
          freeOpen={lidOpen}
          obiOff={obiOff}
          slipcaseOff={slipcaseOff}
          orbit={orbit}
          autoRotate={autoRotate}
          onOrbitChange={(next) => {
            setOrbit(next)
          }}
          art={{ ...art, frontCover: art.frontCover && (closeUp ? printedCover(base) : sized(printedCover(base), 1000)) || art.frontCover }}
          title={base.name}
          discIndex={discIndex}
          playing={discPlaying}
          hiddenDisc={hiddenDiscs}
          returnableDisc={flight || loadedDiscIndex < 0 ? null : loadedDiscIndex}
          onTurn={(i) => detail?.discs[i] && setDiscNo(detail.discs[i].no)}
          onDisc={handleDiscClick}
          onReturnDisc={handleReturnDisc}
          onLid={toggleLid}
          inside={
            detail ? (
              <button className="liner-inside" onClick={() => setBooklet(0)} aria-label={t('player.booklet.openBooklet')}>
                <img src={art.insideFrontCover} alt="" />
              </button>
            ) : (
              <img className="edit-inside" src={art.insideFrontCover} alt="" />
            )
          }
        />
      </div>

      <footer className="ci-dock">
        <div className="ci-dock-row">
          <div className="ci-angles" role="group" aria-label={t('packaging.caseActions.quickAngles')}>
            {ANGLE_PRESETS.map((p) => (
              <button key={p.id} type="button" className="ci-chip" onClick={() => snapAngle(p)}>
                {t(p.labelKey)}
              </button>
            ))}
          </div>

          <span className="ci-sep" />

          <button type="button" className={'ci-chip' + (lidOpen ? ' on' : '')} onClick={toggleLid}>
            {lidOpen ? <PackageOpen size={14} /> : <Package size={14} />}
            {lidOpen ? t('packaging.caseActions.closeCaseLid') : t('packaging.caseActions.openCaseLid')}
          </button>

          {art.slipcase && (
            <button
              type="button"
              className={'ci-chip' + (slipOn ? ' on' : '')}
              disabled={lidOpen}
              title={lidOpen ? t('packaging.caseActions.attachSlipcaseDisabledHint') : undefined}
              onClick={() => setSlipcaseOff((v) => !v)}
            >
              <Box size={14} />
              {slipcaseOff ? t('packaging.caseActions.attachSlipcase') : t('packaging.caseActions.removeSlipcase')}
            </button>
          )}
          {art.obi && (
            <button
              type="button"
              className={'ci-chip' + (!obiOff && !obiGone && !lidOpen ? ' on' : '')}
              disabled={lidOpen || obiGone}
              title={obiGone ? t('packaging.caseActions.obiOnSlipcaseHint') : lidOpen ? t('packaging.caseActions.attachObiDisabledHint') : undefined}
              onClick={() => setObiOff((v) => !v)}
            >
              <Tag size={14} />
              {obiOff || obiGone ? t('packaging.caseActions.attachObiShort') : t('packaging.caseActions.removeObiShort')}
            </button>
          )}

          {(['ccw', 'cw'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              className="ci-chip"
              onClick={() => setOrbit((o) => rollOrbit(o, dir))}
              aria-label={t(dir === 'cw' ? 'packaging.caseActions.rollCw' : 'packaging.caseActions.rollCcw')}
              title={t(dir === 'cw' ? 'packaging.caseActions.rollCwShortcut' : 'packaging.caseActions.rollCcwShortcut')}
            >
              {dir === 'cw' ? <RotateCw size={14} /> : <RotateCcw size={14} />}
            </button>
          ))}
          <button type="button" className={'ci-chip' + (autoRotate ? ' on' : '')} onClick={() => setAutoRotate((v) => !v)}>
            <Orbit size={14} /> {t('packaging.caseActions.autoRotate')}
          </button>

          <button
            type="button"
            className="ci-chip"
            onClick={() => {
              setAutoRotate(false)
              setOrbit((o) => ({ rotX: DEFAULT_ORBIT.rotX, rotY: nearestAngle(o.rotY, DEFAULT_ORBIT.rotY), roll: 0, zoom: 1 }))
            }}
            title={t('packaging.caseActions.resetViewShortcut')}
          >
            <RefreshCcw size={13} /> {t('common.actions.reset')}
          </button>
        </div>

        <div className="ci-dock-sub">
          {detail && detail.discs.length > 1 && (
            <div className="disc-pick">
              {detail.discs.map((d) => (
                <button
                  key={d.no}
                  className={d.no === discNo ? 'on' : ''}
                  onClick={() => {
                    setDiscNo(d.no)
                    if (slipOn) setSlipcaseOff(true)
                    setLidOpen(true)
                  }}
                >
                  {discTag(base, d)}
                </button>
              ))}
            </div>
          )}

          <div className="ci-zoom">
            <button
              type="button"
              className="icon-btn sm"
              aria-label={t('packaging.caseActions.zoomOut')}
              onClick={() => setOrbit((o) => ({ ...o, zoom: Math.max(0.65, Math.round((o.zoom - 0.15) * 100) / 100) }))}
            >
              <ZoomOut size={14} />
            </button>
            <input
              type="range"
              min={0.65}
              max={2.4}
              step={0.01}
              value={orbit.zoom}
              aria-label={t('packaging.caseActions.zoomScale')}
              onChange={(e) => setOrbit((o) => ({ ...o, zoom: Number(e.target.value) }))}
            />
            <button
              type="button"
              className="icon-btn sm"
              aria-label={t('packaging.caseActions.zoomIn')}
              onClick={() => setOrbit((o) => ({ ...o, zoom: Math.min(2.4, Math.round((o.zoom + 0.15) * 100) / 100) }))}
            >
              <ZoomIn size={14} />
            </button>
            <span className="ci-readout">{orbit.zoom.toFixed(2)}×</span>
          </div>

          <span className="ci-hint">
            {t('packaging.caseActions.inspectorHint', { yaw: normYaw, pitch: Math.round(orbit.rotX) })}
          </span>
        </div>
      </footer>

      {booklet !== null && detail && <BookletReader album={detail} start={booklet} lookFrom={lookFrom && 'inspector'} onClose={() => setBooklet(null)} />}
      {extras && detail && <ExtrasViewer album={detail} onClose={() => setExtras(false)} />}
      {flight && <FlyingDisc key={flight.id} flight={flight} onDone={() => setFlight((cur) => (cur?.id === flight.id ? null : cur))} />}
    </motion.div>,
    document.body,
  )
}
