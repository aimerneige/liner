import { FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import { desktopBridge } from '../../lib/desktop'
import { toast } from '../../store/ui'
import { Group, Row } from './parts'

/** The desktop client: its version, and where to find what it keeps. */
export function AboutSection() {
  const t = useT()
  const [version, setVersion] = useState('')
  useEffect(() => {
    void desktopBridge()?.version().then(setVersion)
  }, [])
  const open = async (which: 'data' | 'logs') => {
    const folder = await desktopBridge()?.openFolder(which)
    if (folder) toast(t('desktop.about.openFailed', { folder }), 'error')
  }

  return (
    <Group>
      <Row label={`Liner ${version}`} hint={t('desktop.about.versionHint')} />
      <Row label={t('desktop.about.data')} hint={t('desktop.about.dataHint')}>
        <button className="btn" onClick={() => void open('data')}>
          <FolderOpen size={16} /> {t('desktop.about.openData')}
        </button>
      </Row>
      <Row label={t('desktop.about.log')} hint={t('desktop.about.logHint')}>
        <button className="btn" onClick={() => void open('logs')}>
          <FolderOpen size={16} /> {t('desktop.start.openLogs')}
        </button>
      </Row>
    </Group>
  )
}
