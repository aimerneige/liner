import { client } from './desktop'
import { useDownloads } from './downloads'
import { offerNewBuild } from './staleBuild'

const HOUR = 3600_000

/**
 * Keeps the client's own files in the browser (src/sw/sw.js). Browsers allow
 * that over HTTPS and on localhost only. The desktop client has no use for it,
 * also when it shows a server elsewhere.
 */
export function startServiceWorker() {
  if (!import.meta.env.PROD || client || !('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  const keepParts = () => {
    if (useDownloads.getState().albums.length) sw.controller?.postMessage('keep-parts')
  }
  // a new worker comes with a new build; this page may already be of it
  sw.addEventListener('controllerchange', () => {
    keepParts()
    void offerNewBuild()
  })
  useDownloads.subscribe((s, prev) => {
    if (s.albums.length && !prev.albums.length) keepParts()
  })
  window.addEventListener('load', async () => {
    try {
      const registration = await sw.register('/sw.js', { updateViaCache: 'none' })
      // an installed app can stay open for days
      let asked = Date.now()
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - asked < HOUR) return
        asked = Date.now()
        registration.update().catch(() => {})
      })
    } catch (e) {
      console.warn('[sw]', e)
    }
  })
}
