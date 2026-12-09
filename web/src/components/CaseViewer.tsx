import { motion, useAnimate } from 'motion/react'
import { BookOpen, ExternalLink, FlipHorizontal2, Package, PackageOpen, Pause, Pencil, Play, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { api, sized, type Album, type AlbumDetail } from '../api/client'
import { albumCache } from '../lib/cache'
import { fmtLong } from '../lib/format'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { BookletReader } from './BookletReader'
import { JewelCase, type CaseView } from './JewelCase'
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

/**
 * The case pulled out of the cabinet: it leaves its slot edge-on, turns to
 * show the front, then opens to the disc. Front, inside and back can be
 * looked at; the disc plays from here.
 */
export function CaseViewer({ album, from, findSlot, onClosed }: Props) {
  const navigate = useNavigate()
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const [detail, setDetail] = useState<AlbumDetail>()
  const [view, setView] = useState<CaseView>('spine')
  const [closing, setClosing] = useState(false)
  const [discNo, setDiscNo] = useState(1)
  const [booklet, setBooklet] = useState<number | null>(null)
  const timers = useRef<number[]>([])
  const H = Math.round(Math.max(170, Math.min(340, window.innerHeight * 0.4, window.innerWidth / 2.6)))

  const current = usePlayer((s) => s.queue[s.index])
  const isPlaying = usePlayer((s) => s.playing)
  const playingHere = current?.albumId === album.id
  const P = usePlayer.getState()

  useEffect(() => {
    let alive = true
    api
      .album(album.id)
      .then((d) => alive && setDetail(d))
      .catch((e) => toast((e as Error).message, 'error'))
    return () => {
      alive = false
    }
  }, [album.id])

  useEffect(() => {
    if (playingHere && current) setDiscNo(current.discNumber)
  }, [playingHere, current])

  // fly out of the slot: start at the spine, edge-on and shelf-sized
  useLayoutEffect(() => {
    const el = scope.current
    const to = el.getBoundingClientRect()
    const dx = from.x + from.width / 2 - (to.x + to.width / 2)
    const dy = from.y + from.height / 2 - (to.y + to.height / 2)
    const s = from.height / H
    void animate(el, { x: [dx, 0], y: [dy, 0], scale: [s, 1] }, fly)
    timers.current.push(
      window.setTimeout(() => setView('closed'), 380),
      window.setTimeout(() => setView((v) => (v === 'closed' ? 'open' : v)), 1250),
    )
    const t = timers.current
    return () => t.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // a view picked by hand ends the entrance sequence
  const pick = (v: CaseView) => {
    timers.current.forEach(clearTimeout)
    setView(v)
  }

  const close = async () => {
    if (closing) return
    setClosing(true)
    timers.current.forEach(clearTimeout)
    setView('spine')
    const el = scope.current
    const slot = findSlot() ?? from
    const to = el.getBoundingClientRect()
    await new Promise((r) => setTimeout(r, 420))
    await animate(
      el,
      {
        x: slot.x + slot.width / 2 - (to.x + to.width / 2),
        y: slot.y + slot.height / 2 - (to.y + to.height / 2),
        scale: slot.height / H,
      },
      { type: 'spring', stiffness: 220, damping: 28 },
    )
    onClosed()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && booklet === null) void close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const base = detail ?? album
  const discIndex = Math.max(0, detail?.discs.findIndex((d) => d.no === discNo) ?? 0)
  const art = useMemo(() => caseArt(packAlbum(base), discIndex), [base, discIndex])
  const songs = useMemo(() => detail?.discs.flatMap((d) => d.tracks) ?? [], [detail])
  const discTracks = detail?.discs.find((d) => d.no === discNo)?.tracks ?? []
  const discPlaying = playingHere && isPlaying && current?.discNumber === discNo

  const playDiscNo = (no: number) => {
    if (playingHere && current?.discNumber === no) return P.toggle()
    const first = songs.findIndex((s) => s.discNumber === no)
    if (first >= 0) P.playList(songs, first)
  }
  const playDisc = () => playDiscNo(discNo)
  const openPage = (edit = false) => {
    albumCache.set(album.id, detail ?? album)
    onClosed()
    navigate(`/album/${encodeURIComponent(album.id)}${edit ? '/edit' : ''}`)
  }

  return createPortal(
    <div className={'cv' + (closing ? ' closing' : '')} style={{ '--cv-bg': art.color } as CSSProperties}>
      <motion.div
        className="cv-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: closing ? 0 : 1 }}
        transition={{ duration: closing ? 0.5 : 0.35, delay: closing ? 0.25 : 0 }}
        onClick={() => void close()}
      />
      <div className="cv-stage">
        <div ref={scope} className="cv-case">
          <JewelCase
            height={H}
            view={view}
            art={{ ...art, cover: sized(base.coverUrl, 900) ?? art.cover }}
            title={base.name}
            discIndex={discIndex}
            onTurn={(i) => detail?.discs[i] && setDiscNo(detail.discs[i].no)}
            playing={discPlaying}
            onDisc={(i) => {
              const no = detail?.discs[i]?.no
              if (no === undefined) return
              if (no === discNo) return playDisc()
              setDiscNo(no)
              playDiscNo(no)
            }}
            onLid={() => pick(view === 'open' ? 'closed' : 'open')}
            inside={
              <button className="liner-inside" onClick={() => setBooklet(0)} aria-label="打开歌词本">
                <img src={art.bookletBack} alt="" />
              </button>
            }
          />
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
              {base.year ? <span>{base.year}</span> : null}
              {detail && <span>{fmtLong(detail.duration)}</span>}
            </div>
            <h2 className="cv-title">{base.name}</h2>
            <div className="cv-artist">{base.artist}</div>
          </div>
          {detail?.canEdit && (
            <button className="icon-btn" onClick={() => openPage(true)} aria-label="编辑" title="编辑唱片">
              <Pencil size={17} />
            </button>
          )}
          <button className="icon-btn" onClick={() => void close()} aria-label="放回唱片柜">
            <X size={18} />
          </button>
        </div>

        <div className="seg cv-views">
          {(
            [
              ['closed', '正面', Package],
              ['open', '打开', PackageOpen],
              ['back', '背面', FlipHorizontal2],
            ] as const
          ).map(([k, label, Icon]) => (
            <button key={k} className={view === k ? 'on' : ''} onClick={() => pick(k)} disabled={closing}>
              {view === k && <motion.span layoutId="cv-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        {detail && detail.discs.length > 1 && (
          <div className="disc-pick">
            {detail.discs.map((d) => (
              <button key={d.no} className={d.no === discNo ? 'on' : ''} onClick={() => setDiscNo(d.no)}>
                DISC {d.no}
              </button>
            ))}
          </div>
        )}

        <ol className="cv-tracks">
          {discTracks.map((t) => (
            <li
              key={t.id}
              className={current?.id === t.id ? 'on' : ''}
              onClick={() => P.playList(songs, Math.max(0, songs.indexOf(t)))}
            >
              <span className="cv-no">{t.track || ''}</span>
              <span className="cv-name">{t.title}</span>
            </li>
          ))}
          {!detail && Array.from({ length: 6 }, (_, i) => <li key={i} className="skel" style={{ height: 22 }} />)}
        </ol>

        <div className="cv-actions">
          <button className="btn primary" onClick={playDisc} disabled={!songs.length}>
            {discPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            {discPlaying ? '暂停' : detail && detail.discs.length > 1 ? `播放 DISC ${discNo}` : '播放'}
          </button>
          <button className="btn" onClick={() => setBooklet(0)} disabled={!detail}>
            <BookOpen size={15} /> 歌词本
          </button>
          <span className="spacer" />
          <button className="btn ghost sm" onClick={() => openPage()}>
            <ExternalLink size={14} /> 专辑页
          </button>
        </div>
      </motion.aside>
      {booklet !== null && detail && <BookletReader album={detail} start={booklet} onClose={() => setBooklet(null)} />}
    </div>,
    document.body,
  )
}
