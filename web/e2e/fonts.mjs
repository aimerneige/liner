// Lyric fonts beyond the built-in ones: a family from the server's font
// folder (e2e.sh puts Loma's four faces there), kept in IndexedDB after its
// first use, a font file added in the browser only, and one the server
// downloads (from a public mirror, so this needs the internet).
//   LINER_PASS=... node e2e/fonts.mjs out/   (see lib.mjs; the folder needs Loma*.otf)
import assert from 'node:assert/strict'
import { base, login, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
await login(page)

// same as customFonts.ts
const cssFamily = (key) => {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193)
  return 'liner-font-' + (h >>> 0).toString(36)
}
const fontRequests = []
page.on('response', (r) => /\/api\/fonts\/[0-9a-f]+$/.test(r.url()) && fontRequests.push([r.status(), r.headers()['content-type']]))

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
  await page.waitForSelector('.drawer .font-picker[data-role=lyrics]')
  // folded: only the chosen font shows
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-list').count(), 0)
  await page.click('.drawer [data-role=lyrics] .font-current')
  await page.waitForSelector('.drawer [data-role=lyrics] .font-list')
}
const current = () => page.locator('.drawer [data-role=lyrics] .font-current').textContent()
const lyricFont = () => page.evaluate(() => getComputedStyle(document.querySelector('.app')).getPropertyValue('--font').trim())
const loadedFaces = (family) =>
  page.evaluate((f) => [...document.fonts].filter((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded').length, family)
const kept = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('liner-fonts')
        req.onsuccess = () => {
          const k = req.result.transaction('server').objectStore('server').getAllKeys()
          k.onsuccess = () => resolve(k.result.length)
        }
      }),
  )

await step('list', async () => {
  const fonts = await page.evaluate(async () => (await (await fetch('/api/fonts')).json()).fonts)
  const loma = fonts.filter((f) => f.family === 'Loma')
  assert.equal(loma.length, 4, JSON.stringify(fonts))
  assert.deepEqual(loma.map((f) => [f.weight, f.italic]).sort(), [[400, false], [400, true], [700, false], [700, true]])
  assert.ok(loma.every((f) => f.lang === 'latin'), JSON.stringify(loma)) // Thai and Latin, no CJK
})

const SRV = cssFamily('srv:Loma')
await step('server font', async () => {
  await openDrawer()
  const item = page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("Loma")')
  await item.waitFor()
  assert.match(await item.textContent(), /4 个字重.*使用时下载/)
  assert.equal(await item.evaluate((el) => el.style.fontFamily), '', 'previewed before it was downloaded')
  // slow enough to watch the progress
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 24 * 1024, uploadThroughput: -1 })
  await item.click()
  await page.waitForSelector('.drawer [data-role=lyrics] .font-list .font-item.on .font-progress')
  assert.match(await page.locator('.drawer [data-role=lyrics] .font-list .font-item.on').textContent(), /下载中 \d+% · \d+ KB \/ \d+ KB/)
  assert.match(await current(), /下载中/)
  const pct = () => page.locator('.drawer [data-role=lyrics] .font-list .font-item.on .font-progress').getAttribute('aria-valuenow').then(Number)
  const first = await pct()
  await page.waitForFunction((p) => Number(document.querySelector('.drawer [data-role=lyrics] .font-item.on .font-progress')?.getAttribute('aria-valuenow') ?? 101) > p, first)
  await shot('downloading')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await page.waitForFunction(() => !document.querySelector('.drawer [data-role=lyrics] .font-progress'))
  assert.ok((await lyricFont()).startsWith(`"${SRV}"`), await lyricFont())
  assert.match(await current(), /Loma/)
  await page.waitForFunction((f) => [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded'), SRV)
  await page.waitForFunction(() => document.querySelector('.drawer [data-role=lyrics] .font-list .font-item.on')?.textContent.includes('已保存在本浏览器'))
  await page.waitForTimeout(1500) // every face the lyrics used is kept
  assert.ok((await kept()) >= 1)
  assert.equal(await kept(), await loadedFaces(SRV))
  assert.ok(fontRequests.length >= 1 && fontRequests.every(([s, t]) => (s === 200 || s === 304) && t === 'font/otf'), JSON.stringify(fontRequests))
  await shot('server-font')
})

