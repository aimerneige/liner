// Clicking a lyric line seeks to it, unless Settings → Playback turns that off
// (so a stray tap cannot jump the song).
//   LINER_PASS=... node e2e/lyric-seek.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, login, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
await login(page)

// plays the first album, opens Now Playing paused at 2 s and clicks the line at 12 s
async function clickLine() {
  await page.goto(base + '/')
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.album-sleeve')
  await page.waitForTimeout(1200)
  await page.click('.album-actions .btn.primary')
  await page.waitForTimeout(1200)
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage:has-text("夜の街")')
  await page.evaluate(() => {
    window.__engine.audio.pause()
    window.__engine.seek(2)
  })
  await page.waitForTimeout(600)
  const line = page.locator('.ap-line[data-line="3"]')
  const cursor = await line.evaluate((el) => getComputedStyle(el).cursor)
  await line.click()
  await page.waitForTimeout(500)
  const t = await page.evaluate(() => window.__engine.mediaTime)
  await page.evaluate(() => window.__engine.audio.pause())
  return { t, cursor }
}

await step('on', async () => {
  const { t, cursor } = await clickLine()
  assert.ok(t > 11.5 && t < 13, `seeked to ${t}`)
  assert.equal(cursor, 'pointer')
})

await step('setting', async () => {
  await page.goto(base + '/settings/playback')
  const sw = page.locator('button[role=switch][aria-label="点击歌词跳转"]')
  assert.equal(await sw.getAttribute('aria-checked'), 'true')
  await sw.click()
  assert.equal(await sw.getAttribute('aria-checked'), 'false')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lumina-settings')).state.settings.lyricSeek), false)
  await shot('setting')
})

await step('off', async () => {
  const { t, cursor } = await clickLine()
  assert.ok(t < 3, `click jumped to ${t}`)
  assert.notEqual(cursor, 'pointer')
  await shot('off')
})

await finish()
