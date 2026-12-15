import { arrayMove } from '@dnd-kit/sortable'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftRight, Archive, Check, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, type Album } from '../api/client'
import { CaseViewer } from '../components/CaseViewer'
import { Shelf } from '../components/Shelf'
import { useT } from '../i18n'
import { toast, useUI } from '../store/ui'
import { Select } from '../components/Select'

/** The whole library, kept across navigations so returning is instant. */
const memo: { albums: Album[] | null } = { albums: null }

async function loadAll(): Promise<Album[]> {
  const all: Album[] = []
  for (let offset = 0; ; offset += 500) {
    const r = await api.albums('alphabeticalByName', 500, offset)
    all.push(...r.albums)
    if (!r.hasMore) break
  }
  // arranged albums first, in their order; the rest by name (as listed)
  return all
    .map((a, i) => ({ a, k: a.shelfOrder ?? Number.MAX_SAFE_INTEGER, i }))
    .sort((x, y) => x.k - y.k || x.i - y.i)
    .map((x) => x.a)
}

export default function CabinetPage() {
  const t = useT()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [albums, setAlbums] = useState<Album[]>(() => memo.albums ?? [])
  const [loading, setLoading] = useState(!memo.albums)
  const [query, setQuery] = useState('')
  const [genre, setGenre] = useState('')
  const [arranging, setArranging] = useState(false)
  const [open, setOpen] = useState<{ album: Album; from: DOMRect } | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const [params, setParams] = useSearchParams()
  const openId = params.get('open')

  useEffect(() => {
    let alive = true
    loadAll()
      .then((list) => {
        memo.albums = list
        if (alive) setAlbums(list)
      })
      .catch((e) => toast((e as Error).message, 'error'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [])

  // /cabinet?open=<id> (from the album page): find the spine, pull it out
  useEffect(() => {
    if (loading || !openId) return
    setParams({}, { replace: true })
    const el = document.querySelector<HTMLElement>(`[data-spine="${CSS.escape(openId)}"]`)
    const album = albums.find((a) => a.id === openId)
    if (!el || !album) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    // not cancelled on re-run: clearing the parameter re-runs this effect
    window.setTimeout(() => el.isConnected && setOpen({ album, from: el.getBoundingClientRect() }), 650)
  }, [loading, openId, albums, setParams])

  const genres = useMemo(() => {
    const n = new Map<string, number>()
    for (const a of albums) if (a.genre) n.set(a.genre, (n.get(a.genre) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
  }, [albums])

  const shown = useMemo(() => {
    if (arranging) return albums
    const q = query.trim().toLowerCase()
    return albums.filter((a) => (!genre || a.genre === genre) && (!q || `${a.name} ${a.artist}`.toLowerCase().includes(q)))
  }, [albums, query, genre, arranging])

  const move = (id: string, overId: string) => {
    const from = albums.findIndex((a) => a.id === id)
    const to = albums.findIndex((a) => a.id === overId)
    if (from < 0 || to < 0) return
    const next = arrayMove(albums, from, to)
    setAlbums(next)
    memo.albums = next
    const ids = next.map((a) => a.id)
    // saves run in order; only the last one matters
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => api.saveShelfOrder(ids))
      .catch((e) => toast(t('library.cabinet.saveOrderError', { error: (e as Error).message }), 'error'))
  }

  const slotRect = (id: string) =>
    document.querySelector(`[data-spine="${CSS.escape(id)}"]`)?.getBoundingClientRect()

  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <div className="page-head">
        <div>
          <div className="page-sub">
            <Archive size={13} style={{ verticalAlign: -2 }} /> {t('library.cabinet.count', { count: albums.length })}
          </div>
          <h1 className="page-title">{t('library.cabinet.title')}</h1>
        </div>
        <span className="spacer" />
        {!arranging && (
          <>
            <label className="cab-search">
              <Search size={15} />
              <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('library.cabinet.searchPlaceholder')} />
            </label>
            {genres.length > 1 && (
              <Select
                style={{ width: 150 }}
                aria-label={t('library.cabinet.allGenres')}
                value={genre}
                onChange={setGenre}
                options={[{ value: '', label: t('library.cabinet.allGenres') }, ...genres.map((g) => ({ value: g, label: g }))]}
              />
            )}
          </>
        )}
        {canEdit && (
          <button className={'btn' + (arranging ? ' primary' : '')} onClick={() => setArranging(!arranging)} disabled={loading}>
            {arranging ? <Check size={15} /> : <ArrowLeftRight size={15} />}
            {arranging ? t('library.cabinet.doneArranging') : t('library.cabinet.arrange')}
          </button>
        )}
      </div>
      <AnimatePresence>
        {arranging && (
          <motion.p className="cab-hint faint" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            {t('library.cabinet.arrangeHint')}
          </motion.p>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="shelf">
          <div className="shelf-row">
            {Array.from({ length: 24 }, (_, i) => (
              <div key={i} className="spine-slot" style={{ width: 28 }}>
                <div className="skel" style={{ height: '100%' }} />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Shelf
          albums={shown}
          arranging={arranging}
          pulledId={open?.album.id}
          onOpen={(album, el) => setOpen({ album, from: el.getBoundingClientRect() })}
          onMove={move}
        />
      )}
      {!loading && !shown.length && (
        <div className="empty">{albums.length ? t('library.cabinet.emptyFiltered') : t('library.empty')}</div>
      )}

      {open && (
        <CaseViewer
          key={open.album.id}
          album={open.album}
          from={open.from}
          findSlot={() => slotRect(open.album.id)}
          onClosed={() => setOpen(null)}
        />
      )}
    </motion.div>
  )
}
