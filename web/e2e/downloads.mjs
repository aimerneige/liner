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
  await page.getByRole('button', { name: '下载到此设备' }).click()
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
