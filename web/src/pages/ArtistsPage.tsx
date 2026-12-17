import { LibraryHeader } from '../components/MobileNavigation'
import { useMobile } from '../lib/mobile'
import { motion } from 'motion/react'
import { Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, sized, type Artist } from '../api/client'
import { Cover } from '../components/Cover'
import { useT } from '../i18n'
import { toast, useUI } from '../store/ui'

let cached: Artist[] | null = null

/** drop the cached list after an artist's picture changed elsewhere */
export function forgetArtists() {
  cached = null
}

export default function ArtistsPage() {
  const t = useT()
  const mobile = useMobile()
  const [artists, setArtists] = useState<Artist[] | null>(cached)
  const [filter, setFilter] = useState('')
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [fetching, setFetching] = useState<{ done: number; total: number } | null>(null)
  const stop = useRef(false)
  useEffect(() => () => void (stop.current = true), [])

  // fetch pictures for every artist without one of Liner's own, two at a time
  const fetchAll = async () => {
    const todo = (artists ?? []).filter((a) => !a.imageSource)
    if (!todo.length) return toast(t('library.artists.allHaveImages'), 'info')
    stop.current = false
    let done = 0
    let found = 0
    let missed = 0
    setFetching({ done, total: todo.length })
    const queue = [...todo]
    const worker = async () => {
      for (let a = queue.shift(); a && !stop.current; a = queue.shift()) {
        try {
          const img = await api.fetchArtistImage(a.id)
          found++
          const id = a.id
          setArtists((list) => {
            const next = list?.map((x) => (x.id === id ? { ...x, ...img } : x)) ?? null
            cached = next
            return next
          })
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) {
            // Deezer down or turned off: stop instead of failing every artist
            stop.current = true
            toast((e as Error).message, 'error')
          }
          missed++
        }
        setFetching({ done: ++done, total: todo.length })
      }
    }
    await Promise.all([worker(), worker()])
    setFetching(null)
    toast(
      missed
        ? t('library.artists.fetchResultWithMissed', { found, missed })
        : t('library.artists.fetchResult', { found }),
      found ? 'success' : 'info',
    )
  }
  useEffect(() => {
    api
      .artists()
      .then((r) => {
        cached = r.artists
        setArtists(r.artists)
      })
      .catch((e) => toast((e as Error).message, 'error'))
  }, [])
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return (artists ?? []).filter((a) => !f || a.name.toLowerCase().includes(f))
  }, [artists, filter])

  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {mobile && <LibraryHeader />}
      <div className="page-head artists-head">
        {!mobile && <h1 className="page-title">{t('library.artists.title')}</h1>}
        <span className="spacer" />
        {canEdit && (
          <button
            className="btn ghost sm"
            onClick={() => (fetching ? (stop.current = true) : void fetchAll())}
            title={t('library.artists.fetchAllTitle')}
          >
            {fetching ? (
              <>
                <span className="spinner" /> {t('library.artists.fetchingStop', { done: fetching.done, total: fetching.total })}
              </>
            ) : (
              <>
                <Sparkles size={15} /> {t('library.artists.fetchAll')}
              </>
            )}
          </button>
        )}
        <input className="input" style={{ width: 220 }} placeholder={t('library.artists.filterPlaceholder')} value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="artist-grid">
        {shown.map((a, i) => (
          <motion.div
            key={a.id}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: Math.min(i, 30) * 0.015, type: 'spring', stiffness: 300, damping: 26 }}
          >
            <Link to={`/artist/${a.id}`} className="artist-card">
              <Cover src={sized(a.imageUrl || a.coverUrl, 300)} className="artist-pic" fallback={a.name.slice(0, 1)} />
              <div className="artist-name">{a.name}</div>
              <div className="faint" style={{ fontSize: 12.5 }}>
                {t('library.artists.albumCount', { count: a.albumCount })}
              </div>
            </Link>
          </motion.div>
        ))}
      </div>
      {artists && !shown.length && <div className="empty">{t('library.artists.empty')}</div>}
    </motion.div>
  )
}
