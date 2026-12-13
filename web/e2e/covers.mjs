// Album covers from Deezer and iTunes (needs internet): fill in the missing
// ones, pick another, remove it, and leave uploaded covers alone. Needs
// scripts/gen-test-library.py's library, where one album has no cover.
// Changes covers: not for a Liner in use.
//   LINER_PASS=... node e2e/covers.mjs out/   (see lib.mjs)
import { base, login, start } from './lib.mjs'

const { page, errors, shot, step, finish } = await start()
await login(page)

const albums = () => page.evaluate(() => fetch('/api/albums?size=500').then((r) => r.json()).then((r) => r.albums))
const album = (id) => page.evaluate((id) => fetch('/api/albums/' + id).then((r) => r.json()), id)
const before = await albums()
const bare = before.find((a) => a.name === 'only my railgun')
const full = before.find((a) => a.name === 'STRAY SHEEP')
const cover = async () => (await album(bare.id)).assets.find((a) => a.kind === 'cover')
const check = (ok, what) => {
  if (!ok) throw new Error(what)
}
const imagesLoaded = (sel) =>
  page.waitForFunction((sel) => {
    const all = [...document.querySelectorAll(sel)]
    return all.length && all.every((i) => i.complete && i.naturalWidth)
  }, sel, { timeout: 30000 })

await step('fill-missing', async () => {
  check(!bare.coverUrl, 'the test album has a cover already')
  await shot('c1-before')
  await page.click('button:has-text("补全封面")')
  await page.waitForSelector('text=为 1 张专辑补上了封面', { timeout: 60000 })
  await page.waitForSelector('.acard:has-text("only my railgun") img[src*="/api/assets/"]')
  await page.waitForTimeout(600)
  await shot('c2-filled')
  const c = await cover()
  console.log('fetched', c)
  check(c?.source && c.width >= 1000, 'no large cover fetched')
  const after = await albums()
  check(after.every((a) => a.id === bare.id || a.coverUrl === before.find((b) => b.id === a.id).coverUrl), 'another album changed')
  await page.click('button:has-text("补全封面")')
  await page.waitForSelector('text=每张专辑都已经有封面了', { timeout: 30000 })
})

const sheet = page.locator('[data-sheet=booklet], [data-sheet=jacket]').first()
await step('pick', async () => {
  await page.goto(`${base}/album/${bare.id}/edit`)
  await sheet.locator('text=/来自 (Deezer|iTunes)/').waitFor()
  await sheet.scrollIntoViewIfNeeded()
  await shot('c3-editor')
  await sheet.locator('button:has-text("挑选封面")').click()
  await page.waitForSelector('.pick-item', { timeout: 40000 })
  await page.waitForTimeout(500)
  await imagesLoaded('.pick-item:nth-child(-n+4) img')
  await shot('c4-pick')
  check(await page.locator('.pick-item >> nth=0 >> text=名称一致').count(), 'the match is not first')
  const old = await cover()
  await page.fill('.pick-search input', 'fripSide LEVEL5 judgelight')
  await page.click('.pick-search button')
  await page.waitForSelector('.pick-item:has-text("judgelight")', { timeout: 40000 })
  await page.click('.pick-item:has-text("judgelight") >> nth=0')
  await page.waitForSelector('.pick-modal', { state: 'detached', timeout: 30000 })
  const now = await cover()
  check(now && now.id !== old.id, 'picked cover not saved')
  check((await album(bare.id)).packaging?.coverSwatches?.length === 3, 'no colours read from the cover')
})

await step('remove', async () => {
  await sheet.locator('button[aria-label="移除获取的封面"]').click()
  await sheet.locator('button[aria-label="移除获取的封面"]').waitFor({ state: 'detached' })
  check(!(await cover()), 'cover not removed')
})

await step('auto', async () => {
  await sheet.locator('button:has-text("自动获取封面")').click()
  await page.waitForSelector('text=已使用来自', { timeout: 40000 })
  check((await cover())?.source, 'no cover')
})

await step('uploads-are-kept', async () => {
  const status = await page.evaluate(async (id) => {
    const c = Object.assign(document.createElement('canvas'), { width: 50, height: 50 })
    c.getContext('2d').fillRect(0, 0, 50, 50)
    const f = new FormData()
    f.set('kind', 'cover')
    f.set('file', await new Promise((r) => c.toBlob(r)))
    await fetch(`/api/albums/${id}/assets`, { method: 'POST', body: f })
    return (await fetch(`/api/albums/${id}/cover/fetch`, { method: 'POST' })).status
  }, full.id)
  check(status === 409, `answered ${status}`)
  // the refused request above is expected to be reported
  for (let i = errors.length; i--; ) if (errors[i].includes('409')) errors.splice(i, 1)
  await page.goto(`${base}/album/${full.id}/edit`)
  await sheet.waitFor()
  check(!(await page.locator('.cover-finder').count()), 'fetch buttons shown for an uploaded cover')
})

await step('phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base)
  await page.waitForSelector('.acard')
  await page.waitForTimeout(800)
  await shot('c5-phone')
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  check(!wide, 'page wider than the phone')
})

await finish()
