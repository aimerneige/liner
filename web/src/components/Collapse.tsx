import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { EASE } from '../lib/motion'

const ease = EASE.match(/[\d.]+/g)!.map(Number) as [number, number, number, number]

/** Content that opens downwards and closes again, pushing what is below it. */
export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className={className}
          style={{ overflow: 'clip' }}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ height: { duration: 0.3, ease }, opacity: { duration: 0.2 } }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
