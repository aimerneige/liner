import { useCallback, useEffect, useState, type RefObject } from 'react'

const GAP = 6
const MARGIN = 8

export interface Place {
  left: number
  width: number
  top?: number
  bottom?: number
  maxHeight: number
  up: boolean
}

/**
 * Keeps a floating panel beside its anchor: under it, or above when there is no
 * room. A press anywhere else, or the window losing focus, closes it.
 */
export function useFloating(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  onClose: () => void,
  { maxHeight = 320, minWidth = 160 } = {},
) {
  const [place, setPlace] = useState<Place | null>(null)
  const [dark, setDark] = useState(false)
  // a modal <dialog> covers the page and makes it inert: its panels open inside it
  const [host, setHost] = useState<Element>(document.body)

  const measure = useCallback(() => {
    const el = anchor.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const below = window.innerHeight - r.bottom - GAP - MARGIN
    const above = r.top - GAP - MARGIN
    const up = below < Math.min(maxHeight, 200) && above > below
    const width = Math.max(r.width, minWidth)
    const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - width - MARGIN)
    setPlace(
      up
        ? { left, width, bottom: window.innerHeight - r.top + GAP, maxHeight: Math.min(maxHeight, above), up }
        : { left, width, top: r.bottom + GAP, maxHeight: Math.min(maxHeight, below), up },
    )
  }, [anchor, maxHeight, minWidth])

  /** call before opening: where the panel goes, and in which theme */
  const prepare = () => {
    setDark(!!anchor.current?.closest('.np, .bk, .ed-lightbox, .ui-dark'))
    setHost(anchor.current?.closest('dialog[open]') ?? document.body)
    measure()
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!anchor.current?.contains(t) && !panel.current?.contains(t)) onClose()
    }
    const onScroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) measure()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', measure)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', measure)
      window.removeEventListener('blur', onClose)
    }
  }, [open, measure, anchor, panel, onClose])

  return { place, dark, host, prepare }
}
