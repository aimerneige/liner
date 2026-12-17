import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { TagsStatus } from '../../api/client'
import { useT } from '../../i18n'

const EXAMPLE = `services:
  liner:
    environment:
      LINER_MUSIC_DIR: /music
      PUID: 1000  # owner of the music files
      PGID: 1000
    volumes:
      - ./music:/music  # writable, without :ro`

/** Whether the tag editor can be used, and how to turn it on. */
export function TagsStatusNote({ status }: { status: TagsStatus }) {
  const t = useT()
  if (status.ready && status.writable)
    return (
      <div className="tg-status ok">
        <CheckCircle2 size={16} />
        <span>
          {t('tags.status.ready')} <code>{status.folder}</code>
        </span>
      </div>
    )
  return (
    <div className="tg-status">
      <div className="tg-status-line">
        <AlertTriangle size={16} />
        <span>
          {!status.configured
            ? t('tags.status.notConfigured')
            : status.problem === 'musicDirMissing'
              ? t('tags.status.missing', { folder: status.folder ?? '' })
              : status.problem
                ? t('tags.status.historyFailed')
                : t('tags.status.readOnly', { folder: status.folder ?? '' })}
        </span>
      </div>
      {!status.configured && <pre className="tg-code">{EXAMPLE}</pre>}
    </div>
  )
}
