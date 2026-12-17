import { motion } from 'motion/react'
import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../i18n'

/** A dialog of the tag editor: title, body and a row of buttons. */
export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const t = useT()
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  return createPortal(
    <motion.div className="tg-modal-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="scrim" onClick={onClose} />
      <motion.div
        className={'tg-modal' + (wide ? ' wide' : '')}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 14, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      >
        <div className="tg-modal-head">
          <h2>{title}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.close')}>
            <X size={18} />
          </button>
        </div>
        <div className="tg-modal-body">{children}</div>
        {footer && <div className="tg-modal-foot">{footer}</div>}
      </motion.div>
    </motion.div>,
    document.body,
  )
}
