// The tag editor against a writable copy of the test library (scripts/e2e.sh
// sets LINER_MUSIC_DIR to it): settings entry, mojibake repair, file names,
// typing in the table and for a whole folder, the review before writing,
// history and undo.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, confirmYes, login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)

const FOLDER = '周杰倫/范特西'
const dir = async (p = FOLDER) => (await page.request.get(base + '/api/tags/dir?path=' + encodeURIComponent(p))).json()
const tagsOf = async (name) => (await dir()).files.find((f) => f.name === name).tags
const cell = (key, row, on = page) => on.locator(`.te-grid input[data-col=${key}][data-row="${row}"]`)
/** the field over a column that fills in every song, or the ticked ones */
const fill = (key, on = page) => cell(key, -1, on)
const name = (row, on = page) => on.locator('.te-grid .te-row[data-path] .te-name').nth(row)
const field = (key, on = page) => on.locator(`.te-inspector [data-field="${key}"] input`)
const tool = (text, on = page) => on.locator('.te-tools button', { hasText: text })
const bar = page.locator('.te-review')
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

await step('write-back entry', async () => {
  await page.goto(base + '/settings/writeback')
  await expect(page.locator('.settings-nav a.on')).toHaveText('写回与整理文件名')
  await page.fill('.set-search input', '范特西')
  const row = page.locator('.set-album', { hasText: '范特西' }).first()
  await expect(row).toBeVisible()
  await shot('writeback')
  await row.locator('button', { hasText: '写回音乐文件' }).click()
  // the plan only: nothing is written here
  await expect(page.locator('.writeback .wb-actions')).toBeVisible()
  await shot('writeback-plan')
  await page.locator('.writeback .pick-head .icon-btn').click()
  await expect(page.locator('.writeback')).toHaveCount(0)
  await page.goto(base + '/tags')
})

await step('open a folder', async () => {
  await page.locator('.te-folder', { hasText: '周杰倫' }).click()
  await page.locator('.te-tile', { hasText: '范特西' }).click()
  await expect(cell('TITLE', 0)).toBeVisible()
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
  await expect(cell('ARTIST', 0)).toHaveClass(/garbled/)
  await page.locator('.te-issue', { hasText: '乱码' }).click()
  await expect(page.locator('.te-encodings .on')).toContainText('CP949')
  // the result shows in the table before it is applied, and goes when it is not
  await expect(cell('ARTIST', 0)).toHaveValue('のぶなが')
  await shot('encoding')
  await page.keyboard.press('Escape')
  await expect(cell('ARTIST', 0)).toHaveValue('ªÎªÖªÊª¬')
  await expect(bar).toHaveCount(0)
  await tool('修复乱码').click()
  await page.locator('.te-tool footer .primary:not(:disabled)').waitFor()
  await page.keyboard.press('Enter')
  await expect(cell('ARTIST', 0)).toHaveValue('のぶなが')
  await expect(page.locator('.te-issue', { hasText: '乱码' })).toHaveCount(0)
})

await step('file names', async () => {
  await cell('TITLE', 0).fill('x')
  await tool('从文件名提取').click()
  await page.fill('#te-pattern', '%disc%-%track% %title%')
  await expect(page.locator('.te-sample mark').last()).toContainText('简单爱')
  await expect(cell('TITLE', 0)).toHaveValue('简单爱')
  await shot('filename')
  await page.keyboard.press('Enter')
  await expect(page.locator('.te-tool')).toHaveCount(0)
  await expect(cell('TITLE', 0)).toHaveValue('简单爱')
  await cell('ALBUM', 0).fill('范特西 (Remaster)')
  await expect(bar).toContainText('2 个文件')
  await write('のぶなが', '范特西 (Remaster)')
  const tags = await tagsOf('1-01 简单爱.wav')
  assert.deepEqual([tags.TITLE, tags.ARTIST, tags.ALBUM], [['简单爱'], ['のぶなが'], ['范特西 (Remaster)']])
})

