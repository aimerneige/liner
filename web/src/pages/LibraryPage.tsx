import { motion } from 'motion/react'
import { LibraryHeader } from '../components/MobileNavigation'
import { MobileSheet } from '../components/MobileSheet'
import { useMobile } from '../lib/mobile'
import { ArrowDownWideNarrow, Check, LayoutGrid, Library, List } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, type Album, type AlbumListType, type Asset } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { FetchCoversButton } from '../components/FetchCoversButton'
import { useT } from '../i18n'
import { toast, useUI } from '../store/ui'
import { Select } from '../components/Select'
import { LibraryIssues } from '../components/LibraryIssues'
import { SearchField, SearchResults, useSearch } from '../components/SearchResults'

const SORTS: { value: AlbumListType; labelKey: `library.sort.${AlbumListType}` }[] = [
  { value: 'newest', labelKey: 'library.sort.newest' },
  { value: 'alphabeticalByName', labelKey: 'library.sort.alphabeticalByName' },
  { value: 'alphabeticalByArtist', labelKey: 'library.sort.alphabeticalByArtist' },
  { value: 'byYear', labelKey: 'library.sort.byYear' },
  { value: 'recent', labelKey: 'library.sort.recent' },
  { value: 'frequent', labelKey: 'library.sort.frequent' },
  { value: 'starred', labelKey: 'library.sort.starred' },
  { value: 'random', labelKey: 'library.sort.random' },
]

const PAGE = 80

/** Kept across navigations so returning to the library is instant. */
const memo: { type?: AlbumListType; albums: Album[]; hasMore: boolean; scroll: number } = { albums: [], hasMore: true, scroll: 0 }

export default function LibraryPage() {
  const t = useT()
  const mobile = useMobile()
  const [sorting, setSorting] = useState(false)
  const [list, setList] = useState(() => localStorage.getItem('liner.mobileList') === 'true')
  const [type, setType] = useState<AlbumListType>(() => memo.type ?? ((localStorage.getItem('liner.sort') as AlbumListType) || 'newest'))
  const [albums, setAlbums] = useState<Album[]>(() => (memo.type === type ? memo.albums : []))
  const [hasMore, setHasMore] = useState(memo.type === type ? memo.hasMore : true)
  const [loading, setLoading] = useState(false)
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const sentinel = useRef<HTMLDivElement>(null)
  const loadingRef = useRef(false)
  const navigate = useNavigate()

  // the search lives in the address (?q=), so back and reload keep it
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const setQuery = (v: string) => setParams(v ? { q: v } : {}, { replace: true })
  const searching = !!query.trim()
  const found = useSearch(query)
  const searchInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || el.closest('input, textarea, select, [contenteditable], dialog[open]')) return
      e.preventDefault()
      searchInput.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const openIssue = (folder: string) => navigate('/tags' + (folder ? '?p=' + encodeURIComponent(folder) : ''), { state: { back: '/' } })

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

  // returning with a cached list: show it at once, refresh it quietly
  // (covers, disc photos and names may have been edited meanwhile)
  useEffect(() => {
    if (memo.type !== type || !memo.albums.length) return
    let alive = true
    api
      .albums(type, Math.min(500, memo.albums.length), 0)
      .then((r) => {
        if (!alive || memo.type !== type) return
        const fresh = new Map(r.albums.map((a) => [a.id, a]))
        const next = memo.albums.map((a) => fresh.get(a.id) ?? a)
        memo.albums = next
        setAlbums(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    localStorage.setItem('liner.sort', type)
    if (memo.type !== type) {
      memo.albums = []
      memo.scroll = 0
      setAlbums([])
      void load(true)
    }
  }, [type, load])

  const coverFetched = (albumId: string, cover: Asset) => {
    memo.albums = memo.albums.map((a) => (a.id === albumId ? { ...a, coverUrl: cover.url } : a))
    setAlbums(memo.albums)
  }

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
    if (!el || !hasMore || searching) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && void load(false), { rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, load, albums.length, searching])

  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      {mobile ? (
        <LibraryHeader actions={canEdit && <FetchCoversButton onFetched={coverFetched} />}>
          <button className="sort-button" onClick={() => setSorting(true)} aria-label={t('common.actions.sort')}>
            <ArrowDownWideNarrow size={18} />
            <span>{t(`library.sort.${type}`)}</span>
          </button>
          <button
            className="icon-btn"
            aria-label={t(list ? 'common.actions.grid' : 'common.actions.list')}
            onClick={() => {
              localStorage.setItem('liner.mobileList', String(!list))
              setList(!list)
            }}
          >
            {list ? <LayoutGrid size={19} /> : <List size={21} />}
          </button>
          {sorting && (
            <MobileSheet title={t('common.actions.sort')} onClose={() => setSorting(false)}>
              {SORTS.map((s) => (
                <button
                  key={s.value}
                  className="sheet-action"
                  aria-pressed={type === s.value}
                  disabled={loading}
                  onClick={() => {
                    setType(s.value)
                    setSorting(false)
                  }}
                >
                  {t(s.labelKey)} {type === s.value && <Check size={19} />}
                </button>
              ))}
            </MobileSheet>
          )}
        </LibraryHeader>
      ) : (
        <div className="page-head">
          <div>
            <div className="page-sub">
              <Library size={13} style={{ verticalAlign: -2 }} /> {t('library.kicker')}
            </div>
            <h1 className="page-title">{t('library.title')}</h1>
          </div>
          <span className="spacer" />
          <SearchField ref={searchInput} className="library-search" value={query} onChange={setQuery} loading={found.loading} />
          {canEdit && <FetchCoversButton onFetched={coverFetched} />}
          <Select
            style={{ width: 150 }}
            value={type}
            onChange={setType}
            options={SORTS.map((s) => ({ value: s.value, label: t(s.labelKey) }))}
          />
        </div>
      )}

      {mobile && (
        <div className="search-head">
          <SearchField ref={searchInput} value={query} onChange={setQuery} loading={found.loading} />
        </div>
      )}
      {!searching && <LibraryIssues onOpen={openIssue} />}

      {searching ? (
        found.res && <SearchResults query={query.trim()} res={found.res} />
      ) : (
        <>
          <div className={mobile && list ? 'agrid album-list' : 'agrid'}>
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
          {!loading && !albums.length && <div className="empty">{t('library.empty')}</div>}
          <div ref={sentinel} style={{ height: 1 }} />
        </>
      )}
    </motion.div>
  )
}
