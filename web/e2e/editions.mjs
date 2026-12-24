// Two folders with the same tags, which Navidrome takes for one album: label
// them, see two albums, give one its own data, rename it and merge them again.
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)
const get = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()), path)
const albums = async () => (await get('/api/albums?type=alphabeticalByName')).albums
const tracks = (a) => a.discs.flatMap((d) => d.tracks)
const save = async () => {
  const done = page.waitForResponse((r) => r.url().endsWith('/editions') && r.request().method() === 'PUT')
  await page.click('.ed-editions button[type=submit]')
  assert.equal((await done).status(), 200)
}
const one = await albums()
assert.equal(one.length, 1)
const id = one[0].id
assert.equal(one[0].songCount, 6)

await step('split', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await page.waitForSelector('.ed-edition')
  assert.deepEqual(await page.locator('.ed-edition-folder').allTextContents(), ['STRAY SHEEP', 'STRAY SHEEP Hi-res'])
  assert.ok(await page.locator('.ed-editions button[type=submit]').isDisabled(), 'nothing to save yet')
  await page.locator('.ed-edition input.input').nth(0).fill('CD')
  await page.locator('.ed-edition input.input').nth(1).fill('24bit/48kHz')
  // one question for the album, naming the editions
  const keep = page.locator('.ed-edition-main .select')
  assert.equal(await keep.count(), 1)
  for (const name of ['24bit/48kHz · STRAY SHEEP Hi-res', 'CD · STRAY SHEEP']) {
    await keep.click()
    await page.getByRole('option', { name, exact: true }).click()
    assert.ok((await keep.textContent()).includes(name))
  }
  await page.locator('.ed-editions').scrollIntoViewIfNeeded()
  await shot('1-labels')
  await save()
  const two = await albums()
  assert.deepEqual(two.map((a) => [a.edition, a.songCount]), [['CD', 3], ['24bit/48kHz', 3]])
  assert.equal(two[0].id, id, 'the first one stays the album it was')
  const [a, b] = await Promise.all(two.map((x) => get('/api/albums/' + encodeURIComponent(x.id))))
  assert.equal(new Set([...tracks(a), ...tracks(b)].map((s) => s.id)).size, 6)
})

await step('both are albums', async () => {
  await page.goto(base)
  await page.waitForSelector('.acard')
  assert.equal(await page.locator('.acard').count(), 2)
  await shot('2-library')
  await page.locator('.acard', { hasText: '24bit/48kHz' }).locator('.acard-art').click()
  await page.waitForSelector('.album-kicker:has-text("24bit/48kHz")')
  assert.equal(new Set(await page.locator('.album-title').allTextContents()).size, 1)
  await shot('3-album')
  await page.goto(`${base}/cabinet`)
  await page.waitForSelector('.shell')
  await shot('4-cabinet')
})

await step('rename, then merge', async () => {
  const other = (await albums())[1].id
  await page.goto(`${base}/album/${encodeURIComponent(other)}/edit`)
  await page.waitForSelector('.ed-edition')
  await page.locator('.ed-edition input.input').nth(1).fill('Hi-res')
  await save()
  assert.deepEqual((await albums()).map((a) => [a.id, a.edition]), [[id, 'CD'], [other, 'Hi-res']])
  await page.click('.ed-edition-actions button:has-text("合并为一张专辑")')
  await page.locator('dialog[open] button, [role=alertdialog] button, .confirm button').filter({ hasText: '合并为一张专辑' }).click()
  await page.waitForURL(`**/album/${id}/edit`)
  const merged = await albums()
  assert.deepEqual(merged.map((a) => [a.id, a.edition, a.songCount]), [[id, undefined, 6]])
})
await finish()
