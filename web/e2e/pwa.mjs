// Liner as an installed app: the manifest and icons are what the browser asks for.
import assert from 'node:assert/strict'
import { base, start } from './lib.mjs'

const { page, shot, step, finish } = await start({ viewport: { width: 390, height: 844 }, touch: true })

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
await finish()
