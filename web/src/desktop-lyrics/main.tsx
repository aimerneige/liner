// The desktop lyrics: a small window of the desktop client above all others
// (desktop/src/lyrics.ts). A page of its own, so that it neither loads the
// whole client nor becomes a second player.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesktopLyrics } from './DesktopLyrics'
import '@fontsource/inter/600.css'
import '../styles/base.css'
import './desktop-lyrics.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesktopLyrics />
  </StrictMode>,
)
