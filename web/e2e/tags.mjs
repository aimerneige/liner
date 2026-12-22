// The tag editor against a writable copy of the test library (scripts/e2e.sh
// sets LINER_MUSIC_DIR to it): settings entry, mojibake repair, file names,
// editing in the list and for a whole folder, the review before writing,
// history and undo.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, confirmYes, login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)

const FOLDER = '周杰倫/范特西'
const dir = async (p = FOLDER) => (await page.request.get(base + '/api/tags/dir?path=' + encodeURIComponent(p))).json()
const tagsOf = async (name) => (await dir()).files.find((f) => f.name === name).tags
const cell = (key, row, on = page) => on.locator(`.te-row[data-row="${row}"] [data-key=${key}]`)
/** a row's empty part, where a click only picks it */
const pick = (row, on = page, options = {}) => on.locator(`.te-row[data-row="${row}"] .te-dur`).click(options)
const field = (key, on = page) => on.locator(`[data-field="${key}"] input`)
const tool = (name, on = page) => on.locator('.te-tools button', { hasText: name })
const bar = page.locator('.te-review')
const edit = async (key, row, text) => {
  await cell(key, row).dblclick()
  await page.locator('.te-edit').fill(text)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
}
const write = async (...texts) => {
  await bar.locator('.btn.primary').click()
  await expect(bar.locator('.te-review-note')).toContainText('改写')
  for (const x of texts) await expect(bar.locator('.te-review-list')).toContainText(x)
  await shot('review')
  await bar.locator('.btn.primary', { hasText: '写入文件' }).click()
  await bar.waitFor({ state: 'detached' })
}

await step('settings entry', async () => {
  await page.goto(base + '/settings/files')
  await expect(page.locator('.settings-nav a.on')).toHaveText('音乐文件')
  await expect(page.locator('.tg-notice')).toContainText('直接修改音乐文件')
  await expect(page.locator('.tg-status.ok').first()).toBeVisible()
  await shot('settings')
  await page.click('a:has-text("打开标签编辑器")')
  await page.waitForURL(/\/tags/)
})

await step('open a folder', async () => {
  await page.locator('.te-folder', { hasText: '周杰倫' }).click()
  await page.locator('.te-tile', { hasText: '范特西' }).click()
  await expect(cell('TITLE', 0)).toBeVisible()
  // the list goes on showing the folders beside it
  await expect(page.locator('.te-folder.on')).toHaveText('范特西')
  await shot('folder')
})

await step('mojibake', async () => {
  // what CP949 のぶなが looks like read as Latin-1, written straight into the files
  const files = (await dir()).files
  const res = await page.request.post(base + '/api/tags/save', {
    data: { folder: FOLDER, changes: files.map((f) => ({ path: f.path, tags: { ARTIST: ['ªÎªÖªÊª¬'] } })) },
  })
  assert.equal((await res.json()).files.length, files.length)
  await page.click('.te-tools [aria-label="重新读取文件"]')
  await expect(page.locator('.te-cell.garbled').first()).toBeVisible()
  await page.locator('.te-issue', { hasText: '乱码' }).click()
  await expect(page.locator('.te-encodings .on')).toContainText('CP949')
  // the result shows in the list before it is applied, and goes when it is not
  await expect(cell('ARTIST', 0).locator('s')).toHaveText('ªÎªÖªÊª¬')
  await expect(cell('ARTIST', 0)).toContainText('のぶなが')
  await shot('encoding')
  await page.keyboard.press('Escape')
  await expect(cell('ARTIST', 0)).toHaveText('ªÎªÖªÊª¬')
  await expect(bar).toHaveCount(0)
  await tool('修复乱码').click()
  await page.locator('.te-tool footer .primary:not(:disabled)').click()
  await expect(cell('ARTIST', 0)).toHaveText('のぶなが')
  await expect(page.locator('.te-issue', { hasText: '乱码' })).toHaveCount(0)
})

await step('file names', async () => {
  await edit('TITLE', 0, 'x')
  await expect(cell('TITLE', 0)).toHaveText('x')
  await page.keyboard.press('Escape')
  await tool('从文件名提取').click()
  await page.fill('#te-pattern', '%disc%-%track% %title%')
  await expect(page.locator('.te-sample mark').last()).toContainText('简单爱')
  await expect(cell('TITLE', 0)).toContainText('简单爱')
  await shot('filename')
  await page.locator('.te-tool footer .primary').click()
  await expect(cell('TITLE', 0)).toHaveText('简单爱')
  await pick(0)
  await field('ALBUM').fill('范特西 (Remaster)')
  // a row whose album differs from the first of the most common says so
  await expect(page.locator('.te-row[data-row="1"] .te-file em')).toHaveText('专辑: 范特西')
  await expect(bar).toContainText('2 个文件')
  await write('のぶなが', '范特西 (Remaster)')
  const tags = await tagsOf('1-01 简单爱.wav')
  assert.deepEqual([tags.TITLE, tags.ARTIST, tags.ALBUM], [['简单爱'], ['のぶなが'], ['范特西 (Remaster)']])
})

