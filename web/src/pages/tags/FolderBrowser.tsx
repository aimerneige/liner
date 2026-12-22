import { ChevronLeft, Folder, Library, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { tagsApi } from '../../api/client'
import { useT } from '../../i18n'
import { folderOf, useDrafts } from './drafts'
import { subfolders } from './useFolder'

const nameOf = (path: string) => path.split('/').pop() ?? ''

/**
 * The music folder one level at a time: what the open folder holds, or, when
 * it holds only songs, the folders beside it, so that the next album is one
 * click away.
 */
export function FolderBrowser({ current, onOpen }: { current: string; onOpen: (p: string) => void }) {
  const t = useT()
  const [shown, setShown] = useState<{ at: string; dirs: { name: string; path: string }[] }>()
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ path: string; audio: number }[] | null>(null)
  const edits = useDrafts((s) => s.edits)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      let at = current
      let dirs = await subfolders(current).catch(() => [])
      if (!dirs.length && current) {
        at = folderOf(current)
        dirs = await subfolders(at).catch(() => [])
      }
      if (live) setShown({ at, dirs })
    })()
    return () => {
      live = false
    }
  }, [current])

  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [shown, current])

  useEffect(() => {
    if (!q.trim()) return setHits(null)
    const timer = setTimeout(() => tagsApi.folders(q.trim()).then((r) => setHits(r.folders), () => setHits([])), 200)
    return () => clearTimeout(timer)
  }, [q])

  // folders with something not yet written in them, or below them
  const pending = useMemo(() => Object.keys(edits), [edits])
  const isPending = (dir: string) => pending.some((p) => p.startsWith(dir + '/'))

  return (
    <div className="te-browser">
      <label className="te-search">
        <Search size={14} />
        <input placeholder={t('tags.searchFolders')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && hits?.[0] && onOpen(hits[0].path)} />
      </label>
      {hits ? (
        <ul className="te-folders">
          {hits.length === 0 && <li className="te-folders-none">{t('tags.noFolderHits')}</li>}
          {hits.map((h) => (
            <li key={h.path}>
              <button className={'te-folder two' + (h.path === current ? ' on' : '')} onClick={() => onOpen(h.path)} title={h.path}>
                <span>{nameOf(h.path)}</span>
                <small>{h.audio ? `${folderOf(h.path)}${folderOf(h.path) && ' · '}${t('tags.songCount', { count: h.audio })}` : h.path}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        shown && (
          <div className="te-level">
            <button
              className={'te-up' + (shown.at === current ? ' here' : '')}
              disabled={!shown.at}
              onClick={() => onOpen(shown.at === current ? folderOf(shown.at) : shown.at)}
              title={shown.at || undefined}
            >
              {shown.at ? <ChevronLeft size={16} /> : <Library size={15} />}
              <span>{shown.at ? nameOf(shown.at) : t('tags.library')}</span>
            </button>
            <ul className="te-folders" ref={list}>
              {shown.dirs.map((d) => (
                <li key={d.path}>
                  <button className={'te-folder' + (d.path === current ? ' on' : '')} onClick={() => onOpen(d.path)} title={d.name}>
                    {d.path === current && <i className="te-pill" />}
                    <Folder size={15} />
                    <span>{d.name}</span>
                    {isPending(d.path) && <i className="te-dot" title={t('tags.save.unwritten')} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      )}
    </div>
  )
}