await step('typing by keyboard alone', async () => {
  const at = async (key, row) => expect(cell(key, row)).toBeFocused()
  const [one, two] = [await cell('TITLE', 0).inputValue(), await cell('TITLE', 1).inputValue()]
  await cell('TITLE', 0).click()
  await page.keyboard.press('Enter')
  await at('TITLE', 1)
  // what was there is selected: typing replaces it, and Escape takes that back
  await page.keyboard.type('新标题 ')
  await expect(cell('TITLE', 1)).toHaveValue('新标题 ')
  await page.keyboard.press('Escape')
  await expect(cell('TITLE', 1)).toHaveValue(two)
  await page.keyboard.press('Tab')
  await at('ARTIST', 1)
  await page.keyboard.press('ArrowUp')
  await at('ARTIST', 0)
  await page.keyboard.type('甲')
  await page.keyboard.press('Control+Enter')
  await expect(cell('ARTIST', 1)).toHaveValue('甲')
  await page.keyboard.type('乙')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Control+d')
  await expect(cell('ARTIST', 1)).toHaveValue('甲乙')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z')
  await expect(cell('ARTIST', 0)).toHaveValue('のぶなが')
  await expect(cell('ARTIST', 1)).toHaveValue('のぶなが')
  await page.keyboard.press('Control+Shift+z')
  await expect(cell('ARTIST', 0)).toHaveValue('甲')
  await page.keyboard.press('Control+z')
  // a piece of a spreadsheet goes over several cells
  await cell('TITLE', 0).evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text', '甲\tA\n乙\tB\n')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(cell('TITLE', 1)).toHaveValue('乙')
  await expect(cell('ARTIST', 1)).toHaveValue('B')
  await cell('TITLE', 0).click()
  await page.keyboard.press('Control+z')
  await expect(cell('TITLE', 0)).toHaveValue(one)
  await expect(page.locator('.te-review-sum')).toBeDisabled()
})

let beforeWhole
await step('all songs at once', async () => {
  beforeWhole = await tagsOf('1-02 双截棍.wav')
  await page.locator('.te-row.fill .te-act input').check()
  await fill('ALBUMARTIST').fill('Various Artists')
  await expect(cell('ALBUMARTIST', 1)).toHaveValue('Various Artists')
  // values that differ are offered to make all the same
  await expect(fill('ALBUM')).toHaveAttribute('placeholder', '多个值')
  await fill('ALBUM').click()
  await shot('fill')
  await page.locator('.te-fill[data-field="ALBUM"] .te-choices button', { hasText: 'Remaster' }).click()
  await expect(cell('ALBUM', 1)).toHaveValue('范特西 (Remaster)')
  await page.keyboard.press('Control+z')
  await expect(fill('ALBUM')).toHaveAttribute('placeholder', '多个值')
  // twice Ctrl+S: look, then write; the cursor comes back to its cell
  await cell('GENRE', 1).click()
  await page.keyboard.press('Control+s')
  await expect(bar.locator('.te-review-list')).toContainText('Various Artists')
  await page.keyboard.press('Control+s')
  await expect(bar).toHaveCount(0)
  await expect(cell('GENRE', 1)).toBeFocused()
  const tags = await tagsOf('1-02 双截棍.wav')
  assert.deepEqual([tags.ALBUMARTIST, tags.COMPILATION, tags.ALBUM], [['Various Artists'], ['1'], beforeWhole.ALBUM])
})

