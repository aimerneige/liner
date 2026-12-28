import { LibraryHeader } from '../components/MobileNavigation'
import { AnimatePresence } from 'motion/react'
import { MobileSheet } from '../components/MobileSheet'
import { useMobile } from '../lib/mobile'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Bookmark, Check, Disc3, Import, LayoutGrid, List } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, type Album, type AlbumListType, type Asset, type SortOrder } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { FetchCoversButton } from '../components/FetchCoversButton'
import { useT } from '../i18n'
import { ALBUM_SORTS, savedOrder, savedOwned, savedSort, saveOwned, saveSort } from '../lib/albumSort'
import { isDesktop } from '../lib/desktop'
import { openImport, useImport } from '../lib/importMusic'
import { useFlip } from '../lib/motion'
import { useScan } from '../lib/useScan'
import { toast, useUI } from '../store/ui'
import { Choice } from './settings/parts'
import { Select } from '../components/Select'
import { LibraryIssues } from '../components/LibraryIssues'
import { SearchField, SearchResults, useSearch } from '../components/SearchResults'

const PAGE = 80

/** Kept across navigations so returning to the library is instant. */
const memo: { key?: string; albums: Album[]; hasMore: boolean; scroll: number; came: number } = { albums: [], hasMore: true, scroll: 0, came: 0 }

