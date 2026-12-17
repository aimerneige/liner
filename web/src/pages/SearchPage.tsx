import { SongActions } from '../components/SongActions'
import { useMobile } from '../lib/mobile'
import { AnimatePresence, motion } from 'motion/react'
import { Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, sized, type Album, type Artist, type Song } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { Cover } from '../components/Cover'
import { useT } from '../i18n'
import { fmtTime } from '../lib/format'
import { usePlayer } from '../store/player'

export default function SearchPage() {
  const t = useT()
  const mobile = useMobile()
  const [filter, setFilter] = useState<'all' | 'songs' | 'albums' | 'artists'>('all')
  const [recent, setRecent] = useState<Album[]>([])
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [res, setRes] = useState<{ artists: Artist[]; albums: Album[]; songs: Song[] }>()
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!input.current?.value) input.current?.focus()
    if (!mobile) return
    let active = true
    api
      .albums('recent', 8, 0)
      .then((r) => {
        if (active) setRecent(r.albums)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [mobile])
  useEffect(() => {
    const term = q.trim()
    setParams(term ? { q: term } : {}, { replace: true })
    setFilter('all')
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
  }, [q, setParams])

  const P = usePlayer.getState()
  const empty = res && !res.artists.length && !res.albums.length && !res.songs.length

  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {mobile && <h1 className="page-title">{t('common.nav.search')}</h1>}
      <div className="search-head">
        <form
          className="search-box"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            input.current?.blur()
          }}
        >
          <Search size={20} />
          <input
            ref={input}
            enterKeyHint="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('library.search.placeholder')}
          />
          {loading && <span className="spinner" />}
          {mobile && q && (
            <button
              type="button"
              className="icon-btn"
              aria-label={t('common.actions.clear')}
              onClick={() => {
                setQ('')
                input.current?.focus()
              }}
            >
              <X size={19} />
            </button>
          )}
        </form>
        {mobile && res && !empty && (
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
      </div>
      {mobile && !q.trim() && !!recent.length && (
        <>
          <div className="section-title">{t('library.sort.recent')}</div>
          <div className="agrid">
            {recent.map((a, i) => (
              <AlbumCard key={a.id} album={a} index={i} source="search" />
            ))}
          </div>
        </>
      )}
      <AnimatePresence mode="wait">
        {res && (
          <motion.div key={q} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {(!mobile || filter === 'all' || filter === 'songs') && !!res.songs.length && (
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
            {(!mobile || filter === 'all' || filter === 'albums') && !!res.albums.length && (
              <>
                <div className="section-title">{t('library.search.albums')}</div>
                <div className="agrid">
                  {res.albums.map((a, i) => (
                    <AlbumCard key={a.id} album={a} index={i} source="search" />
                  ))}
                </div>
              </>
            )}
            {(!mobile || filter === 'all' || filter === 'artists') && !!res.artists.length && (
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
            {empty && <div className="empty">{t('library.search.empty', { query: q })}</div>}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
