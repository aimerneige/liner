import { LibraryHeader } from '../components/MobileNavigation'
import { useMobile } from '../lib/mobile'
import { useKeepScroll } from '../lib/keepScroll'
import { nameHue } from '../lib/color'
import { springs } from '../lib/motion'
import { motion } from 'motion/react'
import { Check, Merge, Search, Sparkles, Split, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, sized, type Artist } from '../api/client'
import { Cover } from '../components/Cover'
import { SplitArtistDialog } from '../components/SplitArtistDialog'
import { useT } from '../i18n'
import { toast, useUI } from '../store/ui'
import { Switch } from './settings/parts'

let cached: Artist[] | null = null

const ALBUMS_ONLY = 'liner.albumArtistsOnly'
/** cards drawn at first, and more each time the end comes near */
const PAGE = 200

/** what the list says about an artist, so that the artist's page has something to start with */
export const cachedArtist = (id: string) => cached?.find((a) => a.id === id)

/** how much of the list was shown when the page was left */
let shownCount = 0

/** drop the cached list after an artist's picture changed elsewhere */
export function forgetArtists() {
  cached = null
}

/** why the artist cannot be split as they are, if so */
export const splitBlocked = (a: Artist) =>
  a.aliases?.length ? ('common.errors.splitMerged' as const) : a.id.startsWith('liner-') ? ('common.errors.splitPart' as const) : undefined

/** how many albums the artist has, or songs when they are all on others' */
export const artistCount = (t: ReturnType<typeof useT>, a: Artist) =>
  a.albumArtist ? t('library.artists.albumCount', { count: a.albumCount }) : t('library.artists.songCount', { count: a.songCount ?? 0 })

