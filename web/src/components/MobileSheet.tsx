import { X } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import { useSwipe } from '../lib/mobile'

/** Native modal for focus trapping, background inertness and Android back. */
export function MobileSheet({
  title,
  onClose,
  children,
  panel = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  panel?: boolean
}) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const swipe = useSwipe({ down: onClose })
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      className="mobile-sheet"
      aria-label={title}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="sheet-content">
        <div className="sheet-grip" {...swipe} aria-hidden onClick={onClose} />
        {!panel && (
          <div className="sheet-heading">
            <strong>{title}</strong>
            <button className="icon-btn" onClick={onClose} aria-label={t('common.actions.close')}>
              <X size={20} />
            </button>
          </div>
        )}
        {children}
      </div>
    </dialog>,
    document.body,
  )
}
