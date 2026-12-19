import { AnimatePresence, motion } from 'motion/react'
import { RefreshCw, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'

interface Props {
  open: boolean
  label: string
  title: string
  subtitle: string
  onClose: () => void
  /** asks the catalogue again, past the cache */
  onRefetch?: () => void
  refetching?: boolean
  /** it cannot be asked just now */
  busy?: boolean
  /** above the results, e.g. a search field */
  head?: ReactNode
  /** square pictures instead of round ones */
  square?: boolean
  children: ReactNode
}

/** A dialog with a grid of .pick-item buttons: pictures found in a catalogue. */
export function PickDialog(p: Props) {
  const t = useT()
  return createPortal(
    <AnimatePresence>
      {p.open && (
        <motion.div className="pick-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="scrim" onClick={p.onClose} />
          <motion.div
            className={'pick-modal' + (p.square ? ' square' : '')}
            role="dialog"
            aria-label={p.label}
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          >
            <div className="pick-head">
              <div>
                <h2>{p.title}</h2>
                <div className="faint">{p.subtitle}</div>
              </div>
              <span className="spacer" />
              {p.onRefetch && (
                <button
                  type="button"
                  className="icon-btn sm"
                  onClick={p.onRefetch}
                  disabled={p.busy || p.refetching}
                  aria-label={t('common.actions.refetch')}
                  title={t('common.actions.refetch')}
                >
                  {p.refetching ? <span className="spinner" /> : <RefreshCw size={16} />}
                </button>
              )}
              <button className="icon-btn sm" onClick={p.onClose} aria-label={t('common.actions.close')}>
                <X size={18} />
              </button>
            </div>
            {p.head}
            <div className="pick-grid">{p.children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
