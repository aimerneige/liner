// The MusicBrainz release of an album and its scans (needs internet): find it,
// take over details, import scans through the cutters, show the credits, unlink.
// Needs scripts/gen-test-library.py's library. Changes an album: not for a Liner in use.
//   LINER_PASS=... node e2e/release.mjs out/   (see lib.mjs)
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)

const check = (ok, what) => {
  if (!ok) throw new Error(what)
}
const id = await page.evaluate(() => fetch('/api/albums?size=500').then((r) => r.json()).then((r) => r.albums.find((a) => a.name === 'only my railgun').id))
const album = () => page.evaluate((id) => fetch('/api/albums/' + id).then((r) => r.json()), id)
const scanRequests = []
page.on('request', (r) => /\/api\/releases\/[^/]+\/scans/.test(r.url()) && scanRequests.push(r.url()))
const card = page.locator('#ed-release')

await step('find', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await card.locator('button:has-text("查找发行版本")').click()
  await page.waitForSelector('.rel-row', { timeout: 60000 })
  const anew = (path) => page.waitForResponse((r) => r.url().includes(path) && r.url().includes('refetch=1'), { timeout: 60000 })
  const again = anew('/release/candidates')
  await page.click('.pick-modal [aria-label="重新获取"]')
  check((await again).ok(), 'candidates not fetched anew')
  await page.waitForSelector('.pick-modal [aria-label="重新获取"]:not([disabled])')
  await shot('r1-candidates')
  await page.fill('.pick-search input', 'GNCA-0151')
  await page.click('.pick-search button')
  const row = page.locator('.rel-row:has-text("GNCA-0151")').first()
  await row.waitFor({ timeout: 60000 })
  await row.click()
  const load = card.locator('button:has-text("获取扫描图")')
  await load.waitFor({ timeout: 60000 })
  check((await album()).releaseId, 'release not saved')
  await page.waitForTimeout(1000)
  check(!scanRequests.length, 'scans asked for unasked: ' + scanRequests[0])
  await shot('r2-linked')
  const release = anew('/release?')
  await card.locator('.rel-head button:has-text("重新获取")').click()
  check((await release).ok(), 'release not fetched anew')
  await page.waitForSelector('text=已获取最新数据')
  await load.click()
  await card.locator('.rel-scan').first().waitFor({ timeout: 60000 })
  await page.waitForFunction(() => [...document.querySelectorAll('.rel-scan img')].slice(0, 4).every((i) => i.complete && i.naturalWidth), undefined, { timeout: 60000 })
  await card.scrollIntoViewIfNeeded()
  await shot('r2-release')
  const scans = anew('/scans?')
  await card.locator('.rel-part button:has-text("重新获取")').click()
  check((await scans).ok(), 'scans not listed anew')
  await card.locator('.rel-scan').first().waitFor()
})

await step('details', async () => {
  // the first year comes from the release group, the date from the release
  const release = await page.evaluate((id) => fetch(`/api/albums/${id}/release`).then((r) => r.json()).then((r) => r.release), id)
  check(release.firstYear === 2009, 'first year ' + release.firstYear)
  const boxes = card.locator('.rel-diff input')
  if (await boxes.count()) {
    for (const b of await boxes.all()) await b.check()
    await card.locator('button:has-text("应用所选")').click()
    await page.waitForSelector('text=已保存')
    await page.waitForFunction(() => !document.querySelector('#ed-release .rel-diff'))
  }
})