export default function LibraryPage() {
  const t = useT()
  const mobile = useMobile()
  const [sorting, setSorting] = useState(false)
  const [list, setList] = useState(() => localStorage.getItem('liner.mobileList') === 'true')
  /** without it, what was chosen before waits for it to be turned on again */
  const collection = useUI((s) => !!s.me?.collection)
  const sorts = ALBUM_SORTS.filter((s) => collection || s !== 'byPurchase')
  const [sort, setSort] = useState(() => ({ type: savedSort(), order: savedOrder(savedSort()) }))
  const { type, order } = sorts.includes(sort.type) ? sort : { type: sorts[0], order: savedOrder(sorts[0]) }
  const [onlyOwned, setOwned] = useState(savedOwned)
  const owned = collection && onlyOwned
  const key = `${type} ${order} ${owned}`
  const [albums, setAlbums] = useState<Album[]>(() => (memo.key === key ? memo.albums : []))
  const [hasMore, setHasMore] = useState(memo.key === key ? memo.hasMore : true)
  const [busy, setBusy] = useState(false)
  /** the albums shown are still in the order before; the new one is on its way */
  const [stale, setStale] = useState(false)
  /** these were on the page before it was left, and so stand still */
  const [settled] = useState(() => new Set(albums.map((a) => a.id)))
  const grid = useRef<HTMLDivElement>(null)
  const flip = useFlip(grid, '.acard[data-album]', (el) => el.dataset.album)
  const setType = (type: AlbumListType) => setSort({ type, order: savedOrder(type) })
  const setOrder = (order: SortOrder) => setSort({ type, order })
  const OrderIcon = order === 'asc' ? ArrowUpNarrowWide : ArrowDownWideNarrow
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const sentinel = useRef<HTMLDivElement>(null)
  const loading = useRef<object | null>(null)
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
      if (!reset && loading.current) return
      // a new list takes over from one still on its way
      const run = (loading.current = {})
      setBusy(true)
      try {
        const r = await api.albums(type, PAGE, reset ? 0 : memo.albums.length, order, undefined, owned)
        if (loading.current !== run) return
        const next = reset ? r.albums : [...memo.albums, ...r.albums.filter((a) => !memo.albums.some((b) => b.id === a.id))]
        Object.assign(memo, { key, albums: next, hasMore: r.hasMore })
        if (reset) {
          // the albums on both lists glide to where they now belong
          flip.snapshot()
          setStale(false)
          document.getElementById('main-scroll')?.scrollTo({ top: 0, behavior: 'instant' })
        }
        setAlbums(next)
        setHasMore(r.hasMore)
      } catch (e) {
        if (loading.current !== run) return
        toast((e as Error).message, 'error')
        if (reset) {
          setAlbums([])
          setStale(false)
        }
        setHasMore(false)
      } finally {
        if (loading.current === run) {
          loading.current = null
          setBusy(false)
        }
      }
    },
    [type, order, owned, key, flip],
  )
  // a list on its way when the page is left must not land in the memo
  useEffect(() => () => void (loading.current = null), [])

  // returning with a cached list: show it at once, refresh it quietly
  // (covers, disc photos and names may have been edited meanwhile)
  useEffect(() => {
    if (memo.key !== key || !memo.albums.length) return
    let alive = true
    api
      .albums(type, Math.min(500, memo.albums.length), 0, order, undefined, owned)
      .then((r) => {
        if (!alive || memo.key !== key) return
        const fresh = new Map(r.albums.map((a) => [a.id, a]))
        // a corrected year or release date moves the album
        const next = (owned || type === 'byYear' || type === 'byReleaseDate' || type === 'byPurchase') && r.albums.length >= memo.albums.length ? r.albums : memo.albums.map((a) => fresh.get(a.id) ?? a)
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
    saveSort(sort.type, sort.order)
    saveOwned(onlyOwned)
    if (memo.key !== key) {
      memo.albums = []
      memo.scroll = 0
      setStale(true)
      void load(true)
    }
  }, [sort, onlyOwned, key, load])

  // a new library fills up while the music is read
  const nothing = !busy && !albums.length
  const empty = nothing && !owned
  const { can: canImport, came } = useImport()
  const caughtUp = () => {
    memo.came = came
    void load(true)
  }
  // music may also have been imported while another page was shown
  const scan = useScan(isDesktop || empty, empty, caughtUp, came > memo.came ? came : 0)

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

  const importButton = (
    <button className="icon-btn" title={t('library.import.title')} aria-label={t('library.import.title')} onClick={openImport}>
      <Import size={18} />
    </button>
  )
  return (
    <div className="page">
      {mobile ? (
        <LibraryHeader
          actions={
            <>
              {canImport && importButton}
              {canEdit && <FetchCoversButton onFetched={coverFetched} />}
            </>
          }
        >
          <button className="sort-button" onClick={() => setSorting(true)} aria-label={t('common.actions.sort')}>
            <OrderIcon size={18} />
            <span>{t(`library.sort.${type}`)}</span>
          </button>
          <button
            className="icon-btn"
            aria-label={t(list ? 'common.actions.grid' : 'common.actions.list')}
            onClick={() => {
              localStorage.setItem('liner.mobileList', String(!list))
              flip.snapshot()
              setList(!list)
            }}
          >
            {list ? <LayoutGrid size={19} /> : <List size={21} />}
          </button>
          <AnimatePresence>
          {sorting && (
            <MobileSheet title={t('common.actions.sort')} onClose={() => setSorting(false)}>
              {type !== 'random' && (
                <Choice
                  value={order}
                  options={[
                    ['asc', t('library.sortOrder.asc')],
                    ['desc', t('library.sortOrder.desc')],
                  ]}
                  onChange={setOrder}
                />
              )}
              {sorts.map((s) => (
                <button
                  key={s}
                  className="sheet-action"
                  aria-pressed={type === s}
                  onClick={() => {
                    setType(s)
                    setSorting(false)
                  }}
                >
                  {t(`library.sort.${s}`)} {type === s && <Check size={19} />}
                </button>
              ))}
              {collection && (
                <>
                  <button className="sheet-action" aria-pressed={owned} onClick={() => setOwned(!owned)}>
                    {t('library.collection.ownedOnly')} {owned && <Check size={19} />}
                  </button>
                  <Link className="sheet-action" to="/wishes">
                    <Bookmark />
                    {t('library.wishes.title')}
                  </Link>
                </>
              )}
            </MobileSheet>
          )}
          </AnimatePresence>
        </LibraryHeader>
      ) : (
        <div className="page-head">
          <h1 className="page-title">{t('library.title')}</h1>
          <span className="spacer" />
          <SearchField ref={searchInput} className="library-search" value={query} onChange={setQuery} loading={found.loading} />
          {canImport && importButton}
          {canEdit && <FetchCoversButton onFetched={coverFetched} />}
          {collection && (
            <>
              <Link className="icon-btn" to="/wishes" title={t('library.wishes.title')} aria-label={t('library.wishes.title')}>
                <Bookmark size={18} />
              </Link>
              <button
                className={'icon-btn' + (owned ? ' on' : '')}
                aria-pressed={owned}
                title={t('library.collection.ownedOnly')}
                aria-label={t('library.collection.ownedOnly')}
                onClick={() => setOwned(!owned)}
              >
                <Disc3 size={18} />
              </button>
            </>
          )}
          <div className="sort-pick">
            <Select
              style={{ width: 150 }}
              value={type}
              onChange={setType}
              aria-label={t('common.actions.sort')}
              options={sorts.map((s) => ({ value: s, label: t(`library.sort.${s}`) }))}
            />
            <button
              className="icon-btn sort-order"
              disabled={type === 'random'}
              aria-label={t(`library.sortOrder.${order}`)}
              title={t(`library.sortOrder.${order}`)}
              onClick={() => setOrder(order === 'asc' ? 'desc' : 'asc')}
            >
              <OrderIcon size={18} />
            </button>
          </div>
        </div>
      )}

      {mobile && (
        <div className="search-head">
          <SearchField ref={searchInput} value={query} onChange={setQuery} loading={found.loading} />
        </div>
      )}
      {scan && (
        <div className="library-scan" role="status">
          <span className="spinner" /> {t('library.reading', { count: scan.songs })}
        </div>
      )}
      {!searching && <LibraryIssues onOpen={openIssue} />}

      {searching ? (
        found.res && <SearchResults query={query.trim()} res={found.res} />
      ) : (
        <>
          <div ref={grid} className={'agrid' + (mobile && list ? ' album-list' : '') + (stale && albums.length ? ' stale' : '')} aria-busy={stale}>
            {albums.map((a, i) => (
              <AlbumCard key={a.id} album={a} index={i} settled={settled.has(a.id)} />
            ))}
            {busy &&
              !(stale && albums.length) &&
              Array.from({ length: albums.length ? 6 : 18 }, (_, i) => (
                <div key={'s' + i} className="acard">
                  <div className="skel" style={{ aspectRatio: '1' }} />
                  <div className="skel" style={{ height: 14, marginTop: 12, width: '70%' }} />
                </div>
              ))}
          </div>
          {empty && !scan && (
            <div className="empty">
              {t('library.empty')}
              {canImport && (
                <button className="btn primary" onClick={openImport}>
                  <Import size={16} /> {t('library.import.title')}
                </button>
              )}
            </div>
          )}
          {nothing && owned && <div className="empty">{t('library.cabinet.emptyFiltered')}</div>}
          <div ref={sentinel} style={{ height: 1 }} />
        </>
      )}
    </div>
  )
}
