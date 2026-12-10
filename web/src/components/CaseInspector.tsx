import { motion } from 'motion/react'
import { BookOpen, Orbit, Package, PackageOpen, Pause, Pencil, Play, RefreshCcw, Rotate3d, Tag, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { api, sized, type Album, type AlbumDetail } from '../api/client'
import { albumCache } from '../lib/cache'
import { caseArt } from '../packaging/caseArt'
import { CASE_TYPE_LABELS } from '../packaging/labels'
import { packAlbum } from '../packaging/liner'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { BookletReader } from './BookletReader'
import { findPlayerDiscRect, FlyingDisc, type DiscFlight } from './FlyingDisc'
import { DEFAULT_ORBIT, JewelCase, type OrbitState } from './JewelCase'
import './caseinspector.css'

type ActiveFlight = DiscFlight & { landed?: boolean }

interface Props {
  album: Album | AlbumDetail
  initialDiscNo?: number
  onClose: () => void
}

const ANGLE_PRESETS: readonly { id: string; label: string; rotX: number; rotY: number }[] = [
  { id: 'hero', label: '斜视', rotX: 12, rotY: -28 },
  { id: 'front', label: '正面', rotX: 4, rotY: 0 },
  { id: 'left', label: '左侧脊', rotX: 4, rotY: 90 },
  { id: 'back', label: '背面', rotX: 4, rotY: 180 },
  { id: 'right', label: '右侧口', rotX: 4, rotY: -90 },
  { id: 'top', label: '顶视', rotX: -72, rotY: -12 },
  { id: 'bottom', label: '底视', rotX: 72, rotY: -12 },
]

function nearestAngle(current: number, targetMod: number): number {
  const delta = ((((targetMod - current) % 360) + 540) % 360) - 180
  return current + delta
}

/**
 * Dedicated 360° free inspection viewer: drag to rotate across all faces and
 * edges, scroll to zoom, open/close lid, flip multi-disc trays, remove/attach
 * the OBI sash, or turn on the showcase turntable.
 */
export function CaseInspector({ album: initial, initialDiscNo = 1, onClose }: Props) {
  const navigate = useNavigate()
  const [detail, setDetail] = useState<AlbumDetail | undefined>(() => ('discs' in initial ? initial : undefined))
  const [orbit, setOrbit] = useState<OrbitState>(DEFAULT_ORBIT)
  const [lidOpen, setLidOpen] = useState(false)
  const [obiOff, setObiOff] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [discNo, setDiscNo] = useState(initialDiscNo)
  const [booklet, setBooklet] = useState<number | null>(null)
  const [flight, setFlight] = useState<ActiveFlight | null>(null)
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (booklet !== null) return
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
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        setOrbit((o) => ({ ...o, zoom: Math.min(2.4, Math.round((o.zoom + 0.15) * 100) / 100) }))
      } else if (e.key === '-') {
        e.preventDefault()
        setOrbit((o) => ({ ...o, zoom: Math.max(0.65, Math.round((o.zoom - 0.15) * 100) / 100) }))
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault()
        setLidOpen((v) => !v)
      } else if (e.key === 'r' || e.key === 'R' || e.key === '0') {
        e.preventDefault()
        setAutoRotate(false)
        setOrbit((o) => ({ rotX: DEFAULT_ORBIT.rotX, rotY: nearestAngle(o.rotY, DEFAULT_ORBIT.rotY), zoom: 1 }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [booklet, onClose])

  const base = detail ?? initial
  const discIndex = Math.max(0, detail?.discs.findIndex((d) => d.no === discNo) ?? 0)
  const art = useMemo(() => caseArt(packAlbum(base), discIndex), [base, discIndex])
  const songs = useMemo(() => detail?.discs.flatMap((d) => d.tracks) ?? [], [detail])

  const current = usePlayer((s) => s.queue[s.index])
  const isPlaying = usePlayer((s) => s.playing)
  const playingHere = current?.albumId === base.id
  const discPlaying = playingHere && isPlaying && current?.discNumber === discNo
  const P = usePlayer.getState()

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
    if (!songs.length) return
    if (playingHere && current?.discNumber === no) {
      P.toggle()
      return
    }
    const first = songs.findIndex((s) => s.discNumber === no)
    if (first >= 0) P.playList(songs, first)
  }

  const handleDiscClick = (i: number, discEl: HTMLDivElement) => {
    if (flight) return
    const no = detail?.discs[i]?.no
    if (no === undefined || !songs.length) return
    if (playingHere && current?.discNumber === no) {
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
        if (first >= 0) state.playList(songs, first)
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
      art: art.discs[i] ?? art.disc,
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
      art: art.discs[i] ?? art.disc,
      format: art.discFormats[i],
      from: fromRect,
      to: toRect,
      onLand: () => setFlight((cur) => (cur?.id === id ? { ...cur, landed: true } : cur)),
    })
  }

  const handlePlayAction = () => {
    if (playingHere && current?.discNumber === discNo) return P.toggle()
    if (lidOpen && !hiddenDiscs.includes(discIndex)) {
      const discEl = stageRef.current?.querySelector<HTMLDivElement>(`.jc-disc[data-disc-index="${discIndex}"]`)
      if (discEl) {
        handleDiscClick(discIndex, discEl)
        return
      }
    }
    playDiscNo(discNo)
  }

  const snapAngle = (rotX: number, rotY: number) => {
    setAutoRotate(false)
    setOrbit((o) => ({ ...o, rotX, rotY: nearestAngle(o.rotY, rotY) }))
  }

  const normYaw = Math.round(((((orbit.rotY % 360) + 540) % 360) - 180))
  const specLabel = `${CASE_TYPE_LABELS[art.caseType].name} · ${art.widthMm} × ${art.heightMm} × ${art.thicknessMm.toFixed(1)} mm`

  return createPortal(
    <motion.div
      className="ci"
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
            <Rotate3d size={14} /> 360° 实物检视 · {specLabel}
          </div>
          <h2 className="ci-title">{base.name}</h2>
          <div className="ci-artist">{base.artist}</div>
        </div>
        <div className="ci-top-actions">
          {detail && songs.length > 0 && (
            <button className="btn sm primary" onClick={handlePlayAction}>
              {discPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              {discPlaying ? '暂停' : detail.discs.length > 1 ? `播放 DISC ${discNo}` : '播放'}
            </button>
          )}
          {detail && (
            <button className="btn sm" onClick={() => setBooklet(0)}>
              <BookOpen size={14} /> 歌词本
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
              <Pencil size={14} /> 编辑包装
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="关闭 360° 检视">
            <X size={19} />
          </button>
        </div>
      </header>

      <div ref={stageRef} className="ci-stage-wrap">
        <JewelCase
          height={stageH}
          view="free"
          freeOpen={lidOpen}
          obiOff={obiOff}
          orbit={orbit}
          autoRotate={autoRotate}
          onOrbitChange={(next) => {
            setOrbit(next)
          }}
          art={{ ...art, cover: sized(base.coverUrl, 1000) ?? art.cover }}
          title={base.name}
          discIndex={discIndex}
          playing={discPlaying}
          hiddenDisc={hiddenDiscs}
          returnableDisc={flight || loadedDiscIndex < 0 ? null : loadedDiscIndex}
          onTurn={(i) => detail?.discs[i] && setDiscNo(detail.discs[i].no)}
          onDisc={handleDiscClick}
          onReturnDisc={handleReturnDisc}
          onLid={() => setLidOpen((v) => !v)}
          inside={
            detail ? (
              <button className="liner-inside" onClick={() => setBooklet(0)} aria-label="打开歌词本">
                <img src={art.bookletBack} alt="" />
              </button>
            ) : (
              <img className="edit-inside" src={art.bookletBack} alt="" />
            )
          }
        />
      </div>

      <footer className="ci-dock">
        <div className="ci-dock-row">
          <div className="ci-angles" role="group" aria-label="快速视角">
            {ANGLE_PRESETS.map((p) => (
              <button key={p.id} type="button" className="ci-chip" onClick={() => snapAngle(p.rotX, p.rotY)}>
                {p.label}
              </button>
            ))}
          </div>

          <span className="ci-sep" />

          <button type="button" className={'ci-chip' + (lidOpen ? ' on' : '')} onClick={() => setLidOpen((v) => !v)}>
            {lidOpen ? <PackageOpen size={14} /> : <Package size={14} />}
            {lidOpen ? '合上盒盖' : '打开盒盖'}
          </button>

          {art.obi && (
            <button
              type="button"
              className={'ci-chip' + (!obiOff && !lidOpen ? ' on' : '')}
              disabled={lidOpen}
              title={lidOpen ? '合上盒盖后可套上 OBI 纸带' : undefined}
              onClick={() => setObiOff((v) => !v)}
            >
              <Tag size={14} />
              {obiOff ? '套上 OBI' : '取下 OBI'}
            </button>
          )}

          <button type="button" className={'ci-chip' + (autoRotate ? ' on' : '')} onClick={() => setAutoRotate((v) => !v)}>
            <Orbit size={14} /> 自动旋转
          </button>

          <button
            type="button"
            className="ci-chip"
            onClick={() => {
              setAutoRotate(false)
              setOrbit((o) => ({ rotX: DEFAULT_ORBIT.rotX, rotY: nearestAngle(o.rotY, DEFAULT_ORBIT.rotY), zoom: 1 }))
            }}
            title="恢复初始角度与缩放 (快捷键 R)"
          >
            <RefreshCcw size={13} /> 重置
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
                    if (!lidOpen) setLidOpen(true)
                  }}
                >
                  DISC {d.no}
                </button>
              ))}
            </div>
          )}

          <div className="ci-zoom">
            <button
              type="button"
              className="icon-btn sm"
              aria-label="缩小"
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
              aria-label="缩放比例"
              onChange={(e) => setOrbit((o) => ({ ...o, zoom: Number(e.target.value) }))}
            />
            <button
              type="button"
              className="icon-btn sm"
              aria-label="放大"
              onClick={() => setOrbit((o) => ({ ...o, zoom: Math.min(2.4, Math.round((o.zoom + 0.15) * 100) / 100) }))}
            >
              <ZoomIn size={14} />
            </button>
            <span className="ci-readout">{orbit.zoom.toFixed(2)}×</span>
          </div>

          <span className="ci-hint">
            拖拽任意方向 360° 旋转 · 滚轮缩放 · 水平 {normYaw}° / 俯仰 {Math.round(orbit.rotX)}°
          </span>
        </div>
      </footer>

      {booklet !== null && detail && <BookletReader album={detail} start={booklet} onClose={() => setBooklet(null)} />}
      {flight && <FlyingDisc key={flight.id} flight={flight} onDone={() => setFlight((cur) => (cur?.id === flight.id ? null : cur))} />}
    </motion.div>,
    document.body,
  )
}
