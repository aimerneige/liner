import { ArrowDownToLine, CircleCheck, RotateCw } from 'lucide-react'
import type { AlbumDetail } from '../api/client'
import { useT } from '../i18n'
import { canDownload, download, removeDownload, stopDownload, useDownloads, type KeptAlbum } from '../lib/downloads'
import { toast, useUI } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'

export async function askRemoveDownload(k: Pick<KeptAlbum, 'id'>, name: string, t: ReturnType<typeof useT>) {
  if (!(await confirmDialog(t('library.downloads.removeConfirm', { name }), { danger: true }))) return
  await removeDownload(k.id).catch((e) => toast((e as Error).message, 'error'))
}

/** what it does as text, or as a hint on an icon */
const labelled = (compact: boolean | undefined, label: string) => (compact ? { title: label, 'aria-label': label } : {})

/** Keeps an album in this browser, shows how far that is, and takes it away again. */
export function DownloadButton({ album, className = 'btn', compact, onStart }: { album: Pick<AlbumDetail, 'id' | 'name'>; className?: string; compact?: boolean; onStart?: () => void }) {
  const t = useT()
  const offline = useUI((s) => s.offline)
  const kept = useDownloads((s) => s.albums.find((a) => a.id === album.id))
  const at = useDownloads((s) => s.queue.findIndex((x) => x.id === album.id))
  const done = useDownloads((s) => s.done)
  const total = useDownloads((s) => s.total)
  const part = useDownloads((s) => s.part)
  if (!canDownload || (offline && !kept)) return null
  if (at >= 0)
    return (
      <button className={className + ' dl-running'} onClick={() => stopDownload(album.id)}>
        <span className="dl-bar" style={{ scale: `${at || !total ? 0 : Math.min(1, (done + part) / total)} 1` }} />
        <span className="spinner" /> {t('library.downloads.running', { done: at ? 0 : done, total: at || !total ? '…' : total })}
      </button>
    )
  if (kept?.complete || (kept && offline))
    return (
      <button className={compact ? 'icon-btn' : className} {...labelled(compact, t('library.downloads.remove'))} onClick={() => void askRemoveDownload(kept, album.name, t)}>
        <CircleCheck size={compact ? 18 : 16} /> {!compact && t('library.downloads.remove')}
      </button>
    )
  const icon = compact && !kept
  return (
    <button className={icon ? 'icon-btn' : className} {...labelled(icon, t('library.downloads.download'))} onClick={() => {
        download(album)
        onStart?.()
      }}>
      {kept ? <RotateCw size={16} /> : <ArrowDownToLine size={icon ? 18 : 16} />}
      {icon ? null : kept
        ? t('library.downloads.resume', { done: kept.songs.length, total: kept.detail.discs.reduce((n, d) => n + d.tracks.length, 0) })
        : t('library.downloads.download')}
    </button>
  )
}
