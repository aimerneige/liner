import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sized } from '../api/client'
import { Cover } from '../components/Cover'
import { askRemoveDownload, DownloadButton } from '../components/DownloadButton'
import { MobileBack } from '../components/MobileNavigation'
import { useI18n } from '../i18n'
import { localAlbum, useDownloads } from '../lib/downloads'
import { fmtSize } from '../lib/format'
import { useMobile } from '../lib/mobile'
import { useUI } from '../store/ui'
import './wishes.css'

/** The albums kept in this browser. Without a connection, this is where Liner starts. */
export default function DownloadsPage() {
  const { t, locale } = useI18n()
  const mobile = useMobile()
  const offline = useUI((s) => s.offline)
  const albums = useDownloads((s) => s.albums)
  const queue = useDownloads((s) => s.queue)
  const waiting = queue.filter((x) => !albums.some((a) => a.id === x.id))
  const [free, setFree] = useState<number>()
  useEffect(() => {
    let alive = true
    navigator.storage
      ?.estimate?.()
      .then((e) => alive && e.quota && setFree(e.quota - (e.usage ?? 0)))
      .catch(() => {})
    return () => void (alive = false)
  }, [albums])
  const used = albums.reduce((n, a) => n + a.size, 0)
  return (
    <div className="page downloads">
      <div className="page-head">
        {mobile && !offline && <MobileBack fallback="/settings/playback" />}
        <h1 className="page-title">{t('library.downloads.title')}</h1>
      </div>
      {albums.length ? (
        <p className="faint">
          {t('library.downloads.used', { count: albums.length, size: fmtSize(used, locale) })}
          {free !== undefined && ` · ${t('library.downloads.free', { size: fmtSize(free, locale) })}`}
        </p>
      ) : (
        !waiting.length && <div className="empty">{t('library.downloads.empty')}</div>
      )}
      <ul className="wish-list">
        {waiting.map((x) => (
          <li key={x.id}>
            <Link className="kept-album" to={`/album/${encodeURIComponent(x.id)}`}>
              <span className="wish-text">
                <b>{x.name}</b>
              </span>
            </Link>
            <div className="wish-tools">
              <DownloadButton album={x} className="btn sm" />
            </div>
          </li>
        ))}
        {albums.map((k) => {
          const a = localAlbum(k)
          return (
            <li key={k.id}>
              <Link className="kept-album" to={`/album/${encodeURIComponent(k.id)}`}>
                <span className="wish-cover">
                  <Cover src={sized(a.coverUrl, 200)} alt="" fallback={a.name} />
                </span>
                <span className="wish-text">
                  <b>{a.name}</b>
                  <span>{a.artist}</span>
                  <span className="faint">{fmtSize(k.size, locale)}</span>
                </span>
              </Link>
              <div className="wish-tools">
                {!k.complete && !offline && <DownloadButton album={a} className="btn sm" />}
                <button
                  className="icon-btn sm"
                  aria-label={t('library.downloads.remove')}
                  title={t('library.downloads.remove')}
                  onClick={() => void askRemoveDownload(k, a.name, t)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
