// Liner as an installed app: what the browser asks for to install it, and the
// service worker: opening without a connection, and playing as before.
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, errors, shot, step, finish } = await start({ viewport: { width: 390, height: 844 }, touch: true, serviceWorkers: 'allow' })

await step('manifest', async () => {
  await page.goto(base)
  await page.waitForSelector('.login-card')
  const cdp = await page.context().newCDPSession(page)
  const { url, data, errors } = await cdp.send('Page.getAppManifest')
  assert.equal(url, `${base}/manifest.webmanifest`)
  assert.deepEqual(errors, [])
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // every page of a test is in a private window
  assert.deepEqual(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'), [])

  const icons = JSON.parse(data).icons.map((i) => [i.src, i.sizes])
  icons.push([await page.getAttribute('link[rel=apple-touch-icon]', 'href'), '180x180'])
  for (const [src, sizes] of icons) {
    const real = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      return `${img.naturalWidth}x${img.naturalHeight}`
    }, src)
    assert.equal(real, sizes, src)
  }
  console.log('installable, icons:', icons.length)
  await shot('login')
})

await step('offline', async () => {
  await login(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const kept = await page.evaluate(async () => (await (await caches.open('liner-client')).keys()).map((r) => new URL(r.url).pathname))
  assert.ok(kept.includes('/') && kept.some((p) => /^\/assets\/index-.*\.js$/.test(p)), kept.join(' '))
  assert.ok(!kept.some((p) => p.startsWith('/api')), kept.join(' '))

  await page.context().setOffline(true)
  await page.goto(`${base}/artists`)
  await page.waitForSelector('.offline')
  assert.equal(await page.locator('input[type=password]').count(), 0) // not logged out
  await shot('offline')

  await page.context().setOffline(false)
  await page.waitForSelector('.shell', { timeout: 15000 }) // by itself
  assert.equal(new URL(page.url()).pathname, '/artists')
})

await step('play', async () => {
  await page.goto(base)
  await page.locator('.acard-play').first().tap()
  await page.waitForFunction(() => window.__engine.audio.currentTime > 0.3)
  await page.evaluate(() => window.__engine.seek(window.__engine.audio.duration / 2))
  await page.waitForFunction(() => window.__engine.audio.currentTime > window.__engine.audio.duration / 2 + 0.3)
})

await step('update', async () => {
  const changed = () => page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')))
  const offer = page.locator('.toast', { hasText: 'Liner 已更新' })
  await changed()
  await page.waitForTimeout(500)
  assert.equal(await offer.count(), 0) // the page is of this build
  await page.evaluate(() => document.querySelector('script[type=module]').setAttribute('src', '/assets/index-old.js'))
  await changed()
  await offer.waitFor()
})
// what the browser says about being offline
errors.splice(0, errors.length, ...errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket/.test(e)))
await finish()