let beforeWhole
await step('whole folder', async () => {
  beforeWhole = await tagsOf('1-02 双截棍.wav')
  await page.keyboard.press('Escape')
  await page.locator('.te-top h1').click()
  if (await page.locator('.te-scope [aria-label="取消选择"]').count()) await page.click('.te-scope [aria-label="取消选择"]')
  await expect(page.locator('.te-scope')).toContainText('整个文件夹')
  await field('ALBUMARTIST').fill('Various Artists')
  await page.click('[data-field="COMPILATION"] [role=switch]')
  // values that differ are offered to make all the same
  await expect(field('ALBUM')).toHaveAttribute('placeholder', '多个值')
  await page.locator('[data-field="ALBUM"] .te-offers button', { hasText: 'Remaster' }).click()
  await expect(page.locator('.te-album-name')).toHaveText('范特西 (Remaster)')
  await shot('whole')
  await page.locator('.te-review [aria-label="撤销"]').click()
  await expect(field('ALBUM')).toHaveAttribute('placeholder', '多个值')
  await write('Various Artists')
  const tags = await tagsOf('1-02 双截棍.wav')
  assert.deepEqual([tags.ALBUMARTIST, tags.COMPILATION, tags.ALBUM], [['Various Artists'], ['1'], beforeWhole.ALBUM])
})

await step('one song', async () => {
  await pick(0)
  await expect(page.locator('.te-scope')).toContainText('WAV')
  await page.fill('.te-add input', 'composer')
  await page.fill('.te-add-value input', '周杰伦')
  await page.keyboard.press('Enter')
  await expect(field('COMPOSER')).toHaveValue('周杰伦')
  await shot('one')
  // the review takes single tags back
  await page.keyboard.press('Control+s')
  await bar.locator('.te-review-file li button').click()
  await expect(field('COMPOSER')).toHaveCount(0)
  await page.locator('.te-review [aria-label="重做"]').waitFor({ state: 'detached' })
})

await step('history and undo', async () => {
  await page.click('.te-top [aria-label="修改历史"]')
  const writes = page.locator('.te-write')
  await expect(writes).toHaveCount(3)
  await page.click('.te-write-main >> nth=0')
  await expect(page.locator('.te-diff')).toContainText('Various Artists')
  await shot('history')
  await writes.first().locator('button:has-text("撤销")').click()
  await confirmYes(page)
  await expect(page.locator('.toast', { hasText: '已撤销' })).toBeVisible()
  const tags = await tagsOf('1-02 双截棍.wav')
  assert.deepEqual(tags, beforeWhole)
  assert.deepEqual(tags.ARTIST, ['のぶなが'])
  await expect(writes).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(page.locator('.te-history')).toHaveCount(0)
})

await step('unsaved edits survive going elsewhere', async () => {
  await page.goto(base + '/tags?p=' + encodeURIComponent(FOLDER))
  await field('GENRE').fill('Liner 测试流派')
  await page.locator('.te-crumbs button', { hasText: '音乐库' }).click()
  await expect(page.locator('.te-folder', { hasText: '周杰倫' }).locator('.te-dot')).toBeVisible()
  await expect(bar).toContainText('2 个文件')
  // to another page and back
  await page.locator('.sidebar a', { hasText: '唱片柜' }).click()
  await page.waitForURL(/\/cabinet/)
  await page.goBack()
  await expect(bar).toContainText('2 个文件')
  await page.goBack()
  await expect(field('GENRE')).toHaveValue('Liner 测试流派')
  // written, and taken back from the message about it
  const before = await tagsOf('1-02 双截棍.wav')
  await write('Liner 测试流派')
  assert.deepEqual((await tagsOf('1-02 双截棍.wav')).GENRE, ['Liner 测试流派'])
  await page.locator('.toast', { hasText: '已写入' }).locator('button').click()
  await expect(page.locator('.toast', { hasText: '已撤销' })).toBeVisible()
  assert.deepEqual(await tagsOf('1-02 双截棍.wav'), before)
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.goto(base + '/tags?p=' + encodeURIComponent(FOLDER))
  await expect(phone.locator('.te-list')).toBeVisible()
  await shot('phone', phone)
  await pick(0, phone)
  await expect(phone.locator('.mobile-sheet .te-inspector')).toBeVisible()
  await phone.waitForTimeout(400)
  await shot('phone-song', phone)
  await phone.locator('.sheet-grip').click()
  await expect(phone.locator('.mobile-sheet')).toHaveCount(0)
  await phone.click('.te-top button[aria-label="文件夹"]')
  await expect(phone.locator('.mobile-sheet .te-folders')).toBeVisible()
  await phone.waitForTimeout(400)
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
  await expect(desk.locator('.te-list')).toBeVisible()
  await shot('from-album', desk)
  await desk.click('.te-top a.icon-btn[aria-label="返回"]')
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
  // the title a name gives is shown, faintly, before it is taken
  await expect(cell('TITLE', 0, desk)).toHaveText('インタリオ')
  await expect(cell('TITLE', 0, desk)).toHaveClass(/missing/)
  const names = desk.locator('.te-issue', { hasText: '用文件名补全' })
  await expect(names).toContainText('2')
  await shot('untagged', desk)
  // editing an untagged file fills its track and title from the name
  await pick(1, desk)
  await field('ALBUM', desk).fill('Intaglio')
  await expect(cell('TITLE', 1, desk)).toHaveClass(/changed/)
  await expect(cell('TITLE', 1, desk)).toHaveText('灰色')
  await expect(cell('TRACKNUMBER', 1, desk)).toHaveText('2')
  await names.click()
  await expect(cell('TITLE', 0, desk)).not.toHaveClass(/missing/)
  await expect(cell('TRACKNUMBER', 0, desk)).toHaveText('1')
  await expect(names).toHaveCount(0)
  // shift-click picks a range
  await pick(0, desk)
  await pick(1, desk, { modifiers: ['Shift'] })
  await expect(desk.locator('.te-scope')).toContainText('已选 2 首')
  await shot('untagged-filled', desk)
  // a pasted list fills downwards
  await cell('ARTIST', 0, desk).dblclick()
  await desk.locator('.te-edit').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text', 'A\nB\n')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(cell('ARTIST', 1, desk)).toHaveText('B')
  await expect(cell('ARTIST', 0, desk)).toHaveText('A')
})

await finish()
