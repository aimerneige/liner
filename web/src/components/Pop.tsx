import { useEffect, useRef, useState, type ReactNode } from 'react'

/** An icon that gives a small bounce each time what it shows changes. */
export function Pop({ on, children }: { on: unknown; children: ReactNode }) {
  const last = useRef(on)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (last.current === on) return
    last.current = on
    setN((x) => x + 1)
  }, [on])
  return (
    <span key={n} className={n ? 'icon-pop' : 'icon-still'}>
      {children}
    </span>
  )
}
