import { AnimatePresence, motion } from 'motion/react'
import { Search, X } from 'lucide-react'
import { forwardRef, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, sized, type Album, type Artist, type Song } from '../api/client'
import { useT } from '../i18n'
import { fmtTime } from '../lib/format'
import { useMobile } from '../lib/mobile'
import { usePlayer } from '../store/player'
import { AlbumCard } from './AlbumCard'
import { Cover } from './Cover'
import { SongActions } from './SongActions'

export type SearchHits = { artists: Artist[]; albums: Album[]; songs: Song[] }
type Filter = 'all' | 'songs' | 'albums' | 'artists'

/** Searches the library as the query is typed (a little after the last key). */
export function useSearch(query: string) {
  const [res, setRes] = useState<SearchHits>()
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const term = query.trim()
    setLoading(false)
    setRes(undefined)
    if (!term) return
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        setRes(await api.search(term, ctrl.signal))
      } catch {
        /* aborted or failed */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 220)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [query])
  return { res, loading }
}

/** The search field of the albums page. */
export const SearchField = forwardRef<
  HTMLInputElement,
  { value: string; onChange: (v: string) => void; loading: boolean; className?: string }
>(function SearchField({ value, onChange, loading, className }, ref) {
  const t = useT()
  return (
    <form
      className={'search-box' + (className ? ' ' + className : '')}
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        ;(e.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur()
      }}
    >
      <Search size={18} />
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault()
            onChange('')
          }
        }}
        placeholder={t('library.search.placeholder')}
        aria-label={t('common.nav.search')}
      />
      {loading && <span className="spinner" />}
      {value && (
        <button type="button" className="icon-btn sm" aria-label={t('common.actions.clear')} onClick={() => onChange('')}>
          <X size={16} />
        </button>
      )}
    </form>
  )
})

/** Songs, albums and artists found; on a phone with filter chips. */
export function SearchResults({ query, res }: { query: string; res: SearchHits }) {
  const t = useT()
  const mobile = useMobile()
  const [filter, setFilter] = useState<Filter>('all')
  useEffect(() => setFilter('all'), [res])
  const P = usePlayer.getState()
  const empty = !res.artists.length && !res.albums.length && !res.songs.length
  const shows = (key: Filter) => !mobile || filter === 'all' || filter === key

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={query}
        className="search-results"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
        {mobile && !empty && (
          <div className="search-filters">
            {(['all', 'songs', 'albums', 'artists'] as const).map(
              (key) =>
                (key === 'all' || res[key].length > 0) && (
                  <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                    {key === 'all' ? t('common.actions.all') : t(`library.search.${key}`)}
                  </button>
                ),
            )}
          </div>
        )}
        {shows('albums') && !!res.albums.length && (
          <>
            <div className="section-title">{t('library.search.albums')}</div>
            <div className="agrid">
              {res.albums.map((a, i) => (
                <AlbumCard key={a.id} album={a} index={i} source="search" />
              ))}
            </div>
          </>
        )}
        {shows('songs') && !!res.songs.length && (
          <>
            <div className="section-title">{t('library.search.songs')}</div>
            <div className="song-rows">
              {res.songs.map((s, i) => (
                <div key={s.id} className="song-row" onClick={() => P.playList(res.songs, i, { source: 'search' })}>
                  <Cover src={sized(s.coverUrl, 80)} className="song-row-cover" />
                  <div className="song-row-main">
                    <div className="song-row-title">{s.title}</div>
                    <div className="faint song-row-sub">
                      {s.artist} ·{' '}
                      {mobile ? (
                        s.album
                      ) : (
                        <Link to={`/album/${s.albumId}`} onClick={(e) => e.stopPropagation()}>
                          {s.album}
                        </Link>
                      )}
                    </div>
                  </div>
                  <span className="faint">{fmtTime(s.duration)}</span>
                  {mobile && <SongActions song={s} showAlbum />}
                </div>
              ))}
            </div>
          </>
        )}
        {shows('artists') && !!res.artists.length && (
          <>
            <div className="section-title">{t('library.search.artists')}</div>
            <div className="chips-row">
              {res.artists.map((a) => (
                <Link key={a.id} to={`/artist/${a.id}`} className="btn">
                  {a.name}
                </Link>
              ))}
            </div>
          </>
        )}
        {empty && <div className="empty">{t('library.search.empty', { query })}</div>}
      </motion.div>
    </AnimatePresence>
  )
}
