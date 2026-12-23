import { motion } from 'motion/react'
import { FolderOpen } from 'lucide-react'
import { useState } from 'react'
import { Disc } from '../components/Disc'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { useT } from '../i18n'
import { ServerForm } from '../components/ServerForm'
import { chooseMusicFolder, desktopBridge } from '../lib/desktop'

/** The first page of a new desktop client. */
export default function ChooseFolderPage() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [server, setServer] = useState(false)
  const choose = async () => {
    setBusy(true)
    // on true Liner starts over with the folder
    if (!(await chooseMusicFolder().catch(() => false))) setBusy(false)
  }
  return (
    <motion.div className="login" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }}>
      <div className="login-glow" />
      <div className="login-lang">
        <LanguageSwitcher />
      </div>
      <div className="login-disc">
        <Disc size={420} spinning rpm={12} />
      </div>
      <div className="login-card login-folder">
        <div className="brand" style={{ padding: 0, fontSize: 40 }}>
          Liner
        </div>
        <h1 style={{ fontSize: 18, margin: '18px 0 8px' }}>{t('desktop.folder.title')}</h1>
        <p className="muted" style={{ margin: '0 0 24px', lineHeight: 1.6 }}>
          {t('desktop.folder.hint')}
        </p>
        <button className="btn primary" style={{ width: '100%', height: 44 }} autoFocus disabled={busy} onClick={() => void choose()}>
          {busy ? <span className="spinner" /> : <FolderOpen size={17} />} {t('desktop.folder.choose')}
        </button>
        <div className="login-more">
          <button onClick={() => void desktopBridge()?.restoreBackup()}>
            {t('desktop.backup.restore')}
          </button>
          <button aria-expanded={server} onClick={() => setServer(!server)}>
            {t('desktop.server.use')}
          </button>
        </div>
        {server && <ServerForm />}
      </div>
    </motion.div>
  )
}