await step('all tags of one song', async () => {
  await page.locator('.te-row[data-path] .te-name button').first().click()
  await expect(page.locator('.te-scope')).toContainText('WAV')
  await page.fill('.te-add input', 'composer')
  await page.fill('.te-add-value input', '周杰伦')
  await page.keyboard.press('Enter')
  await expect(field('COMPOSER')).toHaveValue('周杰伦')
  await shot('one')
  // the panel goes along with the cursor
  await cell('TITLE', 1).click()
  await expect(page.locator('.te-scope strong')).toHaveText(await cell('TITLE', 1).inputValue())
  // the review takes single tags back
  await page.keyboard.press('Control+s')
  await bar.locator('.te-review-file li button').click()
  await expect(bar).toHaveCount(0)
  await tool('其他标签').click()
  await expect(page.locator('.te-inspector')).toHaveCount(0)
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
  await fill('GENRE').fill('Liner 测试流派')
  await page.locator('.te-crumbs button', { hasText: '音乐库' }).click()
  await expect(page.locator('.te-folder', { hasText: '周杰倫' }).locator('.te-dot')).toBeVisible()
  await expect(bar).toContainText('2 个文件')
  // to another page and back
  await page.locator('.sidebar a', { hasText: '唱片柜' }).click()
  await page.waitForURL(/\/cabinet/)
  await page.goBack()
  await expect(bar).toContainText('2 个文件')
  await page.goBack()
  await expect(fill('GENRE')).toHaveValue('Liner 测试流派')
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
  await expect(cell('TITLE', 0, phone)).toBeVisible()
  await shot('phone', phone)
  await cell('TITLE', 0, phone).fill('电话')
  await expect(phone.locator('.te-review')).toContainText('1 个文件')
  await phone.locator('.te-row[data-path] .te-name button').first().click()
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

await step('edit page entry', async () => {
  // Navidrome reads dev/music, Liner edits a copy elsewhere: matched by the paths' tails
  const desk = await open({ width: 1440, height: 900 })
  await login(desk)
  const { albums } = await (await desk.request.get(base + '/api/albums?type=alphabeticalByName&size=500')).json()
  const album = albums.find((a) => a.name === '范特西')
  assert.ok(album, '范特西 is in the library')
  await desk.goto(base + '/album/' + encodeURIComponent(album.id))
  // the album's own page leads to the edit page and has nothing on music files itself
  await expect(desk.locator('.album-tools button')).toHaveText(['歌词', '纸品管理', '编辑'])
  await expect(desk.locator('.album-tools a')).toHaveCount(0)
  await shot('album-page', desk)
  await desk.locator('.album-tools button', { hasText: '编辑' }).click()
  await desk.locator('.edit-nav a[href="#ed-files"]').click()
  const files = desk.locator('#ed-files')
  await files.locator('button', { hasText: '写回音乐文件' }).click()
  await expect(desk.locator('.writeback .wb-actions')).toBeVisible()
  await desk.locator('.writeback .pick-head .icon-btn').click()
  await expect(desk.locator('.writeback')).toHaveCount(0)
  await desk.waitForTimeout(700)
  await shot('edit-files', desk)
  await desk.setViewportSize({ width: 390, height: 844 })
  await files.scrollIntoViewIfNeeded()
  await shot('edit-files-phone', desk)
  await desk.setViewportSize({ width: 1440, height: 900 })
  await files.locator('button', { hasText: '打开标签编辑器' }).click()
  await desk.waitForURL((u) => u.pathname === '/tags' && u.searchParams.get('p') === FOLDER)
  await expect(desk.locator('.te-grid')).toBeVisible()
  await shot('from-album', desk)
  await desk.click('.te-top a.icon-btn[aria-label="返回"]')
  await desk.waitForURL((u) => u.pathname === '/album/' + album.id + '/edit')
})

await step('to the next folder by keyboard', async () => {
  const { dirs } = await dir('')
  const at = dirs.findIndex((d) => d.name === '周杰倫')
  const [from, to] = at > 0 ? [dirs[at], dirs[at - 1]] : [dirs[at], dirs[at + 1]]
  const desk = await open({ width: 1440, height: 900 })
  await login(desk)
  await desk.goto(base + '/tags?p=' + encodeURIComponent(from.path))
  await expect(desk.locator('.te-folder', { hasText: '范特西' })).toBeVisible()
  await desk.keyboard.press(at > 0 ? 'Alt+ArrowUp' : 'Alt+ArrowDown')
  await desk.waitForURL((u) => u.searchParams.get('p') === to.path)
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
  await expect(cell('TITLE', 0, desk)).toHaveAttribute('placeholder', 'インタリオ')
  const names = desk.locator('.te-issue', { hasText: '用文件名补全' })
  await expect(names).toContainText('2')
  await shot('untagged', desk)
  // editing an untagged file fills its track and title from the name
  await cell('ALBUM', 1, desk).fill('Intaglio')
  await expect(cell('TITLE', 1, desk)).toHaveValue('灰色')
  await expect(cell('TRACKNUMBER', 1, desk)).toHaveValue('2')
  await names.click()
  await expect(cell('TITLE', 0, desk)).toHaveValue('インタリオ')
  await expect(cell('TRACKNUMBER', 0, desk)).toHaveValue('1')
  await expect(names).toHaveCount(0)
  // a shift-click ticks a range, and the first row fills in those
  await name(0, desk).click()
  await expect(desk.locator('.te-row.fill')).toContainText('勾选的 1 首')
  await fill('GENRE', desk).fill('J-Pop')
  await expect(cell('GENRE', 0, desk)).toHaveValue('J-Pop')
  await expect(cell('GENRE', 1, desk)).toHaveValue('')
  await name(1, desk).click({ modifiers: ['Shift'] })
  await expect(desk.locator('.te-row.fill')).toContainText('勾选的 2 首')
  await shot('untagged-filled', desk)
})

await finish()