await step('import', async () => {
  const whole = () => scanRequests.filter((u) => !/-250\.jpg|\/scans(\?|$)/.test(u))
  check(!whole().length, 'a whole scan was fetched unasked: ' + whole()[0])
  const dialog = page.getByRole('dialog', { name: '导入到哪里？' })
  const cutter = page.locator('dialog.artwork-cropper')
  const tile = (type) => card.locator('.rel-scan').filter({ has: page.locator(`.faint:text-matches("^${type}")`) }).first()
  const place = async (type, target, name) => {
    await tile(type).click()
    await dialog.waitFor({ timeout: 60000 })
    await page.waitForFunction(() => document.querySelector('.rel-full img')?.naturalWidth)
    check((await dialog.locator('.btn.primary').getAttribute('data-target')) === target, `${type}: another part is suggested`)
    await page.waitForTimeout(500)
    await shot('r3-place-' + name)
    await dialog.locator(`[data-target="${target}"]`).click()
    await cutter.locator('.btn.primary:not([disabled])').waitFor({ timeout: 30000 })
  }
  const cut = async () => {
    await cutter.locator('.btn.primary').click()
    await dialog.waitFor({ state: 'detached', timeout: 60000 })
  }
  await place('Back', 'inlay', 'back')
  check(whole().length === 1, `${whole().length} whole scans fetched for one click`)
  // cancelling the cut leads back to the question
  await cutter.locator('button:has-text("取消上传")').click()
  await cutter.waitFor({ state: 'detached' })
  await dialog.locator('[data-target=inlay]:not([disabled])').click()
  await cutter.locator('.btn.primary:not([disabled])').waitFor({ timeout: 30000 })
  await shot('r3-cut')
  await cut()
  await tile('Back').locator('.rel-done:has-text("封底背卡")').waitFor()
  for (const [type, target] of [['Front', 'booklet'], ['Medium', 'disc:1'], ['Booklet', 'page']]) {
    if (!(await tile(type).count())) continue
    await place(type, target, type.toLowerCase())
    await cut()
  }
  await card.scrollIntoViewIfNeeded()
  const a = await album()
  const kinds = a.assets.map((x) => x.kind)
  console.log('assets', kinds.join(' '), 'pages', a.booklet.length, 'obi', a.packaging?.obiEnabled)
  for (const k of ['front', 'back', 'disc']) check(kinds.includes(k), `no ${k}`)
  await shot('r4-imported')
})

await step('credits', async () => {
  await page.goto(`${base}/album/${id}`)
  await page.locator('.album-credits').waitFor({ timeout: 30000 })
  await page.locator('.album-credits').scrollIntoViewIfNeeded()
  check(await page.locator('.album-credits dt:has-text("作曲")').count(), 'no composer')
  await page.waitForTimeout(600)
  await shot('r5-credits')
})

await step('library', async () => {
  await page.goto(`${base}/settings/releases`)
  const row = page.locator('.set-album:has-text("only my railgun")')
  const show = (name) => page.locator(`.set-releases-filter button:has-text("${name}")`).click()
  await row.waitFor()
  await page.waitForTimeout(800)
  await shot('r6-library')
  await show('未关联')
  await row.waitFor({ state: 'detached' })
  await show('已关联')
  await row.locator('button:has-text("取消关联")').click()
  await row.waitFor({ state: 'detached' })
  await page.click('.toast button:has-text("撤销")')
  await row.waitFor({ timeout: 60000 })
  check((await album()).releaseId, 'undo did not link it again')
  await row.locator('button:has-text("取消关联")').click()
  await row.waitFor({ state: 'detached' })
  await show('未关联')
  await page.fill('.set-export-search input', 'railgun')
  await row.locator('button:has-text("查找发行版本")').click()
  await page.locator('.rel-row').first().click({ timeout: 60000 })
  await row.waitFor({ state: 'detached', timeout: 60000 })
  check((await album()).releaseId, 'release not linked from the list')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.fill('.set-export-search input', '')
  await show('全部')
  await page.waitForTimeout(800)
  await shot('r6-library-mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
})

await step('unlink', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await card.locator('button:has-text("取消关联")').click()
  await card.locator('button:has-text("查找发行版本")').waitFor()
  const a = await album()
  check(!a.releaseId && a.assets.length, 'unlinking must keep the pictures')
})

await finish()
