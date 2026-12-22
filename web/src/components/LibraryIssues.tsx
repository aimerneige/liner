import { AlertTriangle, ChevronDown, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { tagsApi, type LibraryIssue } from '../api/client'
import { useT } from '../i18n'
import { useUI } from '../store/ui'
import { Collapse } from './Collapse'

/** The issues once read, so a page visited again shows them at once. */
let cached: { issues: LibraryIssue[]; canFix: boolean } | undefined

/**
 * Songs Navidrome could not file under an album (its "[Unknown Album]") or an
 * artist: they are left out of the library, and listed here by folder so an
 * administrator can fill in their tags. Shows nothing without such songs.
 */
export function LibraryIssues({ onOpen, open: startOpen = false }: { onOpen: (folder: string) => void; open?: boolean }) {
  const t = useT()
  const isAdmin = useUI((s) => !!s.me?.isAdmin)
  const [data, setData] = useState(cached)
  const [open, setOpen] = useState(startOpen)
  useEffect(() => {
    if (!isAdmin) return
    let alive = true
    tagsApi.issues().then(
      (r) => {
        cached = { issues: Array.isArray(r?.issues) ? r.issues : [], canFix: !!r?.canFix }
        if (alive) setData(cached)
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [isAdmin])
  if (!isAdmin || !data?.issues.length) return null

  const songs = data.issues.reduce((n, i) => n + i.songs, 0)
  return (
    <section className={'lib-issues' + (open ? ' open' : '')}>
      <button className="lib-issues-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <AlertTriangle size={17} />
        <span>
          <strong>{t('library.issues.title', { count: songs })}</strong>
          <small>{t('library.issues.explain')}</small>
        </span>
        <ChevronDown size={17} className="lib-issues-chev" />
      </button>
      <Collapse open={open}>
        <ul className="lib-issues-list">
          {data.issues.map((is) => (
            <li key={is.albumId + is.folder}>
              <div className="lib-issue-main">
                <div className="lib-issue-kind">
                  {is.kind === 'album' ? t('library.issues.noAlbum') : t('library.issues.noArtist', { album: is.album ?? '' })}
                  <span className="faint"> · {t('library.issues.songs', { count: is.songs })}</span>
                </div>
                <div className="lib-issue-folder" title={is.folder}>
                  {is.tagFolder ?? is.folder}
                </div>
                <div className="faint lib-issue-titles">{is.titles.join(' · ')}</div>
              </div>
              {data.canFix &&
                (is.tagFolder !== undefined ? (
                  <button className="btn sm" onClick={() => onOpen(is.tagFolder!)}>
                    <FolderOpen size={15} /> {t('library.issues.fix')}
                  </button>
                ) : (
                  <span className="faint lib-issue-note">{t('library.issues.notFound')}</span>
                ))}
            </li>
          ))}
          {!data.canFix && <li className="faint lib-issue-note">{t('library.issues.editorOff')}</li>}
        </ul>
      </Collapse>
    </section>
  )
}
