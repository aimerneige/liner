import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { TagsStatus } from '../../api/client'
import { useT } from '../../i18n'
import { isDesktop } from '../../lib/desktop'
import './tags.css'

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

/**
 * Whether albums can be found among the music files. Navidrome makes paths up
 * from the tags unless "Report Real Path" is on for Liner's player, and only
 * its native API, which wants the password, can turn that on.
 */
export function PathsNote({ paths, folder }: { paths: TagsStatus['paths']; folder?: string }) {
  const t = useT()
  if (!paths) return null
  // the desktop's Navidrome is Liner's own: there is nothing to set up
  if (isDesktop) return paths === 'found' ? null : <PathsWarning text={t('tags.paths.elsewhere', { folder: folder ?? '' })} />
  if (paths === 'found')
    return (
      <div className="tg-status ok">
        <CheckCircle2 size={16} />
        <span>{t('tags.paths.found')}</span>
      </div>
    )
  return (
    <PathsWarning text={paths === 'madeUp' ? t('tags.paths.madeUp') : t('tags.paths.elsewhere', { folder: folder ?? '' })}>
      {paths === 'madeUp' && <RealPathSteps />}
    </PathsWarning>
  )
}

function PathsWarning({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="tg-status">
      <div className="tg-status-line">
        <AlertTriangle size={16} />
        <span>{text}</span>
      </div>
      {children}
    </div>
  )
}

/** the two ways to make Navidrome report real paths */
export function RealPathSteps() {
  const t = useT()
  return (
    <ol className="tg-steps">
      <li>
        {t('tags.paths.password')} <Link to="/settings/server">{t('tags.paths.openServer')}</Link>
      </li>
      <li>{t('tags.paths.player')}</li>
    </ol>
  )
}
