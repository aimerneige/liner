// Self-contained check of an album whose booklet front is printed sideways: the
// album cover is a picture of its own and stays upright, every case shows the
// printed front, and the case can be rolled in 360° view to read it.
// All API traffic is intercepted. Run with node e2e/sideways-fixture.mjs [screenshot-directory].
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'

const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })

// The printed front is turned 90° counterclockwise: its top edge (red) is on the left.
const art = (turn) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><g transform="rotate(${turn - 90} 250 250)"><rect width="500" height="500" fill="#26344b"/><rect width="500" height="90" fill="#d8402f"/><text x="250" y="320" font-size="150" text-anchor="middle" fill="#fff">TOP</text></g></svg>`

const packaging = { caseType: 'jewel', artworkPalette: 'ocean' }
const front = '/api/assets/9'
const album = () => ({ id: 's', name: 'Sideways', artist: 'A', songCount: 1, duration: 200, starred: false, packaging, coverUrl: '/api/cover/s', caseCoverUrl: front })
const detail = () => ({
  ...album(), original: { name: 'Sideways', artist: 'A' }, canEdit: true, notes: '', obiText: '', booklet: [], photos: [], extras: [],
  assets: [{ id: 9, kind: 'front', url: front, width: 500, height: 500 }],
  discs: [{ no: 1, tracks: [{ id: 't', title: 'T', album: 'Sideways', albumId: 's', artist: 'A', track: 1, discNumber: 1, duration: 200, coverUrl: '/api/cover/s' }] }],
})

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
page.setDefaultTimeout(12000)
const errors = []
const logged = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('pageerror', (e) => logged.push(e.stack))
page.on('console', (m) => m.type() === 'error' && logged.push(m.text()))
await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
  const url = new URL(route.request().url())
  if (url.pathname.startsWith('/api/cover/')) return route.fulfill({ contentType: 'image/svg+xml', body: art(90) })
  if (url.pathname === front) return route.fulfill({ contentType: 'image/svg+xml', body: art(0) })
  if (url.pathname.endsWith('/packaging')) {
    const next = route.request().postDataJSON()
    for (const k of Object.keys(packaging)) delete packaging[k]
    Object.assign(packaging, next)
    return route.fulfill({ json: { packaging } })
  }
  const json = url.pathname === '/api/auth/me' ? { username: 'test', isAdmin: true, canEdit: true, connected: true }
    : url.pathname === '/api/albums' ? { albums: [album()], hasMore: false }
    : url.pathname.endsWith('/editions') ? { base: '', split: false, groups: [] }
    : url.pathname === '/api/albums/s' ? detail()
    : {}
  return route.fulfill({ json })
})
const shot = async (name) => {
  if (out) await page.screenshot({ path: `${out}/${name}.png` })
}
/** which side of the element on screen the cover's red top edge is on */
const redSide = async (selector) => {
  const png = await page.locator(selector).first().screenshot()
  return page.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')
    ctx.drawImage(img, 0, 0)
    const red = (x, y) => {
      const [r, g, b] = ctx.getImageData(img.width * x, img.height * y, 1, 1).data
      return r > 120 && r > 1.6 * g && r > 1.6 * b
    }
    const sides = { top: [0.5, 0.12], right: [0.88, 0.5], bottom: [0.5, 0.88], left: [0.12, 0.5] }
    return Object.keys(sides).filter((k) => red(...sides[k])).join()
  }, png.toString('base64'))
}
const src = (selector) => page.locator(selector).first().getAttribute('src')

try {
  await page.goto(base)
  await page.waitForSelector('.acard img.in')
  await page.waitForTimeout(700)
  assert.equal(await redSide('.acard-cover'), 'top', 'the album wall shows the cover upright')
  await shot('wall')

  await page.goto(base + 'album/s')
  await page.waitForSelector('.acard-cover img.in')
  await page.waitForTimeout(700)
  assert.equal(await redSide('.acard-cover'), 'top', 'the album page shows the cover upright')
  await page.click('.case-controls button >> nth=0')
  await page.waitForSelector('.ci .jc-cover img')
  assert.match(await src('.ci .jc-cover img'), /\/api\/assets\/9/)
  await page.click('.ci-angles button >> nth=1')
  await page.waitForTimeout(900)
  assert.equal(await redSide('.ci .jc-lid-front'), 'left', '360° from the album page shows the front as printed')
  await page.keyboard.press('e')
  await page.waitForTimeout(900)
  assert.equal(await redSide('.ci .jc-lid-front'), 'top', 'E rolls clockwise')
  await page.keyboard.press('q')
  await page.waitForTimeout(900)
  assert.equal(await redSide('.ci .jc-lid-front'), 'left', 'Q rolls counterclockwise')
  // the open case, rolled, must stay between the header and the dock
  await page.keyboard.press('o')
  await page.waitForTimeout(1800)
  await shot('inspector-open-rolled')
  const wrap = await page.locator('.ci-stage-wrap').boundingBox()
  for (const part of ['.ci .jc-rear', '.ci .jc-lid-in']) {
    const b = await page.locator(part).boundingBox()
    assert.ok(b.y > wrap.y - 2 && b.y + b.height < wrap.y + wrap.height + 2, part + ' leaves the stage')
  }
  // edge presets name a side, so they undo the roll
  await page.click('.ci-angles button >> nth=2')
  await page.waitForTimeout(900)
  const spine = await page.locator('.ci .jc-left').boundingBox()
  assert.ok(spine.height > spine.width * 3, 'the spine stands upright')
  await page.keyboard.press('Escape')

  await page.goto(base + 'cabinet')
  await page.hover('.spine')
  await page.waitForSelector('.cab-lens img')
  assert.match(await src('.cab-lens img'), /\/api\/assets\/9/)
  await page.click('.spine')
  await page.waitForSelector('.cv')
  await page.waitForTimeout(2600)
  await page.click('.cv-views button >> nth=0')
  await page.waitForTimeout(1300)
  assert.match(await src('.cv .jc-cover img'), /\/api\/assets\/9/)
  assert.equal(await redSide('.cv .jc-lid-front'), 'left', 'the cabinet keeps the printed orientation')
  await shot('cabinet-front')
  await page.click('.cv-views button >> nth=3')
  await page.click('.cv-orbit-bar button[aria-label="顺时针旋转 90°"]')
  await page.waitForTimeout(900)
  assert.equal(await redSide('.cv .jc-lid-front'), 'top', 'one clockwise turn makes it readable')
  await shot('cabinet-rolled')
  // dragging keeps the roll
  const s = await page.locator('.cv .jc-stage').boundingBox()
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
  await page.mouse.down()
  await page.mouse.move(s.x + s.width / 2 + 40, s.y + s.height / 2, { steps: 8 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(400)
  assert.equal(await redSide('.cv .jc-lid-front'), 'top', 'dragging keeps the roll')
  // it also turns while the turntable is spinning
  await page.click('.cv-orbit-bar button:has-text("自动旋转")')
  await page.keyboard.press('e')
  await page.waitForTimeout(700)
  const z = await page.locator('.cv .jc').evaluate((el) => el.style.transform.match(/rotateZ\((-?[\d.]+)deg\)/)?.[1])
  assert.ok(Math.abs(Number(z) - 180) < 4, 'rolled to 180° while spinning, got ' + z)
  // a preset view stands the case up again
  await page.click('.cv-views button >> nth=0')
  await page.waitForTimeout(1600)
  assert.equal(await redSide('.cv .jc-lid-front'), 'left')
  await page.keyboard.press('Escape')

  await page.goto(base + 'album/s/edit')
  await page.waitForSelector('.ed-sheet[data-sheet=cover] img')
  await page.waitForTimeout(700)
  await page.locator('.ed-sheet[data-sheet=cover]').scrollIntoViewIfNeeded()
  await shot('editor')
  // the album cover and the printed front are edited apart, and nothing turns them
  assert.match(await src('.ed-sheet[data-sheet=cover] img'), /\/api\/cover\/s/)
  assert.match(await src('.ed-sheet[data-sheet=booklet] .ed-sheet-panel[data-panel=front] img'), /\/api\/assets\/9/)
  assert.equal(await redSide('.ed-sheet[data-sheet=cover] .ed-sheet-art'), 'top')
  assert.equal(await page.locator('.ed-slot-turn').count(), 0)
  assert.equal(await page.locator('.ed-sheet[data-sheet=inlayInside] .ed-sheet-panel').count(), 3, 'the inside of the back insert has its spines')
  assert.deepEqual(errors, [])
  console.log('sideways fixture ok')
} catch (e) {
  console.error('page errors:', errors, 'console errors:', logged)
  await shot('failure')
  throw e
} finally {
  await browser.close()
  await server.close()
}
