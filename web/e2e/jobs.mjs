// The background tasks (pages/settings/JobsSection.tsx), and the albums the
// Fanart.tv one marks under Releases. The server's answers are made up: nothing
// is asked online.
//   LINER_PASS=... node e2e/jobs.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
let job = null
let polls = 0
let on = false
await page.route(/\/api\/settings$/, async (route) => {
  const res = await route.fetch()
  const body = await res.json()
  body.musicbrainz.value = on
  body.fanart.personal = on
  body.scanArchive.value = false
  await route.fulfill({ response: res, json: body })
})
await page.route(/\/api\/settings\/fanart-scan$/, (route) => {
  const method = route.request().method()
  const now = new Date().toISOString()
  if (method === 'POST') job = { albums: 3, done: 1, found: 0, failed: 0, running: true, startedAt: now }
  else if (job?.running && ++polls > 1) job = { ...job, done: 3, found: 1, running: false, finishedAt: now }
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
const row = (text) => page.locator('.set-row', { hasText: text })
const fanart = row('在 Fanart.tv 查找整个曲库')

await step('turned off', async () => {
  await page.goto(base + '/settings/jobs')
  await fanart.getByText('设置中已关闭 MusicBrainz').waitFor()
  // only lyrics need neither MusicBrainz nor a key
  assert.equal(await page.getByRole('button', { name: /^开始/ }).count(), 1)
  await shot('off')
})

await step('run', async () => {
  on = true
  await page.reload()
  await row('存档整个曲库').getByText('没有开启扫描图存档').waitFor()
  await fanart.getByRole('button', { name: '开始查找' }).click()
  await fanart.getByText('1/3 张专辑').waitFor()
  assert.equal(await fanart.getByRole('progressbar').getAttribute('aria-valuenow'), '1')
  await shot('running')
  await fanart.getByText('3/3 张专辑，1 张有结果').waitFor()
  await fanart.getByText('结束于').waitFor()
})

await step('albums with artwork', async () => {
  await fanart.getByRole('link', { name: '发行版本' }).click()
  await page.locator('.set-releases-filter button', { hasText: 'Fanart.tv' }).click()
  assert.equal(await page.locator('.set-album').count(), 1)
  await page.locator('.set-album', { hasText: 'Fanart.tv · 专辑封面 2 · 碟面 1' }).waitFor()
  await shot('releases')
  await page.getByRole('link', { name: '后台任务' }).last().click()
  await fanart.waitFor()
})

await step('phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/settings/jobs')
  await fanart.waitFor()
  await shot('phone')
})
await finish()