await step('kept after reload', async () => {
  const before = fontRequests.length
  await openDrawer()
  assert.ok((await lyricFont()).startsWith(`"${SRV}"`))
  await page.waitForFunction((f) => [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded'), SRV)
  // the kept face comes from IndexedDB, not the server
  const used = await kept()
  assert.ok((await loadedFaces(SRV)) >= used)
  assert.equal(fontRequests.length - before, 0, 'downloaded again')
  // a kept font is previewed in the list
  assert.match(await page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("Loma")').evaluate((el) => el.style.fontFamily), new RegExp(SRV))
})

await step('browser font', async () => {
  await page.setInputFiles('[data-role=lyrics] input[type=file]', ['/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf', 'e2e/fonts.mjs'])
  await page.waitForSelector('.toast:has-text("已添加字体")')
  await page.waitForSelector('.toast:has-text("fonts.mjs")')
  const item = page.locator('.drawer [data-role=lyrics] .font-row .font-item:has-text("IPAGothic")')
  await item.waitFor()
  assert.match(await item.textContent(), /IPAゴシック · IPAGothic/)
  assert.ok(await item.evaluate((el) => el.classList.contains('on')))
  const LOCAL = cssFamily('local:IPAGothic')
  assert.ok((await lyricFont()).startsWith(`"${LOCAL}"`), await lyricFont())
  await page.waitForFunction((f) => [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded'), LOCAL)
  await page.locator('.drawer-body').evaluate((el) => el.scrollTo(0, el.querySelector('.font-row').offsetTop - 200))
  await shot('browser-font')

  // filed by language: IPAGothic under Japanese, Loma under Latin
  const tabs = await page.locator('.drawer [data-role=lyrics] .font-tab').allTextContents()
  assert.deepEqual(tabs, ['全部', '简体中文', '繁體中文', '日本語', '西文', '米哈游'])
  await page.click('.drawer [data-role=lyrics] .font-tab:has-text("日本語")')
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-row .font-item:has-text("IPAGothic")').count(), 1)
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-item:has-text("Loma")').count(), 0)
  assert.ok((await page.locator('.drawer [data-role=lyrics] .font-item:has-text("Shippori Mincho")').count()) === 1)
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-item:has-text("Playfair")').count(), 0)
  await page.locator('.drawer [data-role=lyrics] .font-tabs').scrollIntoViewIfNeeded()
  await shot('lang-ja')
  await page.click('.drawer [data-role=lyrics] .font-tab:has-text("西文")')
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-item:has-text("Loma")').count(), 1)
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-row .font-item').count(), 0)
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-item:has-text("Playfair")').count(), 1)
  await page.click('.drawer [data-role=lyrics] .font-tab:has-text("全部")')

  await openDrawer() // still there after a reload
  assert.ok((await lyricFont()).startsWith(`"${LOCAL}"`))
  assert.match(await current(), /IPAゴシック/)
  await page.click('.drawer [data-role=lyrics] .font-current')
  await page.waitForTimeout(400)
  await shot('folded')
  await page.click('.drawer [data-role=lyrics] .font-current')
  await page.click('.drawer [data-role=lyrics] .font-row .font-remove')
  await page.waitForFunction(() => !document.querySelector('.drawer [data-role=lyrics] .font-row'))
  assert.ok(await page.locator('.drawer [data-role=lyrics] .font-list .font-item.on').first().evaluate((el) => el.textContent.includes('跟随风格')))
  assert.ok(!(await lyricFont()).includes('liner-font-'))
})

await step('font downloaded to the server', async () => {
  const files = []
  page.on('response', (r) => /\/api\/webfonts\/files\/|jsdelivr|unpkg|npmmirror/.test(r.url()) && files.push([r.status(), r.url()]))
  const item = page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("DotGothic16")')
  assert.match(await item.textContent(), /未下载 · [\d.]+ (KB|MB)/)
  await item.click()
  const missing = page.locator('.drawer [data-role=lyrics] .font-missing')
  assert.match(await missing.textContent(), /DotGothic16/)
  assert.ok(!files.length, 'fetched before it was asked for')
  await shot('not-downloaded')
  await missing.locator('button').click()
  // the lyrics change over without a reload
  await page.waitForFunction(() => [...document.fonts].some((x) => x.family.replace(/"/g, '') === 'DotGothic16' && x.status === 'loaded'), null, { timeout: 90000 })
  assert.doesNotMatch(await item.textContent(), /未下载/)
  assert.ok(files.some(([, u]) => u.endsWith('.woff2')) && files.every(([s, u]) => s === 200 && u.startsWith(base)), JSON.stringify(files))
  await shot('downloaded')

  // the settings list it, and remove it for everyone
  await page.goto(base + '/settings/lyrics')
  const group = page.locator('.set-group:has(h3:text-is("歌词字体"))')
  await group.locator('.ui-disclosure-head').click()
  assert.match(await group.textContent(), /已下载 1 \/ 32 款/)
  await group.scrollIntoViewIfNeeded()
  await shot('settings')
  await group.locator('li:has-text("DotGothic16") button:has-text("删除")').click()
  await group.locator('li:has-text("DotGothic16") button:has-text("下载")').waitFor()
  assert.match(await group.textContent(), /已下载 0 \/ 32 款/)
  await openDrawer()

  // a package that is not Fontsource's: one sheet, the files under fonts/
  const fangsong = page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("朱雀仿宋")')
  assert.match(await fangsong.textContent(), /未下载 · [\d.]+ MB/)
  await fangsong.click()
  await page.locator('.drawer [data-role=lyrics] .font-missing button').click()
  await page.waitForFunction(() => [...document.fonts].some((x) => x.family.replace(/"/g, '') === 'Zhuque Fangsong' && x.status === 'loaded'), null, { timeout: 120000 })
  assert.ok(files.some(([st, u]) => st === 200 && /\/zhuque-fangsong@[\d.]+\/fonts\/ZhuqueFangsong-400-[0-9A-F]+\.woff2$/.test(u)), JSON.stringify(files.slice(-5)))
  assert.ok(files.every(([st, u]) => st === 200 && u.startsWith(base)), JSON.stringify(files.filter(([st, u]) => st !== 200 || !u.startsWith(base))))
  assert.doesNotMatch(await fangsong.textContent(), /未下载/)
  await shot('other-layout')
  await page.click('.drawer [data-role=lyrics] .font-list .font-item:has-text("跟随风格")')
})

await step('hoyoverse scripts', async () => {
  const tabs = () => page.locator('.drawer [data-role=lyrics] .font-tab').allTextContents()
  assert.equal((await tabs()).at(-1), '米哈游')
  const woff = []
  page.on('response', (r) => r.url().includes('/fonts/hoyo/') && woff.push([r.status(), r.url().split('/').pop()]))
  await page.click('.drawer [data-role=lyrics] .font-tab:has-text("米哈游")')
  // only the HoYoverse fonts, with their source linked
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("光の歌"):not(:has-text("跟随风格"))').count(), 0)
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-add').count(), 0)
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("Lumina Lyrics")').count(), 12)
  assert.equal(await page.locator('.drawer a.font-link').getAttribute('href'), 'https://github.com/SpeedyOrc-C/HoYo-Glyphs')
  await page.click('.drawer [data-role=lyrics] .font-item:has-text("稻妻文字")')
  assert.ok((await lyricFont()).startsWith('"Liner HoYo Inazuma Brush", "Inter"'), await lyricFont())
  // the romanization line is Latin, so the face loads
  await page.waitForFunction(() => [...document.fonts].some((x) => x.family.replace(/"/g, '') === 'Liner HoYo Inazuma Brush' && x.status === 'loaded'))
  assert.ok(woff.some(([st, f]) => st === 200 && f === 'InazumaBrush-Regular.woff2'), JSON.stringify(woff))
  await page.locator('.drawer [data-role=lyrics] .font-tabs').scrollIntoViewIfNeeded()
  await shot('hoyo')

  // the global setting hides the entry; the font in use stays
  await page.goto(base + '/settings/playback')
  const sw = page.locator('[role=switch][aria-label="米哈游架空文字字体"]')
  assert.equal(await sw.getAttribute('aria-checked'), 'true')
  await sw.click()
  assert.equal(await sw.getAttribute('aria-checked'), 'false')
  await shot('hoyo-setting')
  await openDrawer()
  assert.ok(!(await tabs()).includes('米哈游'))
  assert.equal(await page.locator('.drawer [data-role=lyrics] .font-item:has-text("Lumina Lyrics")').count(), 1) // the chosen one, folded at the top
  assert.ok((await lyricFont()).startsWith('"Liner HoYo Inazuma Brush"'))
  await page.click('.drawer [data-role=lyrics] .font-list .font-item:has-text("跟随风格")')
})

await step('cleared cache', async () => {
  await page.click('.drawer [data-role=lyrics] .font-link:has-text("清除保存的服务器字体")')
  await page.waitForTimeout(300)
  assert.equal(await kept(), 0)
  assert.match(await page.locator('.drawer [data-role=lyrics] .font-list .font-item:has-text("Loma")').textContent(), /使用时下载/)
})

await finish()
