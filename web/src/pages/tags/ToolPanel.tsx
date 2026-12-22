import { Check, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useT } from '../../i18n'

/** A tool beside the list, which shows what it would do until it is applied. */
export function ToolPanel({ title, sub, children, note, ready, onApply, onClose, apply }: {
  title: string
  /** what it works on */
  sub: string
  children: ReactNode
  /** above the buttons, e.g. what is left out */
  note?: ReactNode
  ready: boolean
  /** the button's text */
  apply?: string
  onApply: () => void
  onClose: () => void
}) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus({ preventScroll: true }), [])
  return (
    <div
      className="te-tool"
      ref={root}
      tabIndex={-1}
      role="region"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        } else if (e.key === 'Enter' && ready && !e.nativeEvent.isComposing && !(e.target as Element).closest('button')) {
          e.preventDefault()
          onApply()
        }
      }}
    >
      <header className="te-scope">
        <div>
          <strong>{title}</strong>
          <small>{sub}</small>
        </div>
        <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.cancel')}>
          <X size={16} />
        </button>
      </header>
      <div className="te-fields">{children}</div>
      <footer>
        {note && <div className="te-tool-note">{note}</div>}
        <button className="btn" onClick={onClose}>
          {t('common.actions.cancel')}
        </button>
        <button className="btn primary" disabled={!ready} onClick={onApply}>
          <Check size={16} /> {apply ?? t('tags.apply')}
        </button>
      </footer>
    </div>
  )
}
