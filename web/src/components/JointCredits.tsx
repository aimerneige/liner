import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, Undo2, Users } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import { useFloating } from '../lib/floating'
import { springs } from '../lib/motion'

interface Joint {
  id: string
  name: string
}

/** A button that lists the joint credits an artist was split from, each to be restored. */
export function JointCredits({ joint, disabled, onRestore }: { joint: Joint[]; disabled?: boolean; onRestore: (j: Joint) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const dismiss = useCallback(() => setOpen(false), [])
  const { place, host, prepare } = useFloating(open, trigger, panel, dismiss, { maxHeight: 360, minWidth: Math.min(380, window.innerWidth - 16) })
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <>
      <button
        ref={trigger}
        className="btn"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (open) return close()
          prepare()
          setOpen(true)
        }}
      >
        <Users size={16} /> {t('library.artists.joint')} <span className="faint">{joint.length}</span> <ChevronDown size={14} />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && place && (
            <motion.div
              ref={panel}
              role="dialog"
              aria-label={t('library.artists.joint')}
              className="joint-pop"
              style={{ left: place.left, top: place.top, bottom: place.bottom, width: place.width, maxHeight: place.maxHeight }}
              initial={{ opacity: 0, y: place.up ? 6 : -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: place.up ? 4 : -4, scale: 0.98, transition: { duration: 0.12 } }}
              transition={springs.pop}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Escape') close()
              }}
            >
              {joint.map((j, i) => (
                <button
                  key={j.id}
                  autoFocus={i === 0}
                  title={t('library.artists.restore', { name: j.name })}
                  aria-label={t('library.artists.restore', { name: j.name })}
                  onClick={() => {
                    close()
                    onRestore(j)
                  }}
                >
                  <span>{j.name}</span>
                  <Undo2 size={15} />
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        host,
      )}
    </>
  )
}
