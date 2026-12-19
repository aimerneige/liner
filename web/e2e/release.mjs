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
  const button = card.locator('.btn.primary')
  const count = Number((await button.textContent()).match(/\d+/)[0])
  check(count >= 4, `only ${count} scans chosen`)
  await button.click()
  for (let i = 1; i <= count; i++) {
    await page.waitForSelector(`dialog .chip:has-text("${i}")`, { timeout: 60000 })
    const apply = page.locator('dialog .btn.primary:not([disabled])')
    await apply.waitFor({ timeout: 30000 })
    await page.waitForTimeout(400)
    await shot('r3-cut' + i)
    await apply.click()
    await page.waitForFunction((i) => !document.querySelector('dialog[open] .chip')?.textContent.trim().startsWith(String(i)), i, { timeout: 60000 })
  }
  await page.waitForSelector(`text=已导入 ${count} 张扫描图`, { timeout: 30000 })
  const a = await album()
  const kinds = a.assets.map((x) => x.kind)
  console.log('assets', kinds.join(' '), 'pages', a.booklet.length, 'obi', a.packaging?.obiEnabled)
  for (const k of ['front', 'back', 'disc']) check(kinds.includes(k), `no ${k}`)
  if (kinds.includes('obi')) check(a.packaging.obiEnabled, 'OBI left off')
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

await step('stop-and-unlink', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await card.locator('button:has-text("获取扫描图")').click()
  // what is filled is not chosen again
  const button = card.locator('.btn.primary')
  await button.waitFor({ timeout: 30000 })
  check(await button.isDisabled(), 'filled parts are chosen again')
  await card.locator('button:has-text("取消关联")').click()
  await card.locator('button:has-text("查找发行版本")').waitFor()
  const a = await album()
  check(!a.releaseId && a.assets.length, 'unlinking must keep the pictures')
})

await finish()
