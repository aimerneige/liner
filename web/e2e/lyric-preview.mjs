// Previewing a search result moves the lyrics panel aside so the lyrics can be
// seen on the stage; a bar brings it back, keeps or drops the preview.
//   LINER_PASS=... node e2e/lyric-preview.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, login, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
const time = (i) => `[${String(Math.floor((i * 4) / 60)).padStart(2, '0')}:${String((i * 4) % 60).padStart(2, '0')}.00]`
const synced = Array.from({ length: 60 }, (_, i) => time(i) + ['預覧の歌詞が流れる', '二行目の言葉'][i % 2]).join('\n')
const translation = '[00:00.000]预览译文'
const romaji = '[00:00.000]preview'
const credits = 'NetEase #42 · 翻译: Tester'
await page.route('**/api/lyrics/search?*', (route) =>
  route.fulfill({
    json: {
      candidates: [
        { key: 'lrclib:1', provider: 'lrclib', id: '1', title: '候補の歌', artist: 'Someone', album: 'A', duration: 0, instrumental: false, synced, translation, translationLang: 'zh-CN', romaji, credits, wordSynced: false, score: 90 },
      ],
    },
  }),
)
let saved = 0
await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => {
  if (route.request().method() !== 'PUT' && route.request().method() !== 'POST') return route.fallback()
  saved++
  const body = route.request().postDataJSON()
  assert.equal(body.source, 'lrclib')
  assert.equal(body.sourceId, '1')
  assert.equal(body.content, synced)
  assert.deepEqual(body.translations, [{ lang: 'zh-CN', content: translation }])
  assert.equal(body.romaji, romaji)
  assert.equal(body.credits, credits)
  return route.fulfill({ json: { ...body, found: true, stored: true, updatedAt: new Date().toISOString() } })
})
await login(page)

const stage = page.locator('.lumina .stage')
async function openPanel() {
  await page.keyboard.press('l')
  await page.click('.lp-tabs button:has-text("在线搜索")')
  await page.waitForSelector('.lp-card')
}
async function drawerGone() {
  // slid off to the right and not clickable
  await page.waitForTimeout(700)
  const box = await page.locator('.drawer.lp').boundingBox()
  assert.ok(box.x >= 1440, `drawer at x=${box.x}`)
  assert.equal(await page.locator('.scrim').count(), 0, 'scrim still covers the stage')
}

await step('open', async () => {
  await page.goto(base + '/')
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.album-sleeve')
  await page.waitForTimeout(1200)
  await page.click('.album-actions .btn.primary')
  await page.waitForTimeout(1200)
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage:has-text("夜の街")')
  await openPanel()
})

await step('peek', async () => {
  await page.click('.lp-card button:has-text("预览")')
  await page.waitForSelector('.lp-peek')
  await drawerGone()
  await stage.filter({ hasText: '預覧の歌詞' }).waitFor()
  await shot('peek')
})

await step('back keeps preview', async () => {
  await page.keyboard.press('Escape')
  await page.waitForSelector('.lp-peek', { state: 'detached' })
  await page.waitForTimeout(600)
  assert.ok((await page.locator('.drawer.lp').boundingBox()).x < 1440)
  assert.equal(await page.locator('.lp-card.previewing').count(), 1, 'search results kept')
  await stage.filter({ hasText: '預覧の歌詞' }).waitFor()
  // peek again, then exit: the saved lyrics come back and the panel too
  await page.click('.lp-card button:has-text("预览")')
  await page.click('.lp-peek button:has-text("退出预览")')
  await page.waitForSelector('.lp-peek', { state: 'detached' })
  await stage.filter({ hasText: '夜の街' }).waitFor()
  await page.waitForTimeout(600)
  assert.ok((await page.locator('.drawer.lp').boundingBox()).x < 1440)
})

await step('use', async () => {
  await page.click('.lp-card button:has-text("预览")')
  await page.click('.lp-peek button:has-text("使用")')
  await page.waitForSelector('.lp-peek', { state: 'detached' })
  assert.equal(saved, 1)
  await stage.filter({ hasText: '預覧の歌詞' }).waitFor()
  assert.equal(await page.locator('.np-badge:has-text("预览中")').count(), 0)
  await shot('used')
})

await finish()
