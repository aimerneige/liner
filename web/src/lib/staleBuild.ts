import { t } from '../i18n'
import { toast } from '../store/ui'

/** whether the server now has another build than the one this page runs */
export async function buildChanged(): Promise<boolean> {
  const entry = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  if (!entry) return false
  try {
    const res = await fetch('/', { cache: 'no-store' })
    return res.ok && !(await res.text()).includes(entry)
  } catch {
    return false // no connection, which is another problem
  }
}

const offer = () => toast(t('common.update.available'), 'info', { label: t('common.update.reload'), run: () => location.reload() })

/** Offers to reload if the server has a new build. */
export async function offerNewBuild() {
  if (await buildChanged()) offer()
}

/**
 * After an update the parts a page has yet to load are gone from the server.
 * Vite reports a part that failed to load; offer to reload if that is why.
 * Reloading is left to the person: something may be playing, or unsaved.
 */
export function watchForNewBuild() {
  let done = false
  let checking = false
  window.addEventListener('vite:preloadError', async () => {
    if (done || checking) return
    checking = true
    done = await buildChanged()
    checking = false
    if (done) offer()
  })
}
