import { motion } from 'motion/react'
import { Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import type { ShelfEntry } from '../lib/shelf'

interface Props {
  divider: Extract<ShelfEntry, { kind: 'divider' }>
  /** the divider on the shelf, to sit next to */
  from: DOMRect
  onChange: (patch: { label?: string; newShelf?: boolean }) => void
  onRemove: () => void
  onClose: () => void
}

const W = 250

/** A small card beside a cabinet divider: its label, whether a new shelf starts after it, removal. */
export function DividerEditor({ divider, from, onChange, onRemove, onClose }: Props) {
  const t = useT()
  const card = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    const away = (e: PointerEvent) => {
      const el = e.target as Element
      if (!card.current?.contains(el) && !el.closest?.('[data-divider]')) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', onClose, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onClose)
    }
  }, [onClose])
  const right = from.right + 10 + W < window.innerWidth - 8
  const left = right ? from.right + 10 : Math.max(8, from.left - 10 - W)
  const top = Math.max(8, Math.min(window.innerHeight - 190, from.top + 24))
  return createPortal(
    <motion.div
      ref={card}
      className="divider-editor ui-select-pop"
      role="dialog"
      aria-label={t('library.cabinet.dividerEdit', { name: divider.label || t('library.cabinet.divider') })}
      style={{ left, top, width: W }}
      initial={{ opacity: 0, x: right ? -6 : 6, scale: 0.98 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
    >
      <label className="field">
        <span className="faint">{t('library.cabinet.dividerLabel')}</span>
        <input
          ref={input}
          className="input"
          value={divider.label}
          maxLength={40}
          placeholder={t('library.cabinet.dividerLabelPlaceholder')}
          onChange={(e) => onChange({ label: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && onClose()}
        />
      </label>
      <label className="divider-editor-check">
        <input type="checkbox" checked={divider.newShelf} onChange={(e) => onChange({ newShelf: e.target.checked })} />
        {t('library.cabinet.dividerNewShelf')}
      </label>
      <button className="btn danger" onClick={onRemove}>
        <Trash2 size={14} />
        {t('library.cabinet.dividerRemove')}
      </button>
    </motion.div>,
    document.body,
  )
}
