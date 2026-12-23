import { AnimatePresence, motion } from 'motion/react'
import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { useUI } from '../store/ui'
import { Downloads } from './Downloads'

export function Toasts() {
  const toasts = useUI((s) => s.toasts)
  const dismiss = useUI((s) => s.dismiss)
  return (
    <div className="toasts" aria-live="polite">
      <Downloads />
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className={'toast ' + t.kind}
            initial={{ opacity: 0, y: 20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.18 } }}
            transition={{ type: 'spring', stiffness: 500, damping: 34 }}
            onClick={() => dismiss(t.id)}
          >
            {t.kind === 'error' ? (
              <AlertCircle size={16} color="var(--danger)" />
            ) : t.kind === 'success' ? (
              <CheckCircle2 size={16} color="var(--ok)" />
            ) : (
              <Info size={16} />
            )}
            {t.text}
            {/* the click also reaches the toast, which closes it */}
            {t.action && (
              <button className="toast-action" onClick={t.action.run}>
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
