import { create } from 'zustand'

export const THEME_KEY = 'liner.theme'

export type ThemeChoice = 'system' | 'light' | 'dark'

const systemLight = window.matchMedia?.('(prefers-color-scheme: light)')

const parse = (v: string | null): ThemeChoice => (v === 'light' || v === 'dark' ? v : 'system')

function load(): ThemeChoice {
  try {
    return parse(localStorage.getItem(THEME_KEY))
  } catch {
    return 'system'
  }
}

/** Set data-theme on <html>. public/theme-init.js does the same before the first paint. */
function apply(choice: ThemeChoice) {
  const theme = choice === 'system' ? (systemLight?.matches ? 'light' : 'dark') : choice
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f5f4f8' : '#0b0b10')
}

interface ThemeState {
  choice: ThemeChoice
  setTheme: (choice: ThemeChoice) => void
}

export const useTheme = create<ThemeState>((set) => ({
  choice: load(),
  setTheme(choice) {
    try {
      localStorage.setItem(THEME_KEY, choice)
    } catch {
      /* storage unavailable */
    }
    set({ choice })
  },
}))

apply(useTheme.getState().choice)
useTheme.subscribe((s) => apply(s.choice))
systemLight?.addEventListener('change', () => apply(useTheme.getState().choice))
// changed in another tab
window.addEventListener('storage', (e) => {
  if (e.key === THEME_KEY) useTheme.setState({ choice: parse(e.newValue) })
})
