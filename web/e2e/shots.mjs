// Visual walkthrough: a screenshot of every page and of the main overlays, on
// a desktop and on a phone. Changes nothing on the server. The details of the
// cabinet, the Now Playing styles and the settings have their own scripts.
//   LINER_PASS=... node e2e/shots.mjs out/   (see lib.mjs)
import { base, login, mockLyrics, start } from './lib.mjs'

const { page, open, shot, step, finish } = await start()

await mockLyrics(page)
await page.goto(base)
await page.waitForSelector('.login-card')
await page.waitForTimeout(1200)
await shot('01-login')
await login(page)
await page.waitForTimeout(1200)
await shot('02-albums')

await step('album', async () => {
  await page.hover('.acard-art >> nth=0')
  await page.waitForTimeout(700)
  await shot('03-card-hover')
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.track')
  await page.waitForTimeout(1200)
  await shot('04-album')
})
await step('booklet', async () => {
  await page.click('.case-controls button:has-text("歌词本")')
  await page.waitForSelector('.bk')
  await page.waitForTimeout(900)
  await shot('05-booklet')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.bk', { state: 'detached' })
})
await step('inspect', async () => {
  await page.click('button:has-text("360° 实物检视")')
  await page.waitForTimeout(1800)
  await shot('06-inspect-360')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
})
await step('now-playing', async () => {
  await page.click('.track >> nth=0')
  await page.waitForFunction(() => window.__engine.audio.currentTime > 0.3)
  await shot('07-playing')
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage')
  await page.evaluate(() => window.__engine.seek(32))
  await page.waitForTimeout(2500)
  await shot('08-now-playing')
  await page.keyboard.press('l')
  await page.waitForSelector('.lp')
  await page.waitForTimeout(700)
  await shot('09-lyrics-panel')
  // no button of the panel may be narrower than its content
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll('.lp .btn')].filter((b) => b.scrollWidth > b.clientWidth || parseFloat(getComputedStyle(b).paddingLeft) < 8).map((b) => b.textContent),
  )
  if (cut.length) throw new Error('cut off in the lyrics panel: ' + cut.join(', '))
  await page.locator('.lp-actions .btn.primary').scrollIntoViewIfNeeded()
  await shot('09-lyrics-panel-end')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.lp', { state: 'detached' })
  await page.keyboard.press('p')
  await page.waitForSelector('.queue')
  await page.waitForTimeout(500)
  await shot('10-queue')
  await page.keyboard.press('Escape')
  await page.keyboard.press('s')
  await page.waitForTimeout(700)
  await shot('10-settings')
  await page.locator('.lumina .drawer-body').evaluate((e) => e.scrollTo(0, e.scrollHeight))
  await page.waitForTimeout(200)
  await shot('10-settings-end')
  await page.keyboard.press('Escape')
  await page.click('.dock-collapse')
  await page.waitForSelector('.np', { state: 'detached' })
})
await step('editor', async () => {
  await page.click('.album-actions button:has-text("编辑")')
  await page.waitForSelector('.editor')
  await page.waitForTimeout(900)
  await shot('11-editor')
})

const pages = [
  ['cabinet', '/cabinet', '.spine'],
  ['artists', '/artists', '.artist-card'],
  ['settings-account', '/settings/account', '.set-profile'],
  ['settings-interface', '/settings/interface', '.set-row'],
  ['settings-playback', '/settings/playback', '.set-row'],
  ...['server', 'online', 'lyrics', 'ai', 'collection'].map((s) => ['settings-' + s, '/settings/' + s, '.set-row']),
  ['settings-users', '/settings/users', '.set-user'],
]
for (const [name, path, ready] of pages)
  await step(name, async () => {
    await page.goto(base + path)
    await page.waitForSelector(ready)
    await page.waitForTimeout(900)
    await shot('12-' + name)
  })
await step('artist', async () => {
  await page.goto(base + '/artists')
  await page.click('.artist-card >> nth=0')
  await page.waitForSelector('.artist-hero')
  await page.waitForSelector('.acard')
  await page.waitForTimeout(900)
  await shot('13-artist')
})
await step('search', async () => {
  // the search is on the albums page; the old address leads there
  await page.goto(base + '/search')
  await page.waitForURL(base + '/')
  // any library: search for the name of its first album
  const name = await page.evaluate(() => fetch('/api/albums?type=alphabeticalByName&size=50').then((r) => r.json()).then((r) => r.albums[0].name))
  await page.fill('.library-search input', name)
  await page.waitForURL(/\?q=/)
  await page.waitForSelector('.song-row, .acard')
  await page.waitForTimeout(700)
  await shot('14-search')
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.waitForTimeout(900)
  await shot('20-phone-albums', phone)
  await phone.click('.acard-art >> nth=0')
  await phone.waitForSelector('.track')
  await phone.waitForTimeout(1200)
  await shot('21-phone-album', phone)
  for (const [name, path, ready] of pages) {
    await phone.goto(base + path)
    await phone.waitForSelector(ready)
    await phone.waitForTimeout(700)
    await shot('22-phone-' + name, phone)
  }
})

await finish()