export default function ArtistsPage() {
  const t = useT()
  const mobile = useMobile()
  const [artists, setArtists] = useState<Artist[] | null>(cached)
  const [filter, setFilter] = useState('')
  const [albumsOnly, setAlbumsOnly] = useState(() => localStorage.getItem(ALBUMS_ONLY) === 'true')
  const [count, setCount] = useState(() => (cached ? Math.max(PAGE, shownCount) : PAGE))
  // the artists picked to be merged, the one with the main name first in `main`
  const [picked, setPicked] = useState<Artist[] | null>(null)
  const [main, setMain] = useState('')
  const [merging, setMerging] = useState(false)
  // choosing the artist to split, and the one chosen
  const [splitting, setSplitting] = useState(false)
  const [toSplit, setToSplit] = useState<Artist>()
  const sentinel = useRef<HTMLDivElement>(null)
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [fetching, setFetching] = useState<{ done: number; total: number } | null>(null)
  const stop = useRef(false)
  useEffect(() => () => void (stop.current = true), [])

  // fetch pictures for every artist without one of Liner's own, two at a time
  const fetchAll = async () => {
    const todo = (artists ?? []).filter((a) => !a.imageSource && (a.albumArtist || !albumsOnly))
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
  const reload = () =>
    api
      .artists()
      .then((r) => {
        cached = r.artists
        setArtists(r.artists)
      })
      .catch((e) => toast((e as Error).message, 'error'))
  useEffect(() => void reload(), [])

  const pick = (a: Artist) => {
    if (!picked || merging) return
    const next = picked.some((x) => x.id === a.id) ? picked.filter((x) => x.id !== a.id) : [...picked, a]
    setPicked(next)
    if (!next.some((x) => x.id === main)) setMain(next[0]?.id ?? '')
  }
  const chooseSplit = (a: Artist) => {
    const blocked = splitBlocked(a)
    if (blocked) toast(t(blocked), 'info')
    else setToSplit(a)
  }
  const merge = async () => {
    const a = picked?.find((x) => x.id === main)
    if (!picked || !a) return
    setMerging(true)
    try {
      const names = picked.flatMap((x) => [x.name, ...(x.aliases ?? [])])
      const done = await api.saveArtistNames(a.id, a.name, names)
      toast(t('library.artists.merged', { name: done.name }), 'success')
      setPicked(null)
      await reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setMerging(false)
    }
  }
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return (artists ?? []).filter(
      (a) => (a.albumArtist || !albumsOnly) && (!f || [a.name, ...(a.aliases ?? [])].some((n) => n.toLowerCase().includes(f))),
    )
  }, [artists, filter, albumsOnly])
  const [settled] = useState(() => (cached ? shownCount : 0))
  useKeepScroll('artists')
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else setCount(PAGE)
  }, [filter, albumsOnly])
  shownCount = count
  useEffect(() => {
    const el = sentinel.current
    if (!el || count >= shown.length) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setCount((n) => n + PAGE), { rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [count, shown.length])

  // beside what is picked while picking, where it stays in view
  const picking = !!picked || splitting
  const search = (
    <label className="cab-search">
      <Search size={15} />
      <input
        className="input"
        placeholder={t('library.artists.filterPlaceholder')}
        autoFocus={picking && !mobile}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
    </label>
  )

  return (
    <div className="page">
      {mobile && <LibraryHeader />}
      <div className="page-head artists-head">
        {!mobile && <h1 className="page-title">{t('library.artists.title')}</h1>}
        <span className="spacer" />
        {!picking && search}
        <label className="artists-only">
          <Switch
            label={t('library.artists.albumArtistsOnly')}
            on={albumsOnly}
            onChange={(on) => {
              localStorage.setItem(ALBUMS_ONLY, String(on))
              setAlbumsOnly(on)
            }}
          />
          <span aria-hidden="true">{t('library.artists.albumArtistsOnly')}</span>
        </label>
        {canEdit && !picking && (
          <>
            <button
              className="btn ghost sm"
              onClick={() => {
                setPicked([])
                setMain('')
              }}
            >
              <Merge size={15} /> {t('library.artists.merge')}
            </button>
            <button className="btn ghost sm" onClick={() => setSplitting(true)}>
              <Split size={15} /> {t('library.artists.split')}
            </button>
          </>
        )}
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
      </div>
      {splitting && (
        <div className="merge-bar">
          <div className="merge-picked muted">{t('library.artists.splitPick')}</div>
          {search}
          <button className="btn sm" onClick={() => setSplitting(false)}>
            {t('common.actions.cancel')}
          </button>
        </div>
      )}
      {picked && (
        <div className="merge-bar">
          <div className="merge-picked">
            {picked.length < 2 && <span className="muted">{t('library.artists.mergeHint')}</span>}
            {picked.map((a) => (
              <span key={a.id} className={'name-chip' + (a.id === main ? ' on' : '')}>
                <button
                  aria-pressed={a.id === main}
                  disabled={merging}
                  title={t('library.artists.makeMain', { name: a.name })}
                  onClick={() => setMain(a.id)}
                >
                  {a.id === main && <Check size={14} />}
                  {a.name}
                </button>
                <button aria-label={`${t('common.actions.remove')} ${a.name}`} disabled={merging} onClick={() => pick(a)}>
                  <X size={14} />
                </button>
              </span>
            ))}
            {picked.length > 1 && <small className="faint">{t('library.artists.mergeHint')}</small>}
          </div>
          {search}
          <button className="btn sm" disabled={merging} onClick={() => setPicked(null)}>
            {t('common.actions.cancel')}
          </button>
          <button className="btn primary sm" disabled={merging || picked.length < 2} onClick={() => void merge()}>
            {merging && <span className="spinner" />} {t('library.artists.mergeDo')}
          </button>
        </div>
      )}
      <div className="artist-grid">
        {shown.slice(0, count).map((a, i) => (
          <motion.div
            key={a.id}
            initial={i < settled ? false : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ ...springs.settle, delay: Math.min(i % PAGE, 24) * 0.012 }}
          >
            <Link
              to={`/artist/${a.id}`}
              className={'artist-card' + (picked?.some((x) => x.id === a.id) ? ' picked' : '')}
              {...(picked && { role: 'checkbox', 'aria-checked': picked.some((x) => x.id === a.id) })}
              onClick={(e) => {
                if (!picked && !splitting) return
                e.preventDefault()
                if (splitting) chooseSplit(a)
                else pick(a)
              }}
            >
              <Cover src={sized(a.imageUrl || a.coverUrl, 300)} className="artist-pic named" style={nameHue(a.name)} fallback={[...a.name][0]} data-artist={a.id} />
              <div className="artist-name">{a.name}</div>
              <div className="faint" style={{ fontSize: 12.5 }}>
                {artistCount(t, a)}
              </div>
            </Link>
          </motion.div>
        ))}
      </div>
      <SplitArtistDialog
        artist={toSplit}
        onClose={() => setToSplit(undefined)}
        onSplit={() => {
          setToSplit(undefined)
          setSplitting(false)
          void reload()
        }}
      />
      <div ref={sentinel} style={{ height: 1 }} />
      {artists && !shown.length && <div className="empty">{t('library.artists.empty')}</div>}
    </div>
  )
}
