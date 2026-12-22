import { AnimatePresence, motion } from 'motion/react'
import { useRef } from 'react'
import { springs } from '../../lib/motion'

/**
 * Text that rolls over to its new value, so that a change made elsewhere is
 * seen where it lands. Not while `still`, e.g. when it follows someone typing.
 */
export function Roll({ text, still = false, className }: { text: string; still?: boolean; className?: string }) {
  const n = useRef(0)
  const last = useRef(text)
  if (last.current !== text) {
    if (!still) n.current++
    last.current = text
  }
  return (
    <span className={'te-roll ' + (className ?? '')}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={n.current}
          initial={{ opacity: 0, y: '70%' }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: '-70%', transition: { duration: 0.14 } }}
          transition={springs.settle}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
