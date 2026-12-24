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
const fontFiles = []
page.on('request', (r) => {
  if (r.resourceType() === 'font' || /\.woff2?(\?|$)|fonts\.googleapis/.test(r.url())) fontFiles.push(r.url())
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
  await page.locator('.dock :is([title="设置 (S)"], [data-tip="设置 (S)"])').first().evaluate((el) => el.click())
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
  // fonts come from Liner, not from another site; the large ones are not there yet
  await page.evaluate(() => document.fonts.ready)
  assert.match(await page.locator('.drawer [data-role=lyrics] .font-missing').textContent(), /Noto Sans JP 还没有下载，暂用系统字体.*下载（[\d.]+ MB）/)
  assert.ok(!fontFiles.some((u) => u.includes('noto-sans-jp')), fontFiles.join('\n'))
  assert.deepEqual(fontFiles.filter((u) => !u.startsWith(base) && !u.startsWith('data:')), [])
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

  await choose(page.locator('.drawer .song-lang-select'), '')
  await page.waitForSelector('.toast:has-text("已改回自动识别")')
  assert.equal(await stageLang(), 'ja')
})

await step('album editor: the album and each song', async () => {
  const song = await page.evaluate(async (id) => (await fetch(`/api/songs/${encodeURIComponent(id)}`)).json(), songId)
  const album = await page.evaluate(async (id) => (await fetch(`/api/albums/${encodeURIComponent(id)}`)).json(), song.albumId)
  const other = album.discs.flatMap((d) => d.tracks).find((t) => t.id !== songId)
  await page.goto(`${base}/album/${encodeURIComponent(song.albumId)}/edit`)
  const albumSel = page.locator('#ed-langs [aria-label="整张专辑"]')
  const songSel = page.locator(`#ed-langs [aria-label="${song.title} 的语言"]`)
  await albumSel.waitFor()
  // all automatic to begin with
  assert.match(await albumSel.textContent(), /每首歌自动识别/)
  assert.match(await songSel.textContent(), /^自动/)

  await choose(albumSel, 'ko')
  await page.waitForSelector('#ed-langs [aria-label="整张专辑"]:has-text("한국어"):not([disabled])')
  assert.match(await songSel.textContent(), /跟随专辑 · 한국어/)
  // one song of its own
  await choose(songSel, 'ja')
  await page.waitForSelector(`#ed-langs [aria-label="${song.title} 的语言"]:has-text("日本語"):not([disabled])`)
  await page.locator('#ed-langs').scrollIntoViewIfNeeded()
  await shot('album-editor')
  const get = (id) => page.evaluate(async (i) => (await fetch(`/api/songs/${encodeURIComponent(i)}`)).json(), id)
  assert.deepEqual([(await get(songId)).language, (await get(songId)).languageSource], ['ja', 'song'])
  assert.deepEqual([(await get(other.id)).language, (await get(other.id)).languageSource], ['ko', 'album'])
  // the stage follows the album for the song left automatic
  await choose(songSel, '')
  await page.waitForSelector(`#ed-langs [aria-label="${song.title} 的语言"]:has-text("跟随专辑"):not([disabled])`)
  await openDrawer()
  assert.equal(await stageLang(), 'ko')
  assert.match(await langRow(), /한국어 · 专辑设定/)
  await shot('album-language')

  // back to automatic
  await page.goto(`${base}/album/${encodeURIComponent(song.albumId)}/edit`)
  await choose(albumSel, '')
  await page.waitForSelector('#ed-langs [aria-label="整张专辑"]:has-text("每首歌自动识别"):not([disabled])')
  assert.equal((await get(other.id)).language ?? '', '')
})

await finish()
