// The tag editor against a writable copy of the test library (scripts/e2e.sh
// sets LINER_MUSIC_DIR to it): settings entry, mojibake repair, file names,
// bulk fill, the confirmation before writing, history and undo.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, confirmYes, login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)

const FOLDER = '周杰倫/范特西'
const dir = async (p = FOLDER) => (await page.request.get(base + '/api/tags/dir?path=' + encodeURIComponent(p))).json()
const tagsOf = async (name) => (await dir()).files.find((f) => f.name === name).tags
const cell = (col, row) => page.locator(`.tg-grid input[data-col=${col}][data-row="${row}"]`)
const write = async () => {
  await page.click('.tg-savebar .btn.primary')
  await expect(page.locator('.confirm-modal')).toContainText('改写')
  await shot('confirm-write')
  await confirmYes(page)
  await page.locator('.tg-savebar').waitFor({ state: 'detached' })
}

await step('settings entry', async () => {
  await page.goto(base + '/settings/files')
  await expect(page.locator('.settings-nav a.on')).toHaveText('音乐文件')
  await expect(page.locator('.tg-notice')).toContainText('直接修改音乐文件')
  await expect(page.locator('.tg-status.ok')).toBeVisible()
  await shot('settings')
  await page.click('a:has-text("打开标签编辑器")')
  await page.waitForURL(/\/tags/)
  await expect(page.locator('.tg-page .tg-notice')).toContainText('直接修改音乐文件')
})

await step('open a folder', async () => {
  await page.locator('.tg-tree-name', { hasText: '周杰倫' }).click()
  await page.locator('.tg-subdir', { hasText: '范特西' }).click()
  await expect(cell('TITLE', 0)).toBeVisible()
  await shot('folder')
})

await step('mojibake', async () => {
  // what CP949 のぶなが looks like read as Latin-1, written straight into the files
  const files = (await dir()).files
  const res = await page.request.post(base + '/api/tags/save', {
    data: { folder: FOLDER, changes: files.map((f) => ({ path: f.path, tags: { ARTIST: ['ªÎªÖªÊª¬'] } })) },
  })
  assert.equal((await res.json()).files.length, files.length)
  await page.click('.tg-toolbar [aria-label="重新读取文件"]')
  await expect(page.locator('.tg-banner')).toContainText('CP949')
  await expect(page.locator('.tg-grid td.bad').first()).toBeVisible()
  await page.click('.tg-banner button')
  await expect(page.locator('.tg-enc.on')).toContainText('CP949')
  await shot('encoding')
  await page.click('.tg-modal-foot .btn.primary')
  await expect(cell('ARTIST', 0)).toHaveValue('のぶなが')
  await expect(page.locator('.tg-banner')).toHaveCount(0)
})

await step('file names', async () => {
  await cell('TITLE', 0).fill('x')
  await page.click('.tg-toolbar button:has-text("从文件名提取")')
  await page.fill('#tg-pattern', '%disc%-%track% %title%')
  await shot('filename')
  await page.click('.tg-modal-foot .btn.primary')
  await expect(cell('TITLE', 0)).toHaveValue('简单爱')
  await cell('ALBUM', 0).fill('范特西 (Remaster)')
  await expect(page.locator('.tg-savebar')).toContainText('2 个文件')
  await write()
  const tags = await tagsOf('1-01 简单爱.wav')
  assert.deepEqual([tags.TITLE, tags.ARTIST, tags.ALBUM], [['简单爱'], ['のぶなが'], ['范特西 (Remaster)']])
})

let beforeBulk
await step('bulk fill', async () => {
  beforeBulk = await tagsOf('1-02 双截棍.wav')
  await page.click('.tg-toolbar button:has-text("批量填写")')
  await page.locator('.tg-batch-row', { hasText: '专辑艺术家' }).locator('input.input').fill('Various Artists')
  await page.selectOption('.tg-batch select', 'yes')
  await page.click('.tg-modal-foot .btn.primary')
  await expect(cell('ALBUMARTIST', 1)).toHaveValue('Various Artists')
  await write()
  const tags = await tagsOf('1-02 双截棍.wav')
  assert.deepEqual([tags.ALBUMARTIST, tags.COMPILATION], [['Various Artists'], ['1']])
})

await step('details', async () => {
  await page.click('.tg-fname >> nth=0')
  await expect(page.locator('.tg-details')).toBeVisible()
  await shot('details')
  await page.click('.tg-fname >> nth=0')
})

