import { useCallback, useRef, useSyncExternalStore, type PointerEvent } from 'react'

const query = '(max-width: 860px)'
export const isMobile = () => window.matchMedia(query).matches
function subscribe(notify: () => void) {
  const media = window.matchMedia(query)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}

export const useMobile = () => useSyncExternalStore(subscribe, isMobile)

export function useMedia(query: string) {
  return useSyncExternalStore(
    useCallback(
      (notify) => {
        const media = window.matchMedia(query)
        media.addEventListener('change', notify)
        return () => media.removeEventListener('change', notify)
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
  )
}

/** Only attach on dedicated drag surfaces, never on scrollable content. */
export function useSwipe(actions: Partial<Record<'left' | 'right' | 'up' | 'down', () => void>>) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  const moved = useRef(false)
  return {
    onPointerDown(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      moved.current = false
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerCancel() {
      start.current = null
    },
    onPointerUp(e: PointerEvent) {
      const origin = start.current
      if (!origin || e.pointerId !== origin.id) return
      start.current = null
      const dx = e.clientX - origin.x
      const dy = e.clientY - origin.y
      moved.current = Math.max(Math.abs(dx), Math.abs(dy)) > 12
      if (Math.abs(dx) > Math.max(44, Math.abs(dy) * 1.3)) actions[dx < 0 ? 'left' : 'right']?.()
      if (Math.abs(dy) > Math.max(44, Math.abs(dx) * 1.3)) actions[dy < 0 ? 'up' : 'down']?.()
    },
    onClickCapture(e: React.MouseEvent) {
      if (e.detail && moved.current) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
  }
}
