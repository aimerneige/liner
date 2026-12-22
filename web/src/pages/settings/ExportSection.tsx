import { AnimatePresence } from 'motion/react'
import { Download, FolderSync } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, sized, tagsApi, type Album, type TagsStatus } from '../../api/client'
import { Cover } from '../../components/Cover'
import { SearchField, useSearch } from '../../components/SearchResults'
import { useT } from '../../i18n'
import { PathsNote, TagsStatusNote } from '../tags/TagsStatusNote'
import { WritebackDialog } from '../WritebackDialog'
import { Group } from './parts'
import '../tags/tags.css'

const PAGE = 30

/** Albums to download, or to write back into tidily named files: the same two actions as on the album's page. */
export function ExportSection() {
  const t = useT()
  const [status, setStatus] = useState<TagsStatus>()
  const [error, setError] = useState('')
  const [albums, setAlbums] = useState<Album[]>()
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [writeback, setWriteback] = useState<Album>()
  const { res, loading } = useSearch(query)

  // where the next page starts: albums listed twice are dropped, so not the length of the list
  const next = useRef(0)
  // only the latest answer counts
  const asked = useRef(0)
  const load = useCallback(async (offset: number) => {
    const n = ++asked.current
    setBusy(true)
    try {
      const r = await api.albums('newest', PAGE, offset)
      if (n !== asked.current) return
      setAlbums((old) => {
        const kept = offset ? (old ?? []) : []
        return [...kept, ...r.albums.filter((a) => !kept.some((k) => k.id === a.id))]
      })
      setHasMore(r.hasMore)
      next.current = offset + PAGE
      setError('')
    } catch (e) {
      if (n === asked.current) setError((e as Error).message)
    } finally {
      if (n === asked.current) setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load(0)
    tagsApi.status().then(setStatus, (e) => setError((e as Error).message))
    return () => {
      asked.current++
    }
  }, [load])

  const searching = !!query.trim()
  const shown = searching ? res?.albums : albums
  const ready = !!status?.ready && status.writable

  return (
    <>
      <p className="set-note set-export-intro">{t('settings.export.intro')}</p>
      {status && (!ready || (status.paths && status.paths !== 'found')) && (
        <Group title={t('library.album.writeback')}>
          <div className="tg-status-card">
            {!ready ? <TagsStatusNote status={status} /> : <PathsNote paths={status.paths} folder={status.folder} />}
          </div>
        </Group>
      )}
      <SearchField value={query} onChange={setQuery} loading={loading} className="library-search set-export-search" />
      {error && <p className="set-error">{error}</p>}
      <Group title={searching ? undefined : t('library.sort.newest')}>
        {shown?.map((a) => (
          <div className="set-row set-album" key={a.id}>
            <Cover src={sized(a.coverUrl, 200)} fallback={a.name.slice(0, 1)} />
            <div className="set-label">
              <Link to={`/album/${encodeURIComponent(a.id)}`}>{a.name}</Link>
              <small>{[a.artist, a.year].filter(Boolean).join(' · ')}</small>
            </div>
            <div className="set-inline">
              <a className="btn sm" href={api.albumExportUrl(a.id)} download title={t('library.album.exportHint')}>
                <Download size={15} /> {t('library.album.export')}
              </a>
              <button className="btn sm" disabled={!ready} title={t('library.album.writebackHint')} onClick={() => setWriteback(a)}>
                <FolderSync size={15} /> {t('library.album.writeback')}
              </button>
            </div>
          </div>
        ))}
        {!shown && !error && (!searching || loading) && <div className="skel" style={{ height: 180 }} />}
        {shown?.length === 0 && <div className="empty">{t('settings.library.noResults')}</div>}
      </Group>
      {!searching && hasMore && (
        <button className="btn" disabled={busy} onClick={() => void load(next.current)}>
          {busy && <span className="spinner" />} {t('settings.export.more')}
        </button>
      )}
      <AnimatePresence>
        {writeback && (
          <WritebackDialog
            albumId={writeback.id}
            title={writeback.name}
            onClose={() => setWriteback(undefined)}
            onDone={() => void load(0)}
          />
        )}
      </AnimatePresence>
    </>
  )
}
