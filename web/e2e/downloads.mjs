// Songs at a lower bit rate, and albums downloaded to the browser: played,
// sought in and looked at without a connection, plays reported afterwards.
import { expect } from '@playwright/test'
import { base, choose, confirmYes, login, start } from './lib.mjs'

const { page, errors, step, shot, finish } = await start({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'allow' })
page.setDefaultTimeout(15000)
await login(page)
await page.waitForFunction(() => navigator.serviceWorker.controller)
const { albums } = await (await page.request.get(base + '/api/albums?type=alphabeticalByName&size=500')).json()
const details = await Promise.all(albums.slice(0, 40).map(async (a) => (await page.request.get(`${base}/api/albums/${a.id}`)).json()))
const best = (d) => Math.max(...d.discs.flatMap((x) => x.tracks).map((s) => s.bitRate ?? 0))
const album = details.sort((a, b) => best(b) - best(a))[0]
const tracks = album.discs.flatMap((d) => d.tracks)
const at = tracks.findIndex((s) => s.bitRate === best(album))
console.log(album.name, tracks.length, 'songs', best(album), 'kbps')
const src = () => page.evaluate(() => window.__engine.audio.getAttribute('src'))
const sounds = () => page.waitForFunction(() => window.__engine.audio.currentTime > 0.3)
const play = async (i) => {
  await page.locator('.track').nth(i).click()
  await page.waitForFunction((id) => JSON.parse(localStorage.getItem('liner.player') ?? '{}').queue?.some((s) => s.id === id), tracks[i].id)
}
const middle = async () => {
  await page.evaluate(() => window.__engine.seek(window.__engine.audio.duration / 2))
  await page.waitForFunction(() => window.__engine.audio.currentTime > window.__engine.audio.duration / 2 + 0.3)
}
/** what Navidrome has counted */
const nd = async () => {
  const q = new URLSearchParams({ u: process.env.ND_USER, p: process.env.ND_PASS, v: '1.16.1', c: 'e2e', f: 'json', id: tracks[at].id })
  const { song } = (await (await fetch(`${process.env.ND_URL}/rest/getSong?${q}`)).json())['subsonic-response']
  return { count: song.playCount ?? 0, played: Date.parse(song.played ?? 0) }
}

await step('quality', async () => {
  await page.goto(`${base}/settings/playback`)
  await choose(page.getByRole('button', { name: '播放音质' }).or(page.getByRole('combobox', { name: '播放音质' })), '128')
  await page.getByText('下载音质').first().scrollIntoViewIfNeeded()
  await shot('settings')
  // headless Chromium on Linux may or may not name the network
  const always = page.getByRole('button', { name: '始终' })
  if (await always.count()) await always.click()
  // the test library is of low quality already: pretend it were not
  await page.evaluate((s) => localStorage.setItem('liner.player', JSON.stringify({ queue: [{ ...s, bitRate: 1000 }], index: 0, volume: 1, repeat: 'off' })), tracks[at])
  await page.goto(`${base}/album/${album.id}`)
  await page.locator('.chain-badge').waitFor()
  await page.keyboard.press('Space')
  await sounds()
  expect(await src()).toBe(`/api/stream/${tracks[at].id}?format=mp3&maxBitRate=128`)
  await middle()
  await page.locator('.chain-badge').click()
  await expect(page.locator('.chain-panel')).toContainText('MP3 128 kbps')
  await shot('chain')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__engine.audio.pause())
})

await step('download', async () => {
  // on a phone, and slowly: the menu closes, and the page shows how far it is
  await page.setViewportSize({ width: 390, height: 844 })
  const cdp = await page.context().newCDPSession(page)
  const speed = (n) => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: n, uploadThroughput: -1 })
  await speed(300_000)
  await page.getByRole('button', { name: '更多操作', exact: true }).click()
  await page.getByRole('button', { name: '下载到此设备' }).click()
  const running = page.locator('.album-actions .dl-running')
  await expect(running).toContainText('正在下载')
  await expect(page.locator('.mobile-sheet')).toHaveCount(0)
  const filled = () => page.evaluate(() => parseFloat(document.querySelector('.album-actions .dl-bar')?.style.scale ?? '0'))
  // within a song, not only after each
  await expect.poll(async () => { const n = (await filled()) * tracks.length; return n % 1 > 0.05 && n % 1 < 0.95 }, { intervals: [100] }).toBe(true)
  await shot('downloading')
  await speed(-1)
  await page.setViewportSize({ width: 1280, height: 860 })
  await expect(page.getByRole('button', { name: '从此设备删除' })).toBeVisible({ timeout: 60000 })
  await shot('downloaded')
  const kept = await page.evaluate(
    () =>
      new Promise((done) => {
        indexedDB.open('liner-downloads').onsuccess = (e) => {
          e.target.result.transaction('files').objectStore('files').getAll().onsuccess = (r) => done(r.target.result.map((f) => [f.kind, f.blob.size, f.from]))
        }
      }),
  )
  expect(kept.filter(([kind]) => kind === 'song')).toHaveLength(tracks.length)
  expect(kept.some(([kind]) => kind === 'image')).toBe(true)
  expect(kept.every(([, size, from]) => size > 0 && !from.includes('maxBitRate'))).toBe(true) // the quality of downloads is another setting
})

