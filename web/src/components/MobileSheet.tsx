import { X } from 'lucide-react'
import { usePresence } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import { EASE, reducedMotion } from '../lib/motion'

/**
 * Native modal for focus trapping, background inertness and Android back. It
 * follows the finger on its grip and heading, and is let go or thrown down to
 * close. Inside an AnimatePresence it slides out again when it is closed.
 */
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
  const [present, remove] = usePresence()
  /** how far it is dragged down, and what the drag began with */
  const y = useRef(0)
  const drag = useRef<{ id: number; from: number; at: number; time: number; speed: number } | null>(null)
  const dragged = useRef(false)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  const place = (v: number) => {
    const el = ref.current
    if (!el) return
    y.current = v
    el.style.translate = v ? `0 ${v}px` : ''
    el.style.setProperty('--shade', String(1 - Math.min(1, v / el.offsetHeight)))
  }
  /** glides to v from wherever it is now */
  const glide = (v: number, duration: number) => {
    const el = ref.current
    const from = y.current
    place(v)
    if (!el || reducedMotion()) return Promise.resolve()
    return el.animate([{ translate: `0 ${from}px` }, { translate: `0 ${v}px` }], { duration, easing: EASE }).finished.catch(() => {})
  }

  useEffect(() => {
    if (present) return
    const el = ref.current
    if (!el) return remove()
    el.classList.add('leaving')
    void glide(el.offsetHeight, 260).then(remove)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present])

  const handle = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button')) return
      drag.current = { id: e.pointerId, from: e.clientY - y.current, at: e.clientY, time: e.timeStamp, speed: 0 }
      dragged.current = false
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current
      if (!d || e.pointerId !== d.id) return
      const dt = e.timeStamp - d.time
      if (dt > 0) d.speed = 0.6 * ((e.clientY - d.at) / dt) + 0.4 * d.speed
      d.at = e.clientY
      d.time = e.timeStamp
      const v = e.clientY - d.from
      if (Math.abs(v) > 6) dragged.current = true
      // upwards it only gives a little
      place(v > 0 ? v : 0)
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const d = drag.current
      drag.current = null
      if (!d || e.pointerId !== d.id) return
      const height = ref.current?.offsetHeight ?? 1
      // held still before it is let go is no throw
      const speed = e.timeStamp - d.time > 80 ? 0 : d.speed
      if (y.current > Math.min(72, height * 0.35) || (speed > 0.5 && y.current > 12)) onClose()
      else void glide(0, 320)
    },
    onPointerCancel() {
      drag.current = null
      void glide(0, 320)
    },
  }

  return createPortal(
    <dialog
      ref={ref}
      className="mobile-sheet"
      aria-label={title}
      onCancel={(e) => {
        // the browser would hide it at once
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="sheet-content">
        <div className="sheet-grip" {...handle} aria-hidden onClick={() => !dragged.current && onClose()} />
        {!panel && (
          <div className="sheet-heading" {...handle}>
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
