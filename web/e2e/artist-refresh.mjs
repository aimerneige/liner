// A fetched artist picture shows at once, without reloading the page, also
// when the picture before it could not be loaded. Deezer is faked in the
// browser, so this needs no internet and saves nothing.
//   LINER_PASS=... node e2e/artist-refresh.mjs out/   (see lib.mjs)
import { login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)

const { artists } = await page.evaluate(() => fetch('/api/artists').then((r) => r.json()))
const png = await page.screenshot({ clip: { x: 0, y: 0, width: 64, height: 64 } })
// what the artists have before fetching: nothing, or a picture that fails to
// load, such as Navidrome's under an address only the server can reach
let before
const patch = (a) => ({ ...a, imageSource: undefined, coverUrl: undefined, imageUrl: before })
await page.route(/\/api\/artists(\/[^/]+)?$/, async (r) => {
  const response = await r.fetch()
  const json = await response.json()
  if (json.artists) json.artists = json.artists.map(patch)
  if (json.artist) json.artist = patch(json.artist)
  await r.fulfill({ response, json })
})
await page.route('**/e2e-broken', (r) => r.fulfill({ contentType: 'text/plain', body: 'no picture' }))
await page.route(/\/api\/artists\/[^/]+\/image\/fetch$/, (r) =>
  r.fulfill({ status: 201, json: { imageUrl: '/api/assets/e2e-' + r.request().url().split('/').at(-3), imageSource: 'deezer' } }),
)
await page.route(/\/api\/assets\/e2e-/, (r) => r.fulfill({ contentType: 'image/png', body: png }))

/** every picture matching the selector is a fetched one and visible */
const shown = (sel) =>
  page.waitForFunction(
    (sel) => {
      const all = [...document.querySelectorAll(sel)]
      return all.length && all.every((c) => {
        const i = c.querySelector('img.in')
        return i && i.src.includes('/api/assets/e2e-') && i.naturalWidth
      })
    },
    sel,
    { timeout: 5000 },
  )

for (const [state, url] of [['none', undefined], ['broken', '/e2e-broken']]) {
  before = url
  await step(`artist-page-${state}`, async () => {
    await page.goto(new URL(`/artist/${artists[0].id}`, page.url()).href)
    await page.waitForSelector('.artist-tools')
    await page.waitForSelector('.artist-hero-pic .cover-fallback')
    await page.click('.artist-tools button:has-text("自动获取")')
    await shown('.artist-hero-pic')
  })
  await step(`artist-list-${state}`, async () => {
    await page.goto(new URL('/artists', page.url()).href)
    await page.waitForSelector('.artist-pic .cover-fallback')
    await page.waitForTimeout(800)
    await page.click('button:has-text("自动获取图片")')
    await shown('.artist-pic')
    await shot(`list-${state}`)
  })
}

await finish()
