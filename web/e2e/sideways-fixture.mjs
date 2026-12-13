// Self-contained check of an album whose cover is printed sideways: upright
// everywhere except in the cabinet, and the case can be rolled in 360° view.
// All API traffic is intercepted. Run with node e2e/sideways-fixture.mjs [screenshot-directory].
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'

const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })

// The stored picture is turned 90° counterclockwise: its top edge (red) is on the left.
const art = (turn) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><g transform="rotate(${turn - 90} 250 250)"><rect width="500" height="500" fill="#26344b"/><rect width="500" height="90" fill="#d8402f"/><text x="250" y="320" font-size="150" text-anchor="middle" fill="#fff">TOP</text></g></svg>`

const packaging = { caseType: 'jewel', artworkPalette: 'ocean', coverRotation: 90 }
const cover = () => {
  const deg = packaging.coverRotation ?? 0
  return deg ? { coverUrl: `/api/cover/s?rotate=${deg}`, caseCoverUrl: '/api/cover/s' } : { coverUrl: '/api/cover/s' }
}
const album = () => ({ id: 's', name: 'Sideways', artist: 'A', songCount: 1, duration: 200, starred: false, packaging, ...cover() })
const detail = () => ({
  ...album(), original: { name: 'Sideways', artist: 'A' }, canEdit: true, notes: '', obiText: '', assets: [], booklet: [],
  discs: [{ no: 1, tracks: [{ id: 't', title: 'T', album: 'Sideways', albumId: 's', artist: 'A', track: 1, discNumber: 1, duration: 200, coverUrl: cover().coverUrl }] }],
})

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
  const url = new URL(route.request().url())
  if (url.pathname.startsWith('/api/cover/')) {
    return route.fulfill({ contentType: 'image/svg+xml', body: art(Number(url.searchParams.get('rotate') ?? 0)) })
  }
  if (url.pathname.endsWith('/packaging')) {
    const next = route.request().postDataJSON()
    for (const k of Object.keys(packaging)) delete packaging[k]
    Object.assign(packaging, next)
    return route.fulfill({ json: { packaging } })
  }
  const json = url.pathname === '/api/auth/me' ? { username: 'test', isAdmin: true, canEdit: true, connected: true }
    : url.pathname === '/api/albums' ? { albums: [album()], hasMore: false }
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
  assert.match(await src('.ci .jc-cover img'), /rotate=90/)
  await page.click('.ci-angles button >> nth=1')
  await page.waitForTimeout(900)
  assert.equal(await redSide('.ci .jc-lid-front'), 'top', '360° from the album page is upright')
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
  assert.doesNotMatch(await src('.cab-lens img'), /rotate/)
  await page.click('.spine')
  await page.waitForSelector('.cv')
  await page.waitForTimeout(2600)
  await page.click('.cv-views button >> nth=0')
  await page.waitForTimeout(1300)
  assert.doesNotMatch(await src('.cv .jc-cover img'), /rotate/)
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
  await page.waitForSelector('.ed-slot-turn')
  await page.waitForTimeout(700)
  await page.locator('.ed-slot-turn').scrollIntoViewIfNeeded()
  await shot('editor')
  await page.click('[aria-label="封面逆时针旋转 90°"]')
  await page.waitForFunction(() => !document.querySelector('.ed-sheet-panel[data-panel=cover] img').src.includes('rotate'))
  assert.equal(packaging.coverRotation, undefined)
  await page.click('[aria-label="封面顺时针旋转 90°"]')
  await page.waitForFunction(() => document.querySelector('.ed-sheet-panel[data-panel=cover] img').src.includes('rotate=90'))
  assert.equal(packaging.coverRotation, 90)
  assert.equal(packaging.artworkPalette, 'ocean')
  assert.deepEqual(errors, [])
  console.log('sideways fixture ok')
} catch (e) {
  await shot('failure')
  throw e
} finally {
  await browser.close()
  await server.close()
}