await step('parts', async () => {
  // the styles of lyrics that were never opened are here too
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { parts } = JSON.parse(/const BUILD = (.*)/.exec(await (await fetch('/sw.js')).text())[1])
        const kept = new Set((await (await caches.open('liner-client')).keys()).map((r) => new URL(r.url).pathname))
        return parts.filter((p) => /\.(js|css)$/.test(p) && !kept.has(p))
      }),
    )
    .toEqual([])
})

await step('lost', async () => {
  // the connection goes while Liner is open: nothing on the page is taken away
  const bar = page.locator('.offline-bar')
  await page.goto(`${base}/settings/playback`)
  await page.getByText('下载音质').first().waitFor()
  await page.context().setOffline(true)
  await expect(bar).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/settings/playback')
  await shot('lost')
  await bar.getByRole('link', { name: '已下载的专辑' }).click()
  await page.locator('.kept-album').click()
  await play(at)
  await sounds()
  expect(await src()).toMatch(/^blob:/)
  await shot('lost-album')
  await page.evaluate(() => window.__engine.audio.pause())
  await page.context().setOffline(false)
  await expect(bar).toBeHidden({ timeout: 15000 })
  await expect(page.locator('.sidebar .side-settings')).toBeVisible()

  // further down a page the bar is out of sight
  await page.goto(base)
  await page.locator('.acard-play').first().waitFor()
  await page.setViewportSize({ width: 390, height: 500 })
  await expect.poll(() => page.evaluate(() => (document.getElementById('main-scroll').scrollTop = 300))).toBe(300)
  await page.waitForFunction(() => document.getElementById('main-scroll').scrollTop > 0)
  await page.context().setOffline(true)
  await page.locator('.toast', { hasText: '无法连接到 Liner' }).waitFor()
  await shot('lost-mobile')
  await page.locator('.toast').getByRole('button', { name: '已下载的专辑' }).click()
  await expect(page.locator('.kept-album')).toBeVisible()
  await page.context().setOffline(false)
  await expect(bar).toBeHidden({ timeout: 15000 })
  await page.setViewportSize({ width: 1280, height: 860 })
})

await step('offline', async () => {
  const before = await nd()
  await page.context().setOffline(true)
  await page.goto(base)
  await expect(page.locator('.offline-bar')).toBeVisible()
  await expect(page.locator('.wish-list > li')).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.wish-cover img')].every((i) => i.naturalWidth > 0))).toBe(true)
  await shot('offline')
  await page.locator('.kept-album').click()
  await expect(page.locator('.offline-bar')).toBeVisible()
  await play(at)
  await sounds()
  expect(await src()).toMatch(/^blob:/)
  await middle()
  await shot('offline-album')
  await page.evaluate(() => (window.__engine.audio.playbackRate = 5)) // half of it has to be heard
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('liner.history.counts') ?? '[]').length > 0, null, { timeout: 60000 })
  await page.evaluate(() => window.__engine.audio.pause())
  const [{ at: when }] = await page.evaluate(() => JSON.parse(localStorage.getItem('liner.history.counts')))
  expect((await nd()).count).toBe(before.count)

  await page.context().setOffline(false)
  await expect(page.locator('.offline-bar')).toBeHidden({ timeout: 15000 })
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('liner.history.counts') ?? '[]').length === 0)
  await expect.poll(async () => (await nd()).count).toBe(before.count + 1)
  expect(Math.abs((await nd()).played - when)).toBeLessThan(2000) // when it was played, not when it was told
})

await step('kept', async () => {
  await page.reload()
  await play(at)
  await sounds()
  expect(await src()).toMatch(/^blob:/) // also with a connection
  await page.evaluate(() => window.__engine.audio.pause())
  await page.goto(`${base}/downloads`)
  await page.locator('.wish-tools .icon-btn').click()
  await confirmYes(page)
  await expect(page.locator('.wish-list > li')).toHaveCount(0)
  const left = await page.evaluate(
    () =>
      new Promise((done) => {
        indexedDB.open('liner-downloads').onsuccess = (e) => {
          e.target.result.transaction('files').objectStore('files').count().onsuccess = (r) => done(r.target.result)
        }
      }),
  )
  expect(left).toBe(0)
})
errors.splice(0, errors.length, ...errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket/.test(e)))
await finish()
