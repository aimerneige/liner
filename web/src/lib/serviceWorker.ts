import { client } from './desktop'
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
  // a new worker comes with a new build; this page may already be of it
  sw.addEventListener('controllerchange', () => void offerNewBuild())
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
