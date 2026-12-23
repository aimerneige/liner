import { ArchiveRestore, Download } from 'lucide-react'
import { confirmLeave } from '../../lib/leaveGuard'
import { changeClient, useClient } from '../../lib/clientLink'
import { client, desktopBridge, isDesktop } from '../../lib/desktop'
import { ServerForm } from '../../components/ServerForm'
import { useT } from '../../i18n'
import { Group, Row, Switch } from './parts'

/** What only the desktop client can do: its windows, a backup of everything, another server. */
export function ClientSection() {
  const t = useT()
  const s = useClient((c) => c.settings)
  if (!s) return <div className="skel" style={{ height: 160 }} />
  return (
    <>
      <Group>
        {/* a Mac does so anyway */}
        {s.platform !== 'darwin' && (
          <Row label={t('desktop.client.background')} hint={t('desktop.client.backgroundHint')}>
            <Switch label={t('desktop.client.background')} on={s.background} onChange={(background) => void changeClient({ background })} />
          </Row>
        )}
        <Row label={t('desktop.lyrics.title')} hint={t('desktop.lyrics.hint')}>
          <Switch label={t('desktop.lyrics.title')} on={s.lyrics.on} onChange={(on) => void changeClient({ lyrics: { on } })} />
        </Row>
        {s.lyrics.on && (
          <Row label={t('desktop.lyrics.lock')} hint={t('desktop.lyrics.unlockHint')}>
            <Switch label={t('desktop.lyrics.lock')} on={s.lyrics.locked} onChange={(locked) => void changeClient({ lyrics: { locked } })} />
          </Row>
        )}
      </Group>
      {isDesktop && (
        <Group title={t('desktop.backup.title')}>
          <Row label={t('desktop.backup.make')} hint={t('desktop.backup.makeHint')}>
            <a className="btn" href="/api/backup" download>
              <Download size={16} /> {t('desktop.backup.makeButton')}
            </a>
          </Row>
          <Row label={t('desktop.backup.restore')} hint={t('desktop.backup.restoreHint')}>
            <button className="btn" onClick={() => void desktopBridge()?.restoreBackup()}>
              <ArchiveRestore size={16} /> {t('desktop.backup.choose')}
            </button>
          </Row>
        </Group>
      )}
      <Group title={t('desktop.server.title')}>
        {isDesktop ? (
          <Row stacked label={t('desktop.server.use')} hint={t('desktop.server.useHint')}>
            <ServerForm />
          </Row>
        ) : (
          <Row label={t('desktop.server.connected', { address: s.server ?? '' })} hint={t('desktop.server.leaveHint')}>
            <button className="btn" onClick={() => void confirmLeave().then((ok) => ok && client?.leaveServer())}>
              {t('desktop.server.leave')}
            </button>
          </Row>
        )}
      </Group>
    </>
  )
}
