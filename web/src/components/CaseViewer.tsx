import { AnimatePresence, motion, useAnimate } from 'motion/react'
import {
  BookOpen,
  Box,
  ExternalLink,
  FlipHorizontal2,
  Gift,
  Maximize2,
  Orbit,
  Package,
  PackageOpen,
  Pause,
  Pencil,
  Play,
  RefreshCcw,
  Rotate3d,
  RotateCcw,
  RotateCw,
  Tag,
  X,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { api, type Album, type AlbumDetail } from '../api/client'
import { useI18n } from '../i18n'
import { albumDates } from '../lib/releaseDate'
import { CaseAIMark } from './AIMark'
import { DigitalMark } from './DigitalMark'
import { albumCache } from '../lib/cache'
import { shownExtras } from '../lib/extras'
import { fmtLong } from '../lib/format'
import { recordLook } from '../lib/history'
import { getCaseTypeLabel } from '../packaging/labels'
import { discTag, isSilentDisc, shownDiscNo } from '../packaging/liner'
import { setNowPlayingGate, usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { BookletReader } from './BookletReader'
import { ExtrasViewer } from './ExtrasViewer'
import { CaseInspector } from './CaseInspector'
import { findPlayerDiscRect, FlyingDisc, type DiscFlight } from './FlyingDisc'
import { DEFAULT_ORBIT, JewelCase, presetPose, rollOrbit, type CaseView, type OrbitState } from './JewelCase'
import { useCaseSize } from './CabinetControls'
import { OriginalsProgress, OriginalsSwitch, useShownCase } from './CaseOriginals'
import { useCaseLooks } from './useCaseLooks'
import './caseviewer.css'

interface Props {
  album: Album
  /** where the spine stood; the case flies out of and back into it */
  from: DOMRect
  /** look up the spine's current position when putting the case back */
  findSlot: () => DOMRect | undefined
  onClosed: () => void
}

const fly = { type: 'spring', stiffness: 170, damping: 24, mass: 0.9 } as const

type ActiveFlight = DiscFlight & { landed?: boolean }

/**
 * The case pulled out of the cabinet: it leaves its slot edge-on, turns to
 * show the front, then opens to the disc. One in a paper outer case waits in
 * it: taking that off is one step, opening the case the next. Front, inside, back and full 360°
 * free orbit can be inspected; the disc plays from here.
 */
export function CaseViewer({ album, from, findSlot, onClosed }: Props) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const [detail, setDetail] = useState<AlbumDetail>()
  const [view, setView] = useState<CaseView>('spine')
  const [freeOpen, setFreeOpen] = useState(false)
  const [obiOff, setObiOff] = useState(false)
  const [slipcaseOff, setSlipcaseOff] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [orbit, setOrbit] = useState<OrbitState>(DEFAULT_ORBIT)
  const [inspector, setInspector] = useState(false)
  const [closing, setClosing] = useState(false)
  const [pickedDisc, setDiscNo] = useState(1)
  const [booklet, setBooklet] = useState<number | null>(null)
  const [extras, setExtras] = useState(false)
  const [flight, setFlight] = useState<ActiveFlight | null>(null)
  const flightSeq = useRef(0)
  /** track (index into songs) the disc in flight should start on */
  const flightStart = useRef<number | undefined>(undefined)
  const timers = useRef<number[]>([])
  const opening = useRef(false)
  const { height: H, faceZoom, frameHeight } = useCaseSize(scope)
  const ready = H > 0

  const base = detail ?? album
  const discNo = shownDiscNo(detail?.discs, pickedDisc)
  const discIndex = Math.max(0, detail?.discs.findIndex((d) => d.no === discNo) ?? 0)
  const { art, crisp, progress } = useShownCase(base, discIndex)
  const isCaseOpen = view === 'open' || (view === 'free' && freeOpen)
  /** in its paper outer case, which has to come off before the lid opens */
  const slipOn = !!art.slipcase && !slipcaseOff && !isCaseOpen
  const slipOnRef = useRef(slipOn)
  slipOnRef.current = slipOn

  const current = usePlayer((s) => s.queue[s.index])
  const isPlaying = usePlayer((s) => s.playing)
  const playingHere = current?.albumId === album.id
  const P = usePlayer.getState()

  useEffect(() => {
    let alive = true
    api
      .album(album.id)
      .then((d) => {
        albumCache.set(album.id, d)
        if (alive) setDetail(d)
      })
      .catch((e) => toast((e as Error).message, 'error'))
    return () => {
      alive = false
    }
  }, [album.id])

  useEffect(() => {
    if (playingHere && current) setDiscNo(current.discNumber)
  }, [playingHere, current])

  // for the listening history: taken out, then what is done with it
  useEffect(() => {
    recordLook({ id: album.id, name: album.name, artist: album.artist }, 'pull', 'cabinet')
  }, [album.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useCaseLooks(album, 'cabinet', { open: isCaseOpen, obiOff, slipcaseOff }, !art.slipcase)

  useLayoutEffect(() => {
    const prior = document.activeElement
    scope.current.closest<HTMLElement>('.cv')?.focus({ preventScroll: true })
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true })
    }
  }, [scope])

  // fly out of the slot: start at the spine, edge-on and shelf-sized
  useLayoutEffect(() => {
    if (!ready) return
    const el = scope.current
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setView(slipOnRef.current ? 'closed' : 'open')
      return
    }
    const to = el.parentElement!.getBoundingClientRect()
    const dx = from.x + from.width / 2 - (to.x + to.width / 2)
    const dy = from.y + from.height / 2 - (to.y + to.height / 2)
    // a case lying flat in a pile turns upright on its way out
    const flat = from.width > from.height
    const s = (flat ? from.width : from.height) / H
    const flight = animate(el, { x: [dx, 0], y: [dy, 0], scale: [s, 1], ...(flat ? { rotate: [-90, 0] } : {}) }, fly)
    timers.current.push(
      window.setTimeout(() => setView('closed'), 230),
      window.setTimeout(() => setView((v) => (v === 'closed' && !slipOnRef.current ? 'open' : v)), 1180),
    )
    const t = timers.current
    return () => {
      t.forEach(clearTimeout)
      flight.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // a view picked by hand ends the entrance sequence
  const show = (v: CaseView) => {
    if (closing || opening.current) return
    timers.current.forEach(clearTimeout)
    if (v === 'free' && view !== 'free') {
      setFreeOpen(view === 'open')
      setOrbit({ ...presetPose(view === 'spine' ? 'closed' : view), roll: 0, zoom: 1 })
    } else if (v !== 'free') {
      setAutoRotate(false)
    }
    setView(v)
  }
  // opening goes one layer at a time: first the outer case, then the lid
  const pick = (v: CaseView) => {
    if (closing || opening.current) return
    if (v !== 'open' || !slipOn) return show(v)
    setSlipcaseOff(true)
    show('closed')
  }
  const toggleFreeLid = () => (slipOn ? setSlipcaseOff(true) : setFreeOpen((v) => !v))
  const toggleSlipcase = () => {
    if (closing || opening.current) return
    setSlipcaseOff((v) => !v)
    // ends the entrance too, so the case does not go on to open by itself
    if (view === 'spine' || view === 'closed') show('closed')
  }

  const closingRun = useRef<Promise<void> | null>(null)
  const close = () => {
    if (!closingRun.current) closingRun.current = putBack()
    return closingRun.current
  }
  const putBack = async () => {
    setClosing(true)
    setAutoRotate(false)
    setFlight(null)
    setBooklet(null)
    setExtras(false)
    setInspector(false)
    timers.current.forEach(clearTimeout)
    opening.current = false
    setSlipcaseOff(false)
    setView('spine')
    const el = scope.current
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 440))
      if (!el.isConnected) return
      const slot = findSlot() ?? from
      const to = el.parentElement!.getBoundingClientRect()
      const height = el.querySelector<HTMLElement>('.jc')?.offsetHeight || H
      await animate(
        el,
        {
          x: slot.x + slot.width / 2 - (to.x + to.width / 2),
          y: slot.y + slot.height / 2 - (to.y + to.height / 2),
          scale: Math.max(slot.width, slot.height) / height,
          ...(slot.width > slot.height ? { rotate: -90 } : {}),
        },
        { type: 'spring', stiffness: 220, damping: 29 },
      )
    }
    onClosed()
  }

  // Now Playing (lyrics) waits until the case is back on the shelf
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => setNowPlayingGate(() => closeRef.current()), [])

  // pulling up Now Playing (lyrics) puts the case back on the shelf
  const npOpen = usePlayer((s) => s.nowPlayingOpen)
  useEffect(() => {
    if (npOpen) void close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [npOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (booklet !== null || extras || inspector || closing || e.defaultPrevented) return
      if (e.key === 'Escape') return void close()
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || opening.current || flight) return
      if ((e.target as Element).closest('input, select, textarea, .ui-select, [contenteditable]')) return
      const key = e.key.toLowerCase()
      if (view === 'free' && (key === 'q' || key === 'e')) {
        e.preventDefault()
        setOrbit((o) => rollOrbit(o, key === 'e' ? 'cw' : 'ccw'))
        return
      }
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      e.preventDefault()
      const faces: CaseView[] = ['closed', 'open', 'back']
      const i = Math.max(0, faces.indexOf(view))
      pick(faces[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // an OBI around the outer case is off whenever that is
  const obiGone = !!art.slipcase && slipcaseOff
  const songs = useMemo(() => detail?.discs.flatMap((d) => d.tracks) ?? [], [detail])
  const shownDisc = detail?.discs.find((d) => d.no === discNo)
  const discTracks = shownDisc?.tracks ?? []
  /** a video disc with no audio: shown in the case, never sent to the player */
  const silent = (i: number) => isSilentDisc(detail?.discs[i])
  const discPlaying = playingHere && isPlaying && current?.discNumber === discNo
  const loadedDiscIndex =
    playingHere && current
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
    if (playingHere && current?.discNumber === no) return P.toggle()
    const first = songs.findIndex((s) => s.discNumber === no)
    if (first >= 0) P.playList(songs, first, { source: 'cabinet' })
  }
  /**
   * Load disc i into the player: the disc lifts out of the case and flies to
   * the player bar, and playback starts as it lands. `startAt` picks the
   * track (index into songs); by default the disc's first track.
   */
  const flyDiscToPlayer = (i: number, fromRect: DOMRect | undefined, startAt?: number) => {
    const no = detail?.discs[i]?.no
    if (no === undefined || !songs.length || silent(i)) return
    if (no !== discNo) setDiscNo(no)
    flightStart.current = startAt
    const startPlayback = () => {
      const state = usePlayer.getState()
      const at = flightStart.current
      flightStart.current = undefined
      if (at !== undefined) return state.playList(songs, at, { source: 'cabinet' })
      const cur = state.queue[state.index]
      if (cur?.albumId === album.id && cur.discNumber === no) {
        if (!state.playing) state.toggle()
      } else {
        const first = songs.findIndex((s) => s.discNumber === no)
        if (first >= 0) state.playList(songs, first, { source: 'cabinet' })
      }
    }
    if (
      closing ||
      flight ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !fromRect?.width ||
      !fromRect.height
    ) {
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
  const handleDiscClick = (i: number, discEl: HTMLDivElement) => {
    if (closing || flight || opening.current) return
    const no = detail?.discs[i]?.no
    if (no === undefined) return
    if (silent(i)) {
      setDiscNo(no)
      return
    }
    if (!songs.length) return
    // Clicking a disc already loaded in the player just toggles playback.
    if (playingHere && current?.discNumber === no) {
      P.toggle()
      return
    }
    flyDiscToPlayer(i, discEl.getBoundingClientRect())
  }
  const discEl = (i: number) => scope.current?.querySelector<HTMLDivElement>(`.jc-disc[data-disc-index="${i}"]`)
  // timers read the latest render's state, not the one they were set up in
  const flyRef = useRef(flyDiscToPlayer)
  flyRef.current = flyDiscToPlayer
  /**
   * Put disc i in the player the way a real case is used: take the outer
   * case off, open the lid if it is shut, then lift the disc off its tray and fly it to the player.
   */
  const openAndPlay = (i: number, startAt?: number) => {
    if (closing || opening.current || silent(i)) return
    const el = discEl(i)
    if (isCaseOpen && el) return flyDiscToPlayer(i, el.getBoundingClientRect(), startAt)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return flyDiscToPlayer(i, undefined, startAt)
    const no = detail?.discs[i]?.no
    if (no !== undefined && no !== discNo) setDiscNo(no)
    // turning round from the back (or out of the slot) takes longer than lifting the lid
    const wait = (view === 'closed' || view === 'free' ? 1000 : 1500) + (slipOn ? 400 : 0)
    if (slipOn) setSlipcaseOff(true)
    if (view === 'free') setFreeOpen(true)
    else show('open')
    opening.current = true
    flightStart.current = startAt
    timers.current.push(
      window.setTimeout(() => {
        opening.current = false
        flyRef.current(i, discEl(i)?.getBoundingClientRect(), flightStart.current)
      }, wait),
    )
  }
  const playTrack = (song: (typeof songs)[number]) => {
    const at = Math.max(0, songs.indexOf(song))
    const i = detail?.discs.findIndex((d) => d.no === song.discNumber) ?? -1
    // a disc on its way to the player starts on this track when it lands
    if (flight?.direction === 'out' || opening.current) {
      flightStart.current = at
      return
    }
    // the disc is already in the player: just change track
    if (i < 0 || flight || (playingHere && current?.discNumber === song.discNumber)) {
      P.playList(songs, at, { source: 'cabinet' })
      return
    }
    openAndPlay(i, at)
  }
  const handleReturnDisc = (i: number, trayEl: HTMLElement) => {
    if (closing || flight) return
    const fromRect = findPlayerDiscRect()
    const toRect = trayEl.getBoundingClientRect()
    P.clear()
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
  const playDisc = () => {
    if (playingHere && current?.discNumber === discNo) return P.toggle()
    if (closing || flight || opening.current) return
    if (hiddenDiscs.includes(discIndex)) return playDiscNo(discNo)
    openAndPlay(discIndex)
  }
  const openPage = (edit = false) => {
    albumCache.set(album.id, detail ?? album)
    onClosed()
    navigate(`/album/${encodeURIComponent(album.id)}${edit ? '/edit' : ''}`)
  }

  return createPortal(
    <div
      className={'cv' + (closing ? ' closing' : '')}
      role="dialog"
      tabIndex={-1}
      aria-label={base.name}
      onKeyDown={(e) => {
        if (e.key === ' ' && (e.target as Element).closest('button, [role="button"]')) e.stopPropagation()
      }}
      style={{ '--cv-bg': art.color } as CSSProperties}
    >
      <motion.div
        className="cv-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: closing ? 0 : 1 }}
        transition={{ duration: closing ? 0.5 : 0.35, delay: closing ? 0.25 : 0 }}
        onClick={() => void close()}
      />
      <div className="cv-stage">
        <div className="cv-frame">
          <div ref={scope} className="cv-case">
            {ready && (
              <JewelCase
                height={H}
                faceZoom={faceZoom}
                frameHeight={frameHeight}
                view={view}
                freeOpen={freeOpen}
                obiOff={obiOff}
                slipcaseOff={slipcaseOff}
                orbit={orbit}
                autoRotate={autoRotate}
                crisp={crisp}
                allowDragOrbit={!closing && !flight && view !== 'spine'}
                onOrbitChange={(next, enteredFree) => {
                  if (opening.current || closing || flight) return
                  timers.current.forEach(clearTimeout)
                  setOrbit(next)
                  if (enteredFree) {
                    setFreeOpen(view === 'open')
                    setView('free')
                  }
                }}
                art={art}
                title={base.name}
                discIndex={discIndex}
                onTurn={(i) => detail?.discs[i] && setDiscNo(detail.discs[i].no)}
                playing={discPlaying}
                hiddenDisc={hiddenDiscs}
                returnableDisc={flight || loadedDiscIndex < 0 ? null : loadedDiscIndex}
                onDisc={handleDiscClick}
                onReturnDisc={handleReturnDisc}
                onLid={() => {
                  if (view === 'free') toggleFreeLid()
                  else pick(view === 'open' ? 'closed' : 'open')
                }}
                inside={
                  <button className="liner-inside" onClick={() => setBooklet(0)} aria-label={t('player.booklet.openBooklet')}>
                    <img src={art.insideFrontCover} alt="" />
                  </button>
                }
              />
            )}
          </div>
        </div>

        <div className="cv-orbit-dock">
          <OriginalsProgress progress={closing ? undefined : progress} />
          <div className="cv-orbit-bar" inert={view !== 'free' || closing}>
            <button type="button" className={'cv-orbit-btn' + (freeOpen ? ' on' : '')} onClick={toggleFreeLid}>
              {freeOpen ? <PackageOpen size={13} /> : <Package size={13} />}
              {freeOpen ? t('packaging.caseActions.closeLid') : t('packaging.caseActions.openLid')}
            </button>
            {art.obi && (
              <button
                type="button"
                className={'cv-orbit-btn' + (!obiOff && !obiGone && !freeOpen ? ' on' : '')}
                disabled={freeOpen || obiGone}
                title={obiGone ? t('packaging.caseActions.obiOnSlipcaseHint') : undefined}
                onClick={() => setObiOff((v) => !v)}
              >
                <Tag size={13} />
                {obiOff || obiGone ? t('packaging.caseActions.attachObi') : t('packaging.caseActions.removeObi')}
              </button>
            )}
            {(['ccw', 'cw'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                className="cv-orbit-btn"
                onClick={() => setOrbit((o) => rollOrbit(o, dir))}
                aria-label={t(dir === 'cw' ? 'packaging.caseActions.rollCw' : 'packaging.caseActions.rollCcw')}
                title={t(dir === 'cw' ? 'packaging.caseActions.rollCwShortcut' : 'packaging.caseActions.rollCcwShortcut')}
              >
                {dir === 'cw' ? <RotateCw size={13} /> : <RotateCcw size={13} />}
              </button>
            ))}
            <button type="button" className={'cv-orbit-btn' + (autoRotate ? ' on' : '')} onClick={() => setAutoRotate((v) => !v)}>
              <Orbit size={13} /> {t('packaging.caseActions.autoRotate')}
            </button>
            <OriginalsSwitch className="cv-orbit-btn" />
            <button
              type="button"
              className="cv-orbit-btn"
              onClick={() => {
                setAutoRotate(false)
                setOrbit(DEFAULT_ORBIT)
              }}
              title={t('packaging.caseActions.resetViewZoom')}
            >
              <RefreshCcw size={13} /> {t('common.actions.reset')}
            </button>
            <button type="button" className="cv-orbit-btn" onClick={() => setInspector(true)} title={t('packaging.caseActions.openFullscreenInspect')}>
              <Maximize2 size={13} /> {t('packaging.caseActions.fullscreenInspect')}
            </button>
            <span className="cv-orbit-hint">{t('packaging.caseActions.orbitHint', { zoom: orbit.zoom.toFixed(1) })}</span>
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
              {base.genre && <span>{base.genre}</span>}
              {!!(base.year || base.releaseDate) && <span>{albumDates(base, locale, (date) => t('library.released', { date }))}</span>}
              {base.digital && <DigitalMark />}
              {base.edition && <span>{base.edition}</span>}
              {detail && <span>{fmtLong(detail.duration)}</span>}
              <span>
                {getCaseTypeLabel(art.caseType, t).name} · {art.thicknessMm.toFixed(1)} mm
              </span>
            </div>
            <h2 className="cv-title">{base.name}</h2>
            <div className="cv-artist">{base.artist}</div>
            {detail && <CaseAIMark album={detail} />}
          </div>
          {detail?.canEdit && (
            <button className="icon-btn" onClick={() => openPage(true)} aria-label={t('common.actions.edit')} title={t('library.album.editTitle')}>
              <Pencil size={17} />
            </button>
          )}
          <button className="icon-btn" onClick={() => void close()} aria-label={t('packaging.caseActions.putBackInCabinet')}>
            <X size={18} />
          </button>
        </div>

        <div className="cv-view-row">
          <div className="seg cv-views">
            {(
              [
                ['closed', 'packaging.views.front', Package],
                ['open', 'packaging.views.open', PackageOpen],
                ['back', 'packaging.views.back', FlipHorizontal2],
                ['free', 'packaging.views.free360', Rotate3d],
              ] as const
            ).map(([k, labelKey, Icon]) => (
              <button key={k} className={view === k ? 'on' : ''} onClick={() => pick(k)} disabled={closing}>
                {view === k && <motion.span layoutId="cv-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                <Icon size={14} /> {t(labelKey)}
              </button>
            ))}
          </div>
          {art.slipcase && (
            <button
              type="button"
              className="btn ghost sm cv-slip-btn"
              disabled={closing || isCaseOpen}
              title={isCaseOpen ? t('packaging.caseActions.attachSlipcaseDisabledHint') : undefined}
              onClick={toggleSlipcase}
            >
              <Box size={14} />
              {t(slipOn ? 'packaging.caseActions.removeSlipcase' : 'packaging.caseActions.attachSlipcase')}
            </button>
          )}
        </div>

        {detail && detail.discs.length > 1 && (
          <div className="disc-pick">
            {detail.discs.map((d) => (
              <button key={d.no} className={d.no === discNo ? 'on' : ''} onClick={() => setDiscNo(d.no)}>
                {discTag(base, d)}
              </button>
            ))}
          </div>
        )}

        <ol className="cv-tracks">
          {discTracks.map((t) => (
            <li
              key={t.id}
              className={current?.id === t.id ? 'on' : ''}
              onClick={() => playTrack(t)}
            >
              <span className="cv-no">{t.track || ''}</span>
              <span className="cv-name">{t.title}</span>
            </li>
          ))}
          {shownDisc?.extra && <li className="cv-silent">{t('packaging.extraDisc.noAudio')}</li>}
          {!detail && Array.from({ length: 6 }, (_, i) => <li key={i} className="skel" style={{ height: 22 }} />)}
        </ol>

        <div className="cv-actions">
          <button className="btn primary" onClick={playDisc} disabled={!songs.length || isSilentDisc(shownDisc)}>
            {discPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            {discPlaying
              ? t('common.actions.pause')
              : detail && detail.discs.length > 1
                ? t('packaging.caseActions.playDisc', { no: discNo })
                : t('common.actions.play')}
          </button>
          {(art.frontCover || art.insideFrontCover) && (
            <button className="btn" onClick={() => setBooklet(0)} disabled={!detail}>
              <BookOpen size={15} /> {t('library.album.booklet')}
            </button>
          )}
          {shownExtras(detail).length > 0 && (
            <button className="btn" onClick={() => setExtras(true)}>
              <Gift size={15} /> {t('packaging.extras.title')}
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost sm" onClick={() => openPage()}>
            <ExternalLink size={14} /> {t('library.album.albumPage')}
          </button>
        </div>
      </motion.aside>
      <AnimatePresence>
      {booklet !== null && detail && <BookletReader key="booklet" album={detail} start={booklet} lookFrom="cabinet" onClose={() => setBooklet(null)} />}
      {extras && detail && <ExtrasViewer key="extras" album={detail} onClose={() => setExtras(false)} />}
      {inspector && <CaseInspector key="inspector" album={detail ?? album} initialDiscNo={discNo} lookFrom="cabinet" onClose={() => setInspector(false)} />}
      </AnimatePresence>
      {flight && <FlyingDisc key={flight.id} flight={flight} onDone={() => setFlight((cur) => (cur?.id === flight.id ? null : cur))} />}
    </div>,
    document.body,
  )
}