await step('history and undo', async () => {
  await page.locator('.tg-head .seg button', { hasText: '历史' }).click()
  await expect(page.locator('.tg-hist-list > li')).toHaveCount(3)
  await page.click('.tg-hist-main >> nth=0')
  await expect(page.locator('.tg-hist-diff')).toContainText('Various Artists')
  await shot('history')
  await page.click('.tg-hist-row button:has-text("撤销") >> nth=0')
  await confirmYes(page)
  await expect(page.locator('.toast', { hasText: '已撤销' })).toBeVisible()
  const tags = await tagsOf('1-02 双截棍.wav')
  assert.deepEqual(tags, beforeBulk)
  assert.deepEqual(tags.ARTIST, ['のぶなが'])
  await expect(page.locator('.tg-hist-list > li')).toHaveCount(4)
})

await step('unsaved edits are kept until confirmed', async () => {
  await page.locator('.tg-head .seg button', { hasText: '编辑' }).click()
  await cell('GENRE', 0).fill('Liner 测试流派')
  await page.locator('.tg-tree-name', { hasText: '音乐库' }).click()
  await expect(page.locator('.confirm-modal')).toContainText('未写入的修改')
  await page.locator('.confirm-modal .confirm-actions .btn').first().click()
  await expect(cell('GENRE', 0)).toHaveValue('Liner 测试流派')
  await expect(page.locator('.tg-savebar')).toBeVisible()
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.goto(base + '/tags?p=' + encodeURIComponent(FOLDER))
  await expect(phone.locator('.tg-grid')).toBeVisible()
  await shot('phone', phone)
  await phone.click('.tg-head [aria-label="文件夹"]')
  await expect(phone.locator('.tg-side')).toBeVisible()
  await shot('phone-folders', phone)
})

await step('album page entry', async () => {
  // Navidrome reads dev/music, Liner edits a copy elsewhere: matched by the paths' tails
  const desk = await open({ width: 1440, height: 900 })
  await login(desk)
  const { albums } = await (await desk.request.get(base + '/api/albums?type=alphabeticalByName&size=500')).json()
  const album = albums.find((a) => a.name === '范特西')
  assert.ok(album, '范特西 is in the library')
  await desk.goto(base + '/album/' + encodeURIComponent(album.id))
  await expect(desk.locator('.album-actions button[aria-label="音乐文件"]')).toBeVisible()
  await shot('album-entry', desk)
  await desk.locator('.album-actions button[aria-label="音乐文件"]').click()
  await desk.waitForURL((u) => u.pathname === '/tags' && u.searchParams.get('p') === FOLDER)
  await expect(desk.locator('.tg-grid')).toBeVisible()
  await shot('from-album', desk)
  await desk.click('.tg-head a.icon-btn[aria-label="返回"]')
  await desk.waitForURL((u) => u.pathname === '/album/' + album.id)
})

await step('untagged files', async () => {
  // Navidrome files the two untagged files under "[Unknown Album]": not an album
  const desk = await open({ width: 1440, height: 900 })
  await login(desk)
  await desk.goto(base + '/')
  await desk.waitForSelector('.acard')
  await expect(desk.locator('.acard', { hasText: '[Unknown Album]' })).toHaveCount(0)
  await desk.goto(base + '/artists')
  await desk.waitForSelector('.artist-card, .artists-grid a, .empty')
  await expect(desk.locator('body')).not.toContainText('[Unknown Artist]')
  await desk.goto(base + '/')
  const issues = desk.locator('.lib-issues')
  await expect(issues).toContainText('2 首歌曲不在资料库中')
  await issues.locator('.lib-issues-head').click()
  await expect(issues.locator('.lib-issues-list li')).toContainText('Untagged/Intaglio')
  await shot('issues', desk)
  await issues.locator('.lib-issues-list button:has-text("补全标签")').click()
  await desk.waitForURL((u) => u.pathname === '/tags' && u.searchParams.get('p') === 'Untagged/Intaglio')
  const at = (col, row) => desk.locator(`.tg-grid input[data-col=${col}][data-row="${row}"]`)
  await expect(at('TITLE', 0)).toHaveAttribute('placeholder', 'インタリオ')
  await expect(desk.locator('.tg-banner.info')).toContainText('2 个文件没有标题')
  await shot('untagged', desk)
  // editing an untagged file fills its track and title from the name
  await at('ALBUM', 1).fill('Intaglio')
  await expect(at('TITLE', 1)).toHaveValue('灰色')
  await expect(at('TRACKNUMBER', 1)).toHaveValue('2')
  await desk.click('.tg-banner.info button')
  await expect(at('TITLE', 0)).toHaveValue('インタリオ')
  await expect(at('TRACKNUMBER', 0)).toHaveValue('1')
  await expect(desk.locator('.tg-banner.info')).toHaveCount(0)
  // shift-click ticks a range
  await desk.locator('.tg-grid tbody td:first-child input >> nth=0').click()
  await desk.locator('.tg-grid tbody td:first-child input >> nth=1').click({ modifiers: ['Shift'] })
  await expect(desk.locator('.tg-count')).toContainText('2 / 2')
  await shot('untagged-filled', desk)
})

await finish()
