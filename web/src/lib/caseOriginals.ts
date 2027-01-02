import { create } from 'zustand'

const KEY = 'liner.caseOriginals'

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** The files behind the blob: addresses of loaded originals: the page may not fetch those itself. */
export const pictureBlobs = new Map<string, Blob>()

/** Whether 3D cases show the original pictures rather than compressed copies, kept in this browser. Off unless asked for. */
export const useCaseOriginals = create<{ on: boolean; toggle: () => void }>((set, get) => ({
  on: load(),
  toggle() {
    const on = !get().on
    try {
      if (on) localStorage.setItem(KEY, '1')
      else localStorage.removeItem(KEY)
    } catch {
      /* storage unavailable */
    }
    set({ on })
  },
}))

// changed in another tab
window.addEventListener('storage', (e) => {
  if (e.key === KEY) useCaseOriginals.setState({ on: e.newValue === '1' })
})
