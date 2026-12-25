import { motion } from 'motion/react'
import { RotateCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useT } from '../i18n'
import { offerNewBuild } from '../lib/staleBuild'
import { useUI } from '../store/ui'

const AGAIN = 10_000

/** Liner was opened, but its server does not answer. Goes on by itself once it does. */
export default function OfflinePage() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const retry = useCallback(async () => {
    await useUI.getState().checkSession()
    // this page may have been kept from before an update
    if (!useUI.getState().unreachable) void offerNewBuild()
  }, [])

  useEffect(() => {
    const again = () => void (document.hidden || retry())
    const timer = setInterval(again, AGAIN)
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [retry])

  return (
    <motion.div className="login" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
      <div className="login-card offline">
        <div className="brand" style={{ padding: 0, fontSize: 40 }}>
          Liner
        </div>
        <h1 style={{ fontSize: 18, margin: '18px 0 8px' }}>{t('common.offline.title')}</h1>
        <p className="muted" style={{ margin: '0 0 24px', lineHeight: 1.6 }}>
          {t('common.offline.hint')}
        </p>
        <button
          className="btn primary"
          style={{ width: '100%', height: 44 }}
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void retry().finally(() => setBusy(false))
          }}
        >
          {busy ? <span className="spinner" /> : <RotateCw size={17} />} {t('common.offline.retry')}
        </button>
      </div>
    </motion.div>
  )
}
