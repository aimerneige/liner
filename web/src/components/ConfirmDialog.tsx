import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, HelpCircle } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useT } from '../i18n'

export interface ConfirmOptions {
  title?: string
  /** the confirm button's text; defaults to "Confirm", or "Delete" when danger */
  confirmLabel?: string
  /** a destructive action: red button and a warning icon */
  danger?: boolean
  /** shown under the message, e.g. a table of what the action affects */
  detail?: ReactNode
}

interface Ask extends ConfirmOptions {
  id: number
  message: string
  resolve: (ok: boolean) => void
}

const useConfirm = create<{ asks: Ask[] }>(() => ({ asks: [] }))
let seq = 0

/** Liner's replacement for window.confirm: resolves true when the user confirms. */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const ask: Ask = { ...options, id: ++seq, message, resolve }
    useConfirm.setState((s) => ({ asks: [...s.asks, ask] }))
  })
}

function settle(ask: Ask, ok: boolean) {
  useConfirm.setState((s) => ({ asks: s.asks.filter((a) => a.id !== ask.id) }))
  ask.resolve(ok)
}

/** Mounted once, next to the toasts. */
export function ConfirmHost() {
  const ask = useConfirm((s) => s.asks[0])
  return createPortal(<AnimatePresence>{ask && <Dialog key={ask.id} ask={ask} />}</AnimatePresence>, document.body)
}

function Dialog({ ask }: { ask: Ask }) {
  const t = useT()
  const ok = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const done = useRef(false)
  const answer = (v: boolean) => {
    if (done.current) return
    done.current = true
    settle(ask, v)
  }

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ok.current?.focus()
    // captured first, so the player's shortcuts and other dialogs' Escape stay out of it
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        answer(false)
      } else if (e.key === 'Tab') {
        const els = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])]
        const at = els.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        els[(at + (e.shiftKey ? -1 : 1) + els.length) % els.length]?.focus()
      } else if (e.key !== 'Enter' && e.key !== ' ') {
        e.preventDefault()
      }
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      before?.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const Icon = ask.danger ? AlertTriangle : HelpCircle
  return (
    <motion.div className="confirm-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
      <div className="scrim" onClick={() => answer(false)} />
      <motion.div
        ref={box}
        className={'confirm-modal' + (ask.danger ? ' danger' : '') + (ask.detail ? ' wide' : '')}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={ask.title ? 'confirm-title' : 'confirm-msg'}
        aria-describedby={ask.title ? 'confirm-msg' : undefined}
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.97, transition: { duration: 0.14 } }}
        transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      >
        <div className="confirm-body">
          <span className="confirm-icon">
            <Icon size={20} />
          </span>
          <div>
            {ask.title && <h2 id="confirm-title">{ask.title}</h2>}
            <p id="confirm-msg">{ask.message}</p>
            {ask.detail && <div className="confirm-detail">{ask.detail}</div>}
          </div>
        </div>
        <div className="confirm-actions">
          <button className="btn" onClick={() => answer(false)}>
            {t('common.actions.cancel')}
          </button>
          <button ref={ok} className={'btn ' + (ask.danger ? 'danger-solid' : 'primary')} onClick={() => answer(true)}>
            {ask.confirmLabel ?? (ask.danger ? t('common.actions.delete') : t('common.actions.confirm'))}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
