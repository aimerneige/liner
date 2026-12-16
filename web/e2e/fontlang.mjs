// Lyric fonts by the song's language: the Japanese lyrics and Chinese
// translation from mockLyrics each get their language and the style's font
// for it, a Japanese lyric font gives way to a Chinese one for the
// translation, and hand-set song and album languages win over detection.
//   LINER_PASS=... node e2e/fontlang.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, choose, login, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
await login(page)

let songId = ''
page.on('request', (r) => {
  const m = r.url().match(/\/api\/songs\/([^/]+)\/lyrics$/)
  if (m) songId = decodeURIComponent(m[1])
})

async function openDrawer() {
  await page.goto(base + '/')
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.album-sleeve')
  await page.click('.album-actions .btn.primary')
  await page.waitForTimeout(1200)
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage:has-text("夜の街")')
  await page.evaluate(() => window.__engine.audio.pause())
  await page.locator('.dock [title="设置 (S)"]').first().evaluate((el) => el.click())
  await page.waitForSelector('.drawer .font-picker')
}
const fontOf = (sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).fontFamily, sel)
const stageLang = () => page.locator('.lumina .stage').getAttribute('lang')
const langRow = () => page.locator('.drawer .song-lang').textContent()

await step('detected from the lyrics', async () => {
  await openDrawer()
  assert.equal(await stageLang(), 'ja')
  assert.match(await langRow(), /日本語 · 根据歌词识别/)
  // Japanese forms first; Latin in the style's face
  assert.match(await fontOf('.lumina .stage .ap-line'), /^Inter, "Noto Sans JP", "Noto Sans SC"/)
  // the translation is Chinese, in the Chinese font
  assert.equal(await page.locator('.lyr-tr').first().getAttribute('lang'), 'zh-Hans')
  assert.match(await fontOf('.lyr-tr'), /^Inter, "Noto Sans SC"/)
  // the pickers show samples in their languages and what the style uses
  assert.match(await page.locator('.drawer [data-role=lyrics] .font-current').textContent(), /光の歌.*跟随风格 · 当前用 Noto Sans JP \+ Inter/)
  assert.match(await page.locator('.drawer [data-role=translation] .font-current').textContent(), /光落在夜晚的街道.*跟随歌词字体/)
  await page.locator('.drawer .song-lang').scrollIntoViewIfNeeded()
  await shot('detected')
})

await step('a Japanese lyric font leaves the translation to a Chinese one', async () => {
  await page.click('.drawer [data-role=lyrics] .font-current')
  await page.click('.drawer [data-role=lyrics] .font-item:has-text("Zen Kaku Gothic")')
  assert.match(await fontOf('.lumina .stage .ap-line'), /^"Zen Kaku Gothic New"/)
  assert.match(await fontOf('.lyr-tr'), /^Inter, "Noto Sans SC"/)
  await page.click('.drawer [data-role=lyrics] .font-current') // fold it

  // a translation font of its own
  await page.click('.drawer [data-role=translation] .font-current')
  await page.click('.drawer [data-role=translation] .font-item:has-text("霞鹜文楷")')
  assert.match(await fontOf('.lyr-tr'), /^"LXGW WenKai"/)
  assert.match(await fontOf('.lumina .stage .ap-line'), /^"Zen Kaku Gothic New"/)
  await shot('translation-font')
  // back to following the lyrics, then to the style
  await page.click('.drawer [data-role=translation] .font-item:has-text("跟随歌词字体")')
  assert.match(await fontOf('.lyr-tr'), /^Inter, "Noto Sans SC"/)
  await page.click('.drawer [data-role=translation] .font-current')
  await page.click('.drawer [data-role=lyrics] .font-current')
  await page.click('.drawer [data-role=lyrics] .font-list .font-item:has-text("跟随风格")')
})

await step('hand-set song and album languages', async () => {
  assert.ok(songId)
  await choose(page.locator('.drawer .song-lang-select'), 'zh-Hant')
  await page.waitForSelector('.toast:has-text("已将这首歌标记为繁體中文")')
  assert.equal(await stageLang(), 'zh-Hant')
  assert.match(await langRow(), /繁體中文 · 手动设定/)
  assert.match(await fontOf('.lumina .stage .ap-line'), /^Inter, "Noto Sans TC"/)
  const song = await page.evaluate(async (id) => (await fetch(`/api/songs/${encodeURIComponent(id)}`)).json(), songId)
  assert.equal(song.language, 'zh-Hant')
  assert.equal(song.languageSource, 'song')

  // the album's language applies once the song's mark is gone
  const res = await page.evaluate(
    async (id) => (await fetch(`/api/albums/${encodeURIComponent(id)}/meta`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"language":"ko"}' })).status,
    song.albumId,
  )
  assert.equal(res, 200)
  await choose(page.locator('.drawer .song-lang-select'), '')
  await page.waitForSelector('.toast:has-text("已改回自动识别")')
  await openDrawer() // the album is read again
  assert.equal(await stageLang(), 'ko')
  assert.match(await langRow(), /한국어 · 专辑设定/)
  await shot('album-language')

  // and the album editor shows it
  await page.goto(`${base}/album/${encodeURIComponent(song.albumId)}/edit`)
  await page.waitForSelector('[aria-label="歌曲语言"]')
  assert.match(await page.locator('[aria-label="歌曲语言"]').textContent(), /한국어/)
})

await finish()
