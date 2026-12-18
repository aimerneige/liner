import { create } from 'zustand'
import { ARTWORK_STYLES, type ArtworkStyle } from '../packaging/types'

const KEY = 'liner.printStyle'

const parse = (v: string | null): ArtworkStyle => ARTWORK_STYLES.find((s) => s === v) ?? 'geometric'

function load(): ArtworkStyle {
  try {
    return parse(localStorage.getItem(KEY))
  } catch {
    return 'geometric'
  }
}

/** The style of generated sheets for albums that do not choose one, kept in this browser. */
export const usePrintStyle = create<{ style: ArtworkStyle; setStyle: (style: ArtworkStyle) => void }>((set) => ({
  style: load(),
  setStyle(style) {
    try {
      localStorage.setItem(KEY, style)
    } catch {
      /* storage unavailable */
    }
    set({ style })
  },
}))

// changed in another tab
window.addEventListener('storage', (e) => {
  if (e.key === KEY) usePrintStyle.setState({ style: parse(e.newValue) })
})
