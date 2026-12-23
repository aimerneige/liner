// A page opened before Liner was updated: the parts it has yet to load are gone
// from the server. It must keep working and offer to reload.
//   LINER_PASS=... node e2e/stale-build.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, errors, shot, step, finish } = await start()
let updated = true
const missing = new Set()
await page.route(/\/assets\/(LidFlanges|Apple)-[^/]*\.js$/, (route) => {
  if (!updated) return route.continue()
  missing.add(route.request().url().match(/(LidFlanges|Apple)/)[0])
  // the server's own answer for a file it does not have
  return route.continue({ url: `${base}/assets/gone-00000000.js` })
})
await page.route(base + '/', async (route) => {
  if (!updated || route.request().isNavigationRequest()) return route.continue()
  const res = await route.fetch()
  return route.fulfill({ response: res, body: (await res.text()).replace(/index-[^"]*\.js/, 'index-new.js') })
})

await step('stale', async () => {
  const gone = await page.request.get(`${base}/assets/gone-00000000.js`)
  assert.equal(gone.status(), 404)

  await login(page)
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.album-sleeve')
  await page.click('.album-actions .btn.primary')
  await page.waitForTimeout(1200)
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage-error') // the style's own message, not a blank page
  const toast = page.locator('.toast', { hasText: 'Liner 已更新' })
  if (!(await toast.count())) assert.fail('no offer to reload')
  assert.equal(await toast.count(), 1)
  assert.ok(missing.has('Apple'))
  console.log('missing parts asked for:', [...missing].join(', '))
  await shot('offer')

  updated = false
  await Promise.all([page.waitForEvent('load'), toast.locator('.toast-action').click()])
  await page.waitForSelector('.album-sleeve')
  await shot('reloaded')
})
// the browser and React report the parts that failed to load
const expected = /404|dynamically imported module|StyleBoundary|error boundary/
errors.splice(0, errors.length, ...errors.filter((e) => e.startsWith('stale:') || !expected.test(e)))
await finish()
