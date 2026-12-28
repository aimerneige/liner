// Liner's service worker: keeps the client's own files, so that it opens on a
// poor connection and says so when there is none. The build fills in BUILD and
// writes this to /sw.js (see vite.config.ts).
//
// It never touches /api. Songs are asked for by range, which a cache cannot
// hold, and what the server knows is only right when it comes from there.

/** page: the entry script; shell: what the first page needs; parts: every file in /assets/; plain: files without a hash */
const BUILD = __BUILD__
const CACHE = 'liner-client'
/** how long to wait for the server before opening the page kept from last time */
const PATIENCE = 4000

const kept = async (path) => (await caches.open(CACHE)).match(path, { ignoreVary: true })

async function get(path, cache) {
  const res = await fetch(path, { cache })
  // a login page of a proxy in front of Liner is not what was asked for
  if (!res.ok || res.redirected) throw new Error(`${path}: ${res.status}`)
  return res
}

self.addEventListener('install', (e) => {
  const install = async () => {
    const cache = await caches.open(CACHE)
    // the page last: until then the one of the build before stays complete
    await Promise.all([
      ...BUILD.shell.map(async (path) => (await kept(path)) || cache.put(path, await get(path, 'default'))),
      ...BUILD.plain.map(async (path) => cache.put(path, await get(path, 'no-cache'))),
    ])
    const page = await get('/', 'no-cache')
    if (!(await page.clone().text()).includes(BUILD.page)) throw new Error('the server has another build')
    await cache.put('/', page)
    await self.skipWaiting()
  }
  e.waitUntil(install())
})

self.addEventListener('activate', (e) => {
  const activate = async () => {
    const cache = await caches.open(CACHE)
    const known = new Set(['/', ...BUILD.plain, ...BUILD.parts])
    const old = (await cache.keys()).filter((r) => !known.has(new URL(r.url).pathname))
    await Promise.all(old.map((r) => cache.delete(r, { ignoreVary: true })))
    // asks for the page while this worker is still starting
    await self.registration.navigationPreload?.enable()
    await self.clients.claim()
  }
  e.waitUntil(activate())
})

/** The page from the server, so that an update shows at once; the kept one if that fails or takes long. */
async function openPage(e) {
  const network = (async () => (await e.preloadResponse) || fetch(e.request))()
  e.waitUntil(network.catch(() => {}))
  const late = new Promise((r) => setTimeout(r, PATIENCE))
  const res = await Promise.race([network, late]).catch(() => undefined)
  if (res && res.status < 500) return res
  return (await kept('/')) || network
}

async function openPart(e, path) {
  const have = await kept(path)
  if (have) return have
  const res = await fetch(e.request)
  if (res.status === 200 && !res.redirected && BUILD.parts.includes(path)) {
    const copy = res.clone()
    e.waitUntil(caches.open(CACHE).then((c) => c.put(path, copy)).catch(() => {})) // no room
  }
  return res
}

// A browser with downloaded albums has to do without the server at any time:
// also with the parts of this build that were not used yet, such as the other
// styles of lyrics. Fonts are large, and the system has some.
self.addEventListener('message', (e) => {
  if (e.data !== 'keep-parts') return
  const keep = async () => {
    const cache = await caches.open(CACHE)
    for (const path of BUILD.parts.filter((p) => /\.(js|css)$/.test(p))) {
      if (!(await kept(path))) await cache.put(path, await get(path, 'default'))
    }
  }
  e.waitUntil(keep().catch(() => {})) // no connection, or no room: the next time
})

self.addEventListener('fetch', (e) => {
  const { method, url, mode, headers } = e.request
  const { origin, pathname } = new URL(url)
  if (method !== 'GET' || origin !== location.origin || pathname === '/api' || pathname.startsWith('/api/')) return
  if (mode === 'navigate') e.respondWith(openPage(e))
  else if ((pathname.startsWith('/assets/') || BUILD.plain.includes(pathname)) && !headers.has('range')) e.respondWith(openPart(e, pathname))
})
