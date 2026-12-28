// Looking the library up on Fanart.tv (pages/settings/LibraryJobs.tsx) and the
// albums it marks. The server's answers are made up: nothing is asked online.
//   LINER_PASS=... node e2e/fanart-scan.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
let job = null
let polls = 0
await page.route(/\/api\/auth\/me$/, async (route) => {
  const res = await route.fetch()
  await route.fulfill({ response: res, json: { ...(await res.json()), fanart: true } })
})
await page.route(/\/api\/settings\/fanart-scan$/, (route) => {
  const method = route.request().method()
  if (method === 'POST') job = { albums: 3, done: 1, found: 0, failed: 0, running: true, startedAt: new Date().toISOString() }
  else if (job?.running && ++polls > 1) job = { ...job, done: 3, found: 1, running: false }
  return route.fulfill({ json: { job } })
})
await page.route(/\/api\/releases$/, async (route) => {
  const res = await route.fetch()
  const body = await res.json()
  body.enabled = true
  body.albums[0].releaseId = '00000000-0000-4000-8000-000000000001'
  if (job && !job.running) body.albums[0].fanart = { cover: 2, disc: 1 }
  await route.fulfill({ response: res, json: body })
})
await login(page)
await page.reload() // the login answer has no Fanart.tv key
await page.goto(base + '/settings/releases')

const row = page.locator('.set-row', { hasText: '在 Fanart.tv 查找整个曲库' })
const filter = page.locator('.set-releases-filter button', { hasText: 'Fanart.tv' })

await step('scan', async () => {
  await row.waitFor()
  assert.equal(await filter.count(), 0)
  await row.getByRole('button', { name: '开始查找' }).click()
  await row.getByText('1/3 张专辑').waitFor()
  await shot('running')
  await row.getByText('3/3 张专辑，1 张有结果').waitFor()
})

await step('albums with artwork', async () => {
  await filter.click()
  assert.equal(await page.locator('.set-album').count(), 1)
  await page.locator('.set-album', { hasText: 'Fanart.tv · 专辑封面 2 · 碟面 1' }).waitFor()
  await shot('filtered')
  await page.setViewportSize({ width: 390, height: 844 })
  await filter.scrollIntoViewIfNeeded()
  await shot('phone')
})
await finish()
