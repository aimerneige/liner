import { motion } from 'motion/react'
import { Disc3, LayoutGrid, Library } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, type Album, type AlbumListType } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { Shelf } from '../components/Shelf'
import { toast, useUI } from '../store/ui'

const SORTS: { value: AlbumListType; label: string }[] = [
  { value: 'newest', label: '最近添加' },
  { value: 'alphabeticalByName', label: '专辑名' },
  { value: 'alphabeticalByArtist', label: '艺术家' },
  { value: 'byYear', label: '年份' },
  { value: 'recent', label: '最近播放' },
  { value: 'frequent', label: '最常播放' },
  { value: 'starred', label: '收藏' },
  { value: 'random', label: '随机' },
]

const PAGE = 80

/** Kept across navigations so returning to the library is instant. */
const memo: { type?: AlbumListType; albums: Album[]; hasMore: boolean; scroll: number } = { albums: [], hasMore: true, scroll: 0 }

export default function LibraryPage() {
  const view = useUI((s) => s.libraryView)
  const setView = useUI((s) => s.setLibraryView)
  const [type, setType] = useState<AlbumListType>(() => memo.type ?? ((localStorage.getItem('liner.sort') as AlbumListType) || 'newest'))
  const [albums, setAlbums] = useState<Album[]>(() => (memo.type === type ? memo.albums : []))
  const [hasMore, setHasMore] = useState(memo.type === type ? memo.hasMore : true)
  const [loading, setLoading] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)
  const loadingRef = useRef(false)

  const load = useCallback(
    async (reset: boolean) => {
      if (loadingRef.current) return
      loadingRef.current = true
      setLoading(true)
      try {
        const offset = reset ? 0 : memo.albums.length
        const r = await api.albums(type, PAGE, offset)
        const next = reset ? r.albums : [...memo.albums, ...r.albums.filter((a) => !memo.albums.some((b) => b.id === a.id))]
        Object.assign(memo, { type, albums: next, hasMore: r.hasMore })
        setAlbums(next)
        setHasMore(r.hasMore)
      } catch (e) {
        toast((e as Error).message, 'error')
        setHasMore(false)
      } finally {
        loadingRef.current = false
        setLoading(false)
      }
    },
    [type],
  )

  useEffect(() => {
    localStorage.setItem('liner.sort', type)
    if (memo.type !== type) {
      memo.albums = []
      memo.scroll = 0
      setAlbums([])
      void load(true)
    }
  }, [type, load])

  // restore scroll position, remember it on leave
  useLayoutEffect(() => {
    const el = document.getElementById('main-scroll')
    if (el && memo.scroll) el.scrollTo({ top: memo.scroll, behavior: 'instant' })
    return () => {
      if (el) memo.scroll = el.scrollTop
    }
  }, [])

  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasMore) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && void load(false), { rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, load, albums.length])

  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <div className="page-head">
        <div>
          <div className="page-sub">
            <Library size={13} style={{ verticalAlign: -2 }} /> 资料库
          </div>
          <h1 className="page-title">唱片架</h1>
        </div>
        <span className="spacer" />
        <select className="select" style={{ width: 130 }} value={type} onChange={(e) => setType(e.target.value as AlbumListType)}>
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <div className="seg">
          {(
            [
              ['grid', '封面', LayoutGrid],
              ['shelf', 'CD 架', Disc3],
            ] as const
          ).map(([k, label, Icon]) => (
            <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>
              {view === k && <motion.span layoutId="view-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {view === 'grid' ? (
        <div className="agrid">
          {albums.map((a, i) => (
            <AlbumCard key={a.id} album={a} index={i} />
          ))}
          {loading &&
            Array.from({ length: albums.length ? 6 : 18 }, (_, i) => (
              <div key={'s' + i} className="acard">
                <div className="skel" style={{ aspectRatio: '1' }} />
                <div className="skel" style={{ height: 14, marginTop: 12, width: '70%' }} />
              </div>
            ))}
        </div>
      ) : (
        <Shelf albums={albums} />
      )}
      {!loading && !albums.length && <div className="empty">还没有唱片。在 Navidrome 中添加音乐后会出现在这里。</div>}
      <div ref={sentinel} style={{ height: 1 }} />
    </motion.div>
  )
}
