import { motion } from 'motion/react'
import { Archive, ArrowLeft, ExternalLink, FlipHorizontal2, Package, PackageOpen } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, sized, type AlbumDetail } from '../api/client'
import { AlbumEditor, EDITOR_SECTIONS } from '../components/AlbumEditor'
import { JewelCase, type CaseView } from '../components/JewelCase'
import { albumCache } from '../lib/cache'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import './albumedit.css'

const VIEWS = [
  ['closed', '正面', Package],
  ['open', '打开', PackageOpen],
  ['back', '背面', FlipHorizontal2],
] as const

/**
 * Editing an album: its own page, with the case beside the forms so every
 * upload and packaging change shows on it at once.
 */
export default function AlbumEditPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [album, setAlbum] = useState<AlbumDetail>()
  const [error, setError] = useState('')
  const [view, setView] = useState<CaseView>('closed')
  const [discNo, setDiscNo] = useState(1)
  const [section, setSection] = useState(EDITOR_SECTIONS[0].id)

  useEffect(() => {
    let alive = true
    setAlbum(undefined)
    api
      .album(id)
      .then((d) => alive && setAlbum(d))
      .catch((e) => alive && setError((e as Error).message))
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
    return () => {
      alive = false
    }
  }, [id])

  // highlight the section being read
  useEffect(() => {
    if (!album) return
    const root = document.getElementById('main-scroll')
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setSection(top.target.id)
      },
      { root, rootMargin: '-15% 0px -60% 0px' },
    )
    EDITOR_SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [album])

  const changed = (d: AlbumDetail) => {
    setAlbum(d)
    albumCache.set(d.id, d)
  }

  const discIndex = Math.max(0, album?.discs.findIndex((d) => d.no === discNo) ?? 0)
  const art = useMemo(() => (album ? caseArt(packAlbum(album), discIndex) : undefined), [album, discIndex])

  if (error) return <div className="empty">{error}</div>
  if (album && !album.canEdit) return <div className="empty">没有编辑这张唱片的权限</div>

  return (
    <motion.div className="page edit-page" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <header className="edit-head">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="返回">
          <ArrowLeft size={18} />
        </button>
        <div className="edit-titles">
          <div className="kicker">编辑唱片</div>
          <h1>{album?.name ?? albumCache.get(id)?.name ?? ' '}</h1>
          <div className="edit-artist">{album?.artist}</div>
        </div>
        <span className="spacer" />
        <button className="btn ghost sm" onClick={() => navigate(`/cabinet?open=${encodeURIComponent(id)}`)}>
          <Archive size={15} /> 在唱片柜中查看
        </button>
        <button className="btn ghost sm" onClick={() => navigate(`/album/${encodeURIComponent(id)}`)}>
          <ExternalLink size={15} /> 专辑页
        </button>
      </header>

      <div className="edit-grid">
        <aside className="edit-side">
          <div className="edit-preview">
            {art && album ? (
              <JewelCase
                height={200}
                view={view}
                art={{ ...art, cover: sized(album.coverUrl, 600) ?? art.cover }}
                title={album.name}
                discIndex={discIndex}
                playing={false}
                onDisc={(i) => album.discs[i] && setDiscNo(album.discs[i].no)}
                onTurn={(i) => album.discs[i] && setDiscNo(album.discs[i].no)}
                onLid={() => setView((v) => (v === 'open' ? 'closed' : 'open'))}
                inside={<img className="edit-inside" src={art.bookletBack} alt="" />}
              />
            ) : (
              <div className="skel edit-preview-skel" />
            )}
          </div>
          <div className="edit-preview-ctl">
            <div className="seg">
              {VIEWS.map(([k, label, Icon]) => (
                <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>
                  {view === k && <motion.span layoutId="ed-view-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>
            {album && album.discs.length > 1 && (
              <div className="disc-pick">
                {album.discs.map((d) => (
                  <button key={d.no} className={d.no === discNo ? 'on' : ''} onClick={() => setDiscNo(d.no)}>
                    DISC {d.no}
                  </button>
                ))}
              </div>
            )}
          </div>
          <nav className="edit-nav">
            {EDITOR_SECTIONS.map((s) => (
              <a
                key={s.id}
                href={'#' + s.id}
                className={section === s.id ? 'on' : ''}
                onClick={(e) => {
                  e.preventDefault()
                  document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }}
              >
                {s.title}
              </a>
            ))}
          </nav>
        </aside>

        <div className="edit-main">
          {album ? (
            <AlbumEditor album={album} onChanged={changed} />
          ) : (
            Array.from({ length: 3 }, (_, i) => <div key={i} className="skel" style={{ height: 220, borderRadius: 16, marginBottom: 18 }} />)
          )}
        </div>
      </div>
    </motion.div>
  )
}
