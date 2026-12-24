// Moving Liner to another Navidrome: the preview, automatic links, links by
// hand and undoing them. Besides what lib.mjs needs:
//   ND2_URL, ND_USER, ND_PASS  a second Navidrome with the test library, but
//                              「范特西」 is called "Fantasy" and fripSide is missing
import assert from 'node:assert/strict'
import { base, confirmYes, login, start } from './lib.mjs'

const env = process.env
const { page, open, shot, step, finish } = await start()
await login(page)

const call = (method, path, body) =>
  page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch('/api' + p, { method: m, body: b && JSON.stringify(b), headers: { 'Content-Type': 'application/json' } })
      if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${await r.text()}`)
      return r.json()
    },
    [method, path, body],
  )
const albums = async () => Object.fromEntries((await call('GET', '/albums?type=alphabeticalByName')).albums.map((a) => [a.name, a.id]))
const songs = async (album) => (await call('GET', `/albums/${album}`)).discs.flatMap((d) => d.tracks)
const toast = (text) => page.waitForSelector(`.toast:has-text("${text}")`)
const lost = (name) => page.locator('.set-lost', { has: page.locator('.set-lost-head b', { hasText: name }) })

const before = await albums()
for (const name of ['范特西', 'STRAY SHEEP', 'only my railgun']) {
  await call('PUT', `/albums/${before[name]}/meta`, { notes: `about ${name}` })
  const [first] = await songs(before[name])
  await call('PUT', `/songs/${first.id}/lyrics`, { content: `[00:01.00]${name}` })
}

await step('all-good', async () => {
  await page.goto(`${base}/settings/library`)
  await page.click('button:has-text("立即检查")')
  await page.waitForSelector('text=所有数据都已对应')
  await shot('all-good')
})

await step('preview', async () => {
  await page.goto(`${base}/settings/server`)
  await page.getByLabel('地址', { exact: true }).fill(env.ND2_URL)
  await page.getByLabel('Navidrome 密码').fill(env.ND_PASS)
  await page.click('button:has-text("验证并保存")')
  // a warning before another library takes over, with what becomes of the data
  const dialog = page.locator('.confirm-modal')
  await dialog.locator('.set-preview table').waitFor()
  assert.match(await dialog.locator('h2').textContent(), new RegExp(`切换到 ${env.ND2_URL}`))
  assert.match(await dialog.textContent(), /收藏和播放统计/)
  const row = async (name) => (await dialog.locator('.set-preview tbody tr', { hasText: name }).locator('td').allTextContents()).map(Number)
  assert.deepEqual(await row('专辑'), [1, 0, 1, 1])
  assert.deepEqual(await row('歌曲'), [0, 1, 1, 1])
  await shot('preview')
  assert.equal((await call('GET', '/settings')).navidrome.url, env.ND_URL, 'only a preview')
  await dialog.locator('button:has-text("取消")').click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await call('GET', '/settings')).navidrome.url, env.ND_URL, 'cancelled')
  await page.click('button:has-text("验证并保存")')
  await dialog.locator('.set-preview table').waitFor()
  await Promise.all([page.waitForEvent('load'), dialog.locator('button:has-text("确认切换")').click()])
  assert.equal((await call('GET', '/settings')).navidrome.url, env.ND2_URL)
})

await step('links', async () => {
  await page.goto(`${base}/settings/library`)
  // the switch itself started a check; ask until it is through
  for (let i = 0; i < 20 && !(await lost('范特西').count()); i++) {
    await page.click('button:has-text("立即检查"):enabled')
    await page.waitForTimeout(500)
  }
  await lost('范特西').waitFor()
  const now = await albums()
  const [lemon] = await songs(now['STRAY SHEEP'])
  assert.equal((await call('GET', `/songs/${lemon.id}/lyrics`)).content, '[00:01.00]STRAY SHEEP', 'linked by itself')
  await page.click('.set-missing > .ui-disclosure-head')
  await lost('only my railgun').waitFor()
  await shot('review')

  await lost('范特西').locator('.set-target', { hasText: 'Fantasy' }).first().locator('button').click()
  await toast('已关联')
  await lost('范特西').waitFor({ state: 'detached' })
  assert.equal((await call('GET', `/albums/${now.Fantasy}`)).notes, 'about 范特西')
  assert.equal((await songs(now.Fantasy))[0].hasLyrics, true, 'its songs go along')
  await page.waitForSelector('.set-history:has-text("含 1 首歌")')
})

await step('replace-and-undo', async () => {
  const now = await albums()
  if (!(await lost('only my railgun').isVisible())) await page.click('.set-missing > .ui-disclosure-head')
  await lost('only my railgun').locator('.set-target-more .set-link').first().click()
  await page.fill('.pick-search input', 'stray')
  const target = page.locator('.set-found .set-target', { hasText: 'STRAY SHEEP' })
  await target.locator('text=已有数据').waitFor()
  await shot('search')
  await target.locator('button').click()
  await confirmYes(page)
  await page.waitForSelector('.pick-modal', { state: 'detached' })
  assert.equal((await call('GET', `/albums/${now['STRAY SHEEP']}`)).notes, 'about only my railgun')
  await shot('history')
  await page.locator('.set-history').first().locator('button:has-text("撤销")').click()
  await page.waitForSelector('.set-history.undone')
  assert.equal((await call('GET', `/albums/${now['STRAY SHEEP']}`)).notes, 'about STRAY SHEEP')
})

await step('deleted-and-undo', async () => {
  // the album was deleted on purpose: no longer asked about, the data kept
  if (!(await lost('only my railgun').isVisible())) await page.click('.set-missing > .ui-disclosure-head')
  await lost('only my railgun').locator('.set-target-more button:has-text("已删除")').first().click()
  await toast('已标为删除')
  await lost('only my railgun').waitFor({ state: 'detached' })
  const row = page.locator('.set-history').first()
  assert.match(await row.textContent(), /only my railgun.*已删除/)
  await shot('deleted')
  await page.click('button:has-text("立即检查"):enabled')
  await page.waitForTimeout(500)
  assert.equal(await lost('only my railgun').count(), 0, 'stays dismissed')
  await row.locator('button:has-text("撤销")').click()
  await page.waitForSelector('.set-history.undone')
  if (!(await lost('only my railgun').isVisible())) await page.click('.set-missing > .ui-disclosure-head')
  await lost('only my railgun').waitFor()
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.goto(`${base}/settings/library`)
  await phone.waitForSelector('.set-missing > .ui-disclosure-head')
  await phone.click('.set-missing > .ui-disclosure-head')
  const over = await phone.evaluate(() => document.querySelector('#main-scroll').scrollWidth - document.querySelector('#main-scroll').clientWidth)
  assert.equal(over, 0, 'scrolls sideways')
  await shot('phone', phone)
})

await step('back-to-default', async () => {
  await page.goto(`${base}/settings/server`)
  await page.click('button:has-text("恢复默认")')
  const dialog = page.locator('.confirm-modal')
  await dialog.locator('.set-preview table').waitFor()
  assert.match(await dialog.locator('h2').textContent(), /恢复默认连接/)
  await page.waitForTimeout(400) // the dialog's fade-in
  await shot('back-to-default')
  await Promise.all([page.waitForEvent('load'), dialog.locator('button:has-text("确认切换")').click()])
  assert.equal((await call('GET', '/settings')).navidrome.url, env.ND_URL)
})

await finish()
