// Now Playing looks for the lyrics of the playing song when it has none, and
// only of that one; the settings choose the lyric source that goes first, and
// a search by hand can choose another.
//   LINER_PASS=... node e2e/auto-lyrics.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, choose, confirmYes, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
const filled = new Map()
const asked = []
await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => {
  if (route.request().method() !== 'GET') return route.abort()
  const id = decodeURIComponent(route.request().url().split('/').at(-2))
  return route.fulfill({ json: filled.get(id) ?? { found: false, stored: false, offsetMs: 0, instrumental: false } })
})
await page.route(/\/api\/songs\/[^/]+\/lyrics\/auto\?missing=true$/, async (route) => {
  const id = decodeURIComponent(route.request().url().split('/').at(-3))
  asked.push(id)
  await new Promise((r) => setTimeout(r, 1500))
  // only the first song is found
  if (asked.length > 1) return route.fulfill({ json: { result: { songId: id, status: 'nomatch' } } })
  const content = Array.from({ length: 50 }, (_, i) => `[00:${String(i).padStart(2, '0')}.00]自動の歌詞`).join('\n')
  const lyrics = { found: true, stored: true, source: 'netease', format: 'lrc', content, offsetMs: 0, instrumental: false, updatedAt: new Date().toISOString() }
  filled.set(id, lyrics)
  return route.fulfill({ json: { result: { songId: id, status: 'saved', source: 'netease' }, lyrics } })
})
await login(page)
const stage = page.locator('.lumina .stage')

await step('settings', async () => {
  await page.goto(base + '/settings/lyrics')
  await choose(page.getByLabel('歌词来源优先级'), 'netease')
  const toggle = page.getByRole('switch', { name: '自动补充歌词' })
  assert.equal(await toggle.getAttribute('aria-checked'), 'false') // LINER_AUTO_LYRICS in scripts/e2e.sh
  await toggle.click()
  await page.locator('[role=switch][aria-label="自动补充歌词"][aria-checked=true]').waitFor()
  await shot('settings')
  await page.reload()
  await page.getByLabel('歌词来源优先级').filter({ hasText: '网易云优先' }).waitFor()
})

await step('the whole library, slowly in the background', async () => {
  // stubbed: it takes hours, on purpose; lyricsscan_test.go goes through with it
  let job = null
  await page.route('**/api/settings/lyrics-scan*', (route) => {
    const method = route.request().method()
    if (method === 'POST') job = { first: new URL(route.request().url()).searchParams.get('first'), songs: 40, done: 3, saved: 2, failed: 0, running: true, startedAt: new Date().toISOString() }
    if (method === 'DELETE') job = { ...job, running: false, stopped: true }
    return route.fulfill({ status: method === 'POST' ? 202 : 200, json: { job } })
  })
  await page.goto(base + '/settings/jobs')
  const row = page.locator('.set-row', { hasText: '为整个曲库查找歌词' })
  // it starts from the setting; another source is for this job only
  const first = row.getByLabel('歌词来源优先级')
  assert.equal(await first.textContent(), '网易云优先')
  await choose(first, 'lrclib')
  await row.getByRole('button', { name: '开始查找' }).click()
  await row.getByRole('status').filter({ hasText: '3/40 首，已保存 2 首' }).waitFor()
  assert.equal(job.first, 'lrclib')
  assert.equal(await first.textContent(), 'LRCLIB优先')
  assert.equal(await first.isDisabled(), true)
  await shot('library')
  await row.getByRole('button', { name: '停止' }).click()
  await row.getByRole('button', { name: '开始查找' }).waitFor()
  await page.reload()
  await first.filter({ hasText: '网易云优先' }).waitFor()
  await page.unroute('**/api/settings/lyrics-scan*')
})

