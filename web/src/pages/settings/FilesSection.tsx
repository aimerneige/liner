import { ArrowRight, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { tagsApi, type TagsStatus } from '../../api/client'
import { useT } from '../../i18n'
import { chooseMusicFolder, desktopBridge, isDesktop } from '../../lib/desktop'
import { toast } from '../../store/ui'
import { PathsNote, TagsStatusNote } from '../tags/TagsStatusNote'
import { Group, Row } from './parts'
import '../tags/tags.css'

/** The way into the tag editor, which writes into the music files. */
export function FilesSection() {
  const t = useT()
  const [status, setStatus] = useState<TagsStatus>()
  const [error, setError] = useState('')
  useEffect(() => {
    tagsApi.status().then(setStatus, (e) => setError((e as Error).message))
  }, [])

  const open = async () => {
    const folder = await desktopBridge()?.openFolder('music')
    if (folder) toast(t('desktop.about.openFailed', { folder }), 'error')
  }

  return (
    <>
      <Group>
        <Row label={t('tags.title')} hint={t('tags.section.intro')}>
          {status?.ready && status.writable ? (
            <Link className="btn primary" to="/tags">
              {t('tags.section.open')} <ArrowRight size={16} />
            </Link>
          ) : (
            <button className="btn" disabled>
              {t('tags.section.open')}
            </button>
          )}
        </Row>
        <div className="tg-notice in-card" role="note">
          <span>{t('tags.warning')}</span>
        </div>
      </Group>
      <Group title={t('tags.section.folder')}>
        {isDesktop && (
          <Row label={status?.folder ?? ''} hint={t('desktop.folder.changeHint')}>
            <div className="set-inline">
              <button className="btn" onClick={() => void open()}>
                <FolderOpen size={16} /> {t('desktop.folder.open')}
              </button>
              <button className="btn" onClick={() => void chooseMusicFolder()}>
                {t('desktop.folder.change')}
              </button>
            </div>
          </Row>
        )}
        <div className="tg-status-card">
          {error && <div className="tg-err">{error}</div>}
          {!status && !error && <div className="skel" style={{ height: 40 }} />}
          {status && <TagsStatusNote status={status} />}
          {status?.ready && <PathsNote paths={status.paths} folder={status.folder} />}
          <p className="faint tg-small">{t('tags.section.rescan')}</p>
        </div>
      </Group>
    </>
  )
}
