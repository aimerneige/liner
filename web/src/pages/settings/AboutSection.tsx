import { FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import { changeClient, useClient } from '../../lib/clientLink'
import { client, desktopBridge, isDesktop, type Update } from '../../lib/desktop'
import { toast, useUI } from '../../store/ui'
import { Group, Row, Switch } from './parts'

/** What to say when reporting a problem: the versions of the desktop client and of the server. */
export function AboutSection() {
  const t = useT()
  const server = useUI((s) => s.me)!.version
  return (
    <>
      {client && <ClientAbout />}
      {!isDesktop && (
        <Group>
          <Row label={client ? t('settings.about.server', { version: server }) : `Liner ${server}`} hint={t('settings.about.versionHint')} />
        </Group>
      )}
    </>
  )
}

/** The desktop client: its version, and where to find what it keeps. */
function ClientAbout() {
  const t = useT()
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<Update | null>(null)
  const [looking, setLooking] = useState(false)
  const settings = useClient((c) => c.settings)
  useEffect(() => {
    void client?.version().then(setVersion)
    void client?.update().then(setUpdate)
  }, [])
  const look = async () => {
    setLooking(true)
    try {
      const found = await client!.lookForUpdate()
      setUpdate(found)
      if (!found) toast(t('desktop.update.latest'), 'success')
    } catch {
      toast(t('desktop.update.failed'), 'error')
    } finally {
      setLooking(false)
    }
  }
  const open = async (which: 'data' | 'logs') => {
    const folder = await desktopBridge()?.openFolder(which)
    if (folder) toast(t('desktop.about.openFailed', { folder }), 'error')
  }

  return (
    <>
      <Group>
        <Row label={`Liner ${version}`} hint={update ? t('desktop.update.available', { version: update.version }) : t('desktop.about.versionHint')}>
          {update ? (
            <button className="btn primary" onClick={() => client?.openUpdate()}>
              {t('desktop.update.get')}
            </button>
          ) : (
            <button className="btn" disabled={looking} onClick={() => void look()}>
              {looking && <span className="spinner" />} {t('desktop.update.now')}
            </button>
          )}
        </Row>
        {settings && (
          <Row label={t('desktop.update.auto')} hint={t('desktop.update.autoHint')}>
            <Switch label={t('desktop.update.auto')} on={settings.updates} onChange={(updates) => void changeClient({ updates })} />
          </Row>
        )}
      </Group>
      {isDesktop && (
        <Group>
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
      )}
    </>
  )
}
