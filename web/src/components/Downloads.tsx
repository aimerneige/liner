import { AnimatePresence, motion } from 'motion/react'
import { Download, X } from 'lucide-react'
import { useT } from '../i18n'
import { cancelDownload, useClient } from '../lib/clientLink'
import { formatBytes } from '../lib/useScanArchive'

/** Files the desktop client is saving, above the toasts that say how it went. */
export function Downloads() {
  const t = useT()
  const downloads = useClient((s) => s.downloads)
  return (
    <AnimatePresence>
      {downloads.map((d) => (
        <motion.div
          key={d.id}
          layout
          className="toast"
          role="status"
          initial={{ opacity: 0, y: 20, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.18 } }}
          transition={{ type: 'spring', stiffness: 500, damping: 34 }}
        >
          <Download size={16} />
          {t('desktop.download.running', { name: d.name })}
          <span className="toast-amount">{d.total ? `${Math.floor((d.received / d.total) * 100)}%` : d.received ? formatBytes(d.received) : ''}</span>
          <button className="toast-action" onClick={() => cancelDownload(d.id)} aria-label={t('common.actions.cancel')}>
            <X size={15} />
          </button>
        </motion.div>
      ))}
    </AnimatePresence>
  )
}
