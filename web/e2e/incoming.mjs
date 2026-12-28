// An album looked up at MusicBrainz first and its music files uploaded after
// that. scripts/e2e.sh puts the release into Liner's cache (e2e-release.py), so
// MusicBrainz is not asked, and sets LINER_MUSIC_DIR to a writable copy of the
// test library; Navidrome reads the original, so what arrives is looked
// up with the tag editor's folder listing.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, choose, confirmYes, login, start } from './lib.mjs'

const { page, step, shot, finish } = await start()
page.setDefaultTimeout(8000)
await login(page)

/** a second of silence with a title and an album */
function wav(info) {
  const chunk = (id, data) => {
    const head = Buffer.alloc(8)
    head.write(id, 'latin1')
    head.writeUInt32LE(data.length, 4)
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)])
  }
  const fmt = Buffer.from('01000100401f0000803e000002001000', 'hex')
  const list = Object.entries(info).map(([k, v]) => chunk(k, Buffer.from(v + '\0')))
  return chunk('RIFF', Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('data', Buffer.alloc(16000)), chunk('LIST', Buffer.concat([Buffer.from('INFO'), ...list]))]))
}
const file = (name, info) => ({ name, mimeType: 'audio/wav', buffer: wav(info) })
const files = [
  file('a.wav', { INAM: '海辺', IPRD: '我的专辑' }),
  file('02.wav', { INAM: '灯台' }),
  file('bonus.wav', { INAM: '无关的歌' }),
  { name: 'a.lrc', mimeType: '', buffer: Buffer.from('[00:00.10]la') },
]
const rows = page.locator('.incoming-tracks li')
const dir = async (path) => (await page.request.get(base + '/api/tags/dir?path=' + encodeURIComponent(path))).json()

await step('add', async () => {
  await page.locator('.page-head button[aria-label="导入音乐"]').click()
  await page.click('.import-start a[href="/incoming"]')
  await expect(page.locator('.pick-modal')).toHaveCount(0)
  await expect(page.locator('.incoming .empty')).toBeVisible()
  await page.click('.incoming .page-head .btn.primary')
  await page.fill('.pick-search input', 'TEST-0001')
  await page.click('.pick-search button')
  const row = page.locator('.rel-row:has-text("TEST-0001")').first()
  await row.click()
  await page.waitForURL(/\/incoming\/\d+$/)
  await expect(rows.first()).toContainText('海辺')
  await shot('album')
})

await step('match', async () => {
  const input = page.locator('.incoming-album input[type=file][multiple]')
  await input.setInputFiles(files)
  await expect(page.locator('.incoming-count')).toContainText('已对应')
  await expect(rows.first().locator('.select')).toContainText('a.wav')
  await expect(page.locator('.incoming-unused')).toContainText('bonus.wav')
  await expect(rows.nth(1).locator('.select')).toContainText('02.wav')
  await expect(rows.nth(1)).toContainText('时长相差较大')
  await expect(page.locator('.incoming-conflicts')).toContainText('我的专辑')
  await shot('matched')
  // the wrong file, then the right one again
  await choose(rows.first().locator('.select'), 'bonus.wav')
  await expect(page.locator('.incoming-unused')).toContainText('a.wav')
  await choose(rows.first().locator('.select'), 'a.wav')
  // leaving asks
  await page.click('.import-actions .btn.ghost')
  await confirmYes(page)
  await expect(page.locator('.import-start')).toBeVisible()
  await input.setInputFiles(files)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.incoming-conflicts')).toBeVisible()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await shot('matched-mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
})

await step('save', async () => {
  await page.locator('.incoming-tick:has-text("全部改用")').click()
  await page.locator('.import-actions').scrollIntoViewIfNeeded()
  await shot('ticked')
  await page.click('.import-actions .btn.primary')
  await expect(page.locator('.toast.success')).toContainText('已存入音乐文件夹')
  await page.waitForURL(base + '/')
  const { files: saved } = await dir('测试歌手/夜の海 (2001)')
  assert.deepEqual(
    saved.map((f) => f.name),
    ['1-01 海辺.wav', '1-02 灯台.wav'],
  )
  assert.equal(saved[0].tags.ALBUM[0], '夜の海')
  assert.equal(saved[0].tags.DATE[0], '2011-05-04')
  assert.equal(saved[1].tags.TRACKNUMBER[0], '2')
  await page.goto(base + '/incoming')
  await expect(page.locator('.wish-list li')).toContainText('音乐已存入')
  await shot('waiting')
})

await finish()