await step('another source first in a search by hand', async () => {
  const searches = []
  const candidate = (provider) => ({ key: provider + ':1', provider, id: '1', title: provider + ' の歌', artist: 'Someone', album: 'A', duration: 0, instrumental: false, synced: '[00:01.00]歌詞', wordSynced: false, score: 90 })
  await page.route('**/api/lyrics/search?*', (route) => {
    const first = new URL(route.request().url()).searchParams.get('first')
    searches.push(first)
    const order = first === 'netease' ? ['netease', 'lrclib'] : ['lrclib', 'netease']
    return route.fulfill({ json: { candidates: order.map(candidate) } })
  })
  const { albums } = await (await page.request.get(base + '/api/albums?type=alphabeticalByName&size=50')).json()
  const album = await (await page.request.get(`${base}/api/albums/${albums.find((a) => a.songCount === 3).id}`)).json()
  const [song] = album.discs.flatMap((d) => d.tracks)
  const top = (text) => page.locator('.lp-card').first().filter({ hasText: text }).waitFor()
  await page.goto(`${base}/lyrics/${song.id}`)
  await page.locator('.le-bar .seg button', { hasText: '在线搜索' }).click()
  await top('netease の歌')
  const select = page.locator('.lp-first .select')
  await select.filter({ hasText: '网易云优先' }).waitFor()
  await choose(select, 'lrclib')
  await top('lrclib の歌')
  await shot('search-first')
  await choose(select, '')
  await select.filter({ hasText: '按匹配度' }).waitFor()
  await page.waitForTimeout(300)
  assert.equal(searches.at(-1), 'score')
  const saved = await (await page.request.get(base + '/api/settings')).json()
  assert.equal(saved.lyricsFirst, 'netease', 'the setting changed')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('search-first-phone')
  await page.setViewportSize({ width: 1440, height: 900 })
})

await step('album matched again from another source', async () => {
  const { albums } = await (await page.request.get(base + '/api/albums?type=alphabeticalByName&size=50')).json()
  const album = albums.find((a) => a.songCount === 3)
  const { discs } = await (await page.request.get(`${base}/api/albums/${album.id}`)).json()
  const [one, two] = discs.flatMap((d) => d.tracks)
  for (const s of [one, two])
    assert.ok((await page.request.put(`${base}/api/songs/${s.id}/lyrics`, { data: { content: '[00:01.00]旧', source: 'lrclib', sourceId: '1' } })).ok())
  const sent = []
  await page.route(/\/lyrics\/auto\?overwrite=/, (route) => {
    const url = new URL(route.request().url())
    const id = decodeURIComponent(url.pathname.split('/').at(-3))
    sent.push([id, url.search])
    return route.fulfill({ json: { result: id === one.id ? { songId: id, status: 'saved' } : { songId: id, status: 'error', error: 'netease: down' } } })
  })
  await page.goto(`${base}/album/${album.id}`)
  await page.click('.album-actions button:has-text("歌词")')
  const dialog = page.locator('.album-lyrics')
  await dialog.locator('.lm-row').first().waitFor()
  await choose(dialog.locator('[aria-label="歌词来源优先级"]'), 'netease')
  await page.waitForTimeout(400)
  await shot('rematch')
  const again = dialog.locator('.lm-actions button:has-text("重新匹配")')
  await again.click()
  await page.waitForTimeout(300)
  await shot('rematch-confirm')
  await page.locator('.confirm-modal .btn', { hasText: '取消' }).click()
  await page.locator('.confirm-modal').waitFor({ state: 'detached' })
  assert.equal(sent.length, 0)
  await again.click()
  await confirmYes(page)
  await dialog.locator('.lm-job', { hasText: '完成 1 · 跳过 0 · 失败 1' }).waitFor()
  assert.deepEqual(sent.map(([id]) => id).sort(), [one.id, two.id].sort())
  assert.ok(sent.every(([, q]) => q === '?overwrite=true&first=netease'), JSON.stringify(sent))
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('rematch-phone')
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const s of [one, two]) await page.request.delete(`${base}/api/songs/${s.id}/lyrics`)
})

await step('fills in the playing song', async () => {
  await page.goto(base + '/')
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.album-sleeve')
  await page.waitForTimeout(1200)
  await page.click('.album-actions .btn.primary')
  await page.waitForTimeout(2000)
  assert.equal(asked.length, 0, 'asked before the lyrics were on screen')
  await page.click('.pb-art')
  await page.waitForSelector('.np-badge:has-text("正在查找歌词")')
  await shot('looking')
  await stage.filter({ hasText: '自動の歌詞' }).waitFor()
  await shot('found')
  assert.equal(asked.length, 1)
})

await step('asks once about a song without a match', async () => {
  await page.keyboard.press('Shift+ArrowRight')
  await page.waitForSelector('.np-badge:has-text("正在查找歌词")')
  await page.waitForSelector('.np-badge:has-text("暂无歌词")')
  await page.waitForTimeout(1500)
  assert.equal(asked.length, 2)
  assert.notEqual(asked[0], asked[1])
})

await finish()
