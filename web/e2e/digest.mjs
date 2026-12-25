// The digest on the Listening page: a fake LLM writes about this month, picks a
// dusty album and one that does not exist; then a reply is pasted by hand, and
// the digest deleted.
//   Run with scripts/e2e.sh digest. The LLM is a fake one started here.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { base, choose, confirmYes, login, start } from './lib.mjs'

const calls = []
let fail = false
const llm = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', async () => {
    const prompt = JSON.parse(body).messages[0].content
    calls.push(prompt)
    await new Promise((ok) => setTimeout(ok, 1500))
    res.setHeader('Content-Type', 'application/json')
    const code = prompt.match(/^- \[([0-9a-f]{8})\]/m)?.[1]
    const content = fail ? '' : `**你总在同一张专辑里打转。** <b>不是标签</b>\n\n第二段。\n\n[${code}] 它等了很久。\n[00000000] 不存在。`
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
})
await new Promise((ok) => llm.listen(0, '127.0.0.1', ok))

const { page, shot, step, finish, errors } = await start()
page.setDefaultTimeout(15000)
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const card = page.locator('.st-digest')
const button = (name) => card.locator(`button:has-text("${name}")`)
const open = async () => {
  await page.goto(base + '/stats')
  await page.waitForSelector('.st-tiles .st-tile-value')
}

const unfold = async () => {
  await expect(card.locator('.ui-disclosure-head')).toHaveAttribute('aria-expanded', 'false')
  await card.locator('.ui-disclosure-head').click()
}

const album = (await get('albums')).albums.find((a) => a.songCount === 3)
const song = (await get('albums/' + album.id)).discs[0].tracks[0]
const play = async (n, from) => {
  const plays = Array.from({ length: n }, (_, i) => {
    const end = Date.now() - 60_000 * (i + from + 1)
    return { id: `digest-play-${i + from}`, songId: song.id, startedAt: new Date(end - 50_000), endedAt: new Date(end), listened: 45, endReason: 'skipped', source: 'album' }
  })
  assert.equal((await page.request.post(base + '/api/stats/events', { data: { plays } })).status(), 204)
}

await step('too-few', async () => {
  await play(5, 0)
  await open()
  await page.waitForTimeout(800)
  await expect(card).toHaveCount(0)
})

await step('without-a-model', async () => {
  await play(20, 5)
  await open()
  await unfold()
  await expect(button('手动')).toBeVisible()
  await expect(button('写小结')).toHaveCount(0)
  await shot('01-no-model')
})

await step('write', async () => {
  const data = { endpoint: `http://127.0.0.1:${llm.address().port}/v1/chat/completions`, model: 'fake-model', key: 'sk-e2e-not-a-real-key' }
  assert.ok((await page.request.put(base + '/api/settings/llm', { data })).ok())
  await open()
  await expect(card).toBeVisible()
  await page.waitForTimeout(800)
  await shot('00-closed')
  await unfold()
  await expect(card).toContainText('会发给 fake-model (127.0.0.1')
  await shot('02-empty')
  assert.equal(calls.length, 0, 'nothing is sent unasked')
  await button('写小结').click()
  await expect(button('正在写')).toBeDisabled()
  // leaving the page does not lose it
  await page.click('.nav-link:has-text("唱片柜")')
  await page.waitForTimeout(300)
  await page.click('.nav-link:has-text("听歌档案")')
  await expect(card.locator('.st-digest-text p')).toHaveText(['你总在同一张专辑里打转。 <b>不是标签</b>', '第二段。'])
  await expect(card.locator('.st-digest-pick')).toHaveCount(1)
  await expect(card.locator('.st-digest-pick')).toContainText('它等了很久。')
  assert.equal(calls.length, 1)
  await page.waitForTimeout(800)
  await shot('03-digest')
})

await step('failure-keeps-it', async () => {
  fail = true
  await button('重写').click()
  await confirmYes(page)
  await expect(card.locator('[role=alert]')).toContainText('没有小结正文')
  await expect(card.locator('.st-digest-text')).toContainText('第二段')
  // the browser logs the answer meant to fail
  const at = errors.findIndex((e) => e.includes('422'))
  if (at >= 0) errors.splice(at, 1)
})

await step('play-the-pick', async () => {
  const picked = (await get('stats/digests?tz=UTC')).digests[0].picks[0].album.id
  assert.notEqual(picked, album.id, 'the album just played is not dusty')
  await card.locator('.st-digest-pick button').click()
  await page.waitForFunction(() => window.__engine.audio.currentTime > 0.5)
})

await step('by-hand', async () => {
  // the year has none yet
  const year = await card.locator('.st-digest-head button').evaluate(() => String(new Date().getFullYear()))
  await choose(card.locator('.st-digest-head button'), year)
  await expect(card.locator('.st-digest-text')).toHaveCount(0)
  await button('手动').click()
  await button('复制提示词').click()
  await expect(card.locator('textarea[readonly]')).toHaveValue(/# Record: \d{4}\n/)
  await card.locator('textarea:not([readonly])').fill('手写的一年。')
  await button('保存').click()
  await expect(card.locator('.st-digest-text')).toHaveText('手写的一年。')
  await shot('04-by-hand')
  await button('删除').click()
  await confirmYes(page)
  await expect(card.locator('.st-digest-text')).toHaveCount(0)
  assert.equal((await get('stats/digests?tz=UTC')).digests.length, 1, 'the month is still there')
})

await step('narrow', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open()
  await unfold()
  await expect(card.locator('.st-digest-text')).toBeVisible()
  await page.waitForTimeout(800)
  await shot('05-phone')
})

llm.close()
await finish()
