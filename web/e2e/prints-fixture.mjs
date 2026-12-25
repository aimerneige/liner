// Generated sheets on the real case: every case type in every print style, with
// all API traffic intercepted. Run with node e2e/prints-fixture.mjs [screenshot-directory].
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'

const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
const only = process.env.ONLY
const styles = ['geometric', 'halftone', 'tape', 'rings', 'washi', 'glow'].filter((style) => !process.env.STYLES || process.env.STYLES.split(',').includes(style))
const names = ['夜明けの歌', 'Bluer Than Blue', '蓝色时刻', 'Last Summer in the House by the Lighthouse (2019 Remaster)', 'カタオモイ', 'Offshore', '花束を君に', 'A Long Way', 'Dawn', 'Epilogue', 'ninelie', 'Glass', 'Return', '残響散歌']
const tracks = (disc, count) => Array.from({ length: count }, (_, i) => ({ id: `t${disc}-${i}`, title: names[(i + disc) % names.length], duration: 180 + i * 7, track: i + 1, discNumber: disc, albumId: '' }))
const cases = [
  ['jewel', 'Parallel Lines', 'North Atlantic', '#365c78', [12]],
  ['slim', 'カタオモイ', 'Aimer', '#a4564a', [4]],
  ['fatbox', 'The Complete Recordings of a Very Long Winter', 'The Rain & Nina Blake Orchestra', '#7c4a2c', [14, 14, 18]],
  ['digipak', '春の庭', '島田 光', '#3e625a', [10]],
  ['sleeve', 'After Hours', 'June Garden', '#463c65', [8]],
]
const details = new Map()
for (const style of styles) {
  for (const [caseType, name, artist, color, counts] of cases) {
    const id = `${style}-${caseType}`
    const album = {
      id, name, artist, color, ink: '#f3eee0', year: 2019, genre: 'Ambient', duration: 2400, coverUrl: '/api/cover/' + caseType, canEdit: true,
      packaging: { caseType, artworkStyle: style, obiEnabled: caseType === 'jewel' || caseType === 'digipak' },
    }
    details.set(id, { ...album, original: album, notes: '', obiText: '', assets: [], booklet: [], extras: [], photos: [], discs: counts.map((count, i) => ({ no: i + 1, tracks: tracks(i + 1, count) })) })
  }
}
const cover = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#35618a"/><stop offset=".7" stop-color="#d98e5b"/></linearGradient><radialGradient id="r"><stop offset=".3" stop-color="#fff4dc"/><stop offset="1" stop-color="#ffe9c0" stop-opacity="0"/></radialGradient></defs>
  <rect width="600" height="600" fill="url(#s)"/><circle cx="390" cy="240" r="170" fill="url(#r)"/><path d="M0 400Q150 250 300 390T600 420V600H0Z" fill="#274256"/><ellipse cx="190" cy="480" rx="62" ry="150" fill="#0b1016"/><circle cx="190" cy="300" r="48" fill="#0b1016"/></svg>`

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const errors = []
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'reduce' })
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message))
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
  const path = new URL(route.request().url()).pathname
  if (path.startsWith('/api/cover/')) return route.fulfill({ contentType: 'image/svg+xml', body: cover })
  if (path.endsWith('/packaging') && route.request().method() === 'PUT') {
    const album = details.get(path.split('/')[3])
    album.packaging = route.request().postDataJSON()
    return route.fulfill({ json: { packaging: album.packaging } })
  }
  const json = path === '/api/auth/me' ? { username: 'test', isAdmin: true, canEdit: true, connected: true }
    : path === '/api/albums' ? { albums: [...details.values()], hasMore: false }
    : path.endsWith('/editions') ? { base: '', split: false, groups: [] }
    : path.startsWith('/api/albums/') ? details.get(decodeURIComponent(path.split('/')[3])) ?? {}
    : {}
  return route.fulfill({ json })
  })
  return page
}
/** the generated picture in a part of the case, as markup */
const svg = (page, mesh) => page.locator(`[data-mesh=jewelCase] [data-mesh=${mesh}]`).first().evaluate((el) => {
  const img = el.matches('img') ? el : el.querySelector('img')
  return img.decode().then(() => decodeURIComponent(img.src))
})

const page = await open()
try {
  // the first load waits for Vite to prepare the dependencies
  await page.goto(base + '/cabinet', { timeout: 60000, waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-spine]', { timeout: 60000 })
  const check = async (page, style) => {
    for (const [id, album] of details) {
      if (album.packaging.artworkStyle !== style || (only && !only.includes(album.packaging.caseType))) continue
      await page.goto(`${base}/cabinet?open=${id}`, { waitUntil: 'domcontentloaded' })
      // the track list comes with the album's details, the halftone picture once its cover is read
      await page.waitForFunction((style) => {
        const src = (mesh) => decodeURIComponent((document.querySelector(`[data-mesh=jewelCase] [data-mesh=${mesh}]`)?.querySelector('img') ?? document.querySelector(`[data-mesh=jewelCase] [data-mesh=${mesh}]`))?.src ?? '')
        return src('backInlay').includes('data-tracks=') && (style !== 'halftone' || src('insideFrontCover').includes('data-screen='))
      }, style)
      const back = await svg(page, 'backInlay')
      const total = album.discs.reduce((sum, d) => sum + d.tracks.length, 0)
      assert.ok(back.includes(`data-tracks="${total}"`), id + ': the back lists every track')
      assert.ok(!back.includes('>+ '), id + ': and leaves none out')
      assert.ok(!back.includes('textLength'), id + ': no squeezed type')
      for (const part of [back, await svg(page, 'insideFrontCover'), await svg(page, 'innerInlay'), await svg(page, 'discLabel')]) {
        assert.equal(part.match(/data-print="(\w+)"/)?.[1] ?? 'geometric', style, id + ': one style on every sheet')
      }
      if (out) {
        for (const label of ['背面', '打开']) {
          await page.click(`.cv-views button:has-text("${label}")`)
          await page.waitForTimeout(900)
          await page.screenshot({ path: `${out}/${id}-${label === '背面' ? 'back' : 'open'}.png` })
        }
      }
    }
  }
  await Promise.all(styles.map(async (style, i) => check(i ? await open() : page, style)))
  await page.goto(base + '/cabinet')
  await page.waitForSelector(`[data-spine=${styles.at(-1)}-jewel]`)
  if (out) {
    await page.waitForTimeout(1200)
    await page.screenshot({ path: out + '/shelf.png' })
  }
  for (const style of styles) assert.equal(await page.locator(`[data-spine^=${style}] .spine-set[data-print=${style}]`).count(), cases.length)
  // Remove sheets independently, then leave the disc unprinted.
  const id = styles[0] + '-jewel'
  const album = details.get(id)
  album.name = '蓝色时刻'
  await page.goto(base + '/album/' + id + '/edit')
  const change = async (sheet, name = '删除') => {
    const area = sheet === 'disc' ? '.ed-slot-foot' : `[data-sheet="${sheet}"] .ed-sheet-actions`
    const saved = page.waitForResponse((r) => r.url().endsWith('/packaging') && r.request().method() === 'PUT')
    await page.locator('#ed-art ' + area).getByRole('button', { name, exact: true }).click()
    await saved
  }
  await change('booklet')
  assert.equal(await page.locator('.jc-cover').count(), 0)
  assert.ok(await page.locator('.jc-insert').count())
  assert.equal(album.packaging.obiEnabled, true)
  assert.equal(await page.locator('.jc [data-print="cd-r"]').count(), 0)
  for (const part of ['obi', 'inlay', 'inlayInside', 'disc']) await change(part)
  assert.equal(album.packaging.blankPanels.length, 8)
  assert.deepEqual(album.packaging.blankDiscs, [1])
  assert.equal(album.packaging.blankCase, undefined)
  await page.reload()
  await page.waitForSelector('#ed-art [data-print="cd-r"]')
  assert.equal(await page.locator('.jc-cover').count(), 0)
  await page.goto(base + '/cabinet?open=' + id)
  const disc = page.locator('.jc [data-print="cd-r"]').first()
  await disc.waitFor()
  assert.ok(!(await disc.textContent()).includes(album.name))
  assert.ok(!(await disc.textContent()).includes(album.artist))
  assert.equal(await page.locator('.jc-cover, .jc-lid-in-paper, .jc-insert, .jc-tray-insert, .jc-spine-paper, .jc-spine-inside, .jc-obi, .jc-booklet-edge').count(), 0)
  assert.equal(await page.locator('[data-spine="' + id + '"] .spine-paper').count(), 0)
  const tray = page.locator('.jc .jc-tray').first()
  assert.equal(await tray.evaluate(el => getComputedStyle(el, '::after').content), 'none')
  assert.equal(await tray.locator('[data-mesh="discDataSide"]').count(), 1)
  if (out) {
    for (const [label, side] of [['正面', 'front'], ['背面', 'back'], ['打开', 'open']]) {
      await page.click(`.cv-views button:has-text("${label}")`)
      await page.waitForTimeout(900)
      await page.screenshot({ path: out + '/blank-' + side + '.png' })
    }
  }
  await page.goto(base + '/album/' + id + '/edit')
  await change('booklet', '重置')
  await change('disc', '重置')
  assert.equal(await page.locator('.jc [data-print="cd-r"]').count(), 0)
  assert.equal(await page.locator('.jc-insert').count(), 0)
  await page.waitForSelector('.jc-cover', { state: 'attached' })
  assert.equal(album.packaging.obiEnabled, false)
  assert.deepEqual(errors, [])
  console.log('ok')
} catch (e) {
  if (out) await page.screenshot({ path: out + '/failed.png' })
  console.error(errors)
  throw e
} finally {
  await browser.close()
  await server.close()
}
