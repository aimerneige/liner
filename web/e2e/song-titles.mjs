// Run against the throwaway library in scripts/e2e.sh. Edits Liner metadata.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, errors, step, shot, finish } = await start()
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const album = (await get('albums')).albums.find((a) => a.songCount >= 2)
const path = 'albums/' + album.id
const [first, second] = (await get(path)).discs.flatMap((d) => d.tracks)
const alias = 'Liner 夜曲 42'
const shuffle = page.locator('.pb-controls [aria-label="随机播放"]')
const editor = page.locator('#ed-titles')
const inputs = editor.locator('input')
const save = editor.locator('.primary')
await step('rename', async () => {
  await page.goto(base + '/album/' + album.id)
  await page.locator('.track').nth(1).click()
  await expect(page.locator('.pb-title')).toHaveText(second.title)
  await shuffle.click()
  await page.locator('.album-actions button:has-text("编辑")').click()
  await page.locator('.edit-nav a[href="#ed-titles"]').click()
  await expect(inputs.first()).toHaveValue(first.title)
  await inputs.first().fill('  ' + alias + '  ')
  await inputs.nth(1).fill('第二首')
  await save.click()
  await expect(page.locator('.pb-title')).toHaveText('第二首')
  await shuffle.click()
  await expect(page.locator('.pb-title')).toHaveText('第二首')
  await page.locator('.pb-right [aria-label="曲目列表"]').click()
  await expect(page.locator('.q-title').first()).toHaveText(alias)
  await expect(page.locator('.q-item.current .q-title')).toHaveText('第二首')
  await page.keyboard.press('Escape')
  await expect(inputs.first()).toHaveValue(alias)
  assert.equal(await page.evaluate(() => navigator.mediaSession.metadata.title), '第二首')
  assert.equal(await page.evaluate(() => window.__engine.audio.paused), false)
  assert.equal((await get('songs/' + first.id)).originalTitle, first.title)
  const results = await get('search?q=' + encodeURIComponent(alias))
  assert.equal(results.songs[0].id, first.id)
  assert.equal(results.songs[0].title, alias)
  const nd = new URL('/rest/getSong', process.env.ND_URL)
  nd.search = new URLSearchParams({ id: first.id, u: process.env.ND_USER, p: process.env.ND_PASS, c: 'e2e', v: '1.16.1', f: 'json' })
  const upstream = await (await fetch(nd)).json()
  assert.equal(upstream['subsonic-response'].song.title, first.title)
  await editor.scrollIntoViewIfNeeded()
  await shot('saved')
})
await step('restore', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(inputs.first()).toHaveValue(alias)
  await expect(inputs.nth(1)).toHaveValue('第二首')
  await editor.scrollIntoViewIfNeeded()
  await shot('phone')
  await inputs.first().fill('')
  await inputs.nth(1).fill('')
  await save.click()
  await expect(page.locator('.pb-title')).toHaveText(second.title)
  await expect(inputs.nth(1)).toHaveValue(second.title)
  assert.equal((await get('songs/' + first.id)).originalTitle, undefined)
  assert.equal((await get('search?q=' + encodeURIComponent(alias))).songs.length, 0)
})
const pick = async (trigger, option) => {
  await trigger.click()
  await page.getByRole('option', { name: option, exact: true }).click()
}
const tab = (name) => editor.getByRole('tab', { name: new RegExp('^' + name) })
const star = (i) => editor.locator('.ed-title-row button').nth(i)
const song = async () => get('songs/' + first.id)
await step('languages', async () => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.reload()
  await pick(editor.getByRole('button', { name: '添加语言' }), '日语')
  // a tracklist copied from a web page fills the songs from here on
  await inputs.first().focus()
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '01\t花の塔\t4:13\n02\t夜明け\t3:20')
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(inputs.first()).toHaveValue('花の塔')
  await expect(inputs.nth(1)).toHaveValue('夜明け')
  await editor.getByRole('button', { name: '整张专辑显示「日语」' }).click()
  await pick(editor.getByRole('button', { name: '添加语言' }), '英语')
  await inputs.first().fill('Tower of Flower')
  await editor.scrollIntoViewIfNeeded()
  await shot('languages')
  await save.click()
  await expect(page.locator('.pb-title')).toHaveText('夜明け')
  assert.deepEqual((await song()).titles, { ja: '花の塔', en: 'Tower of Flower' })
  assert.equal((await song()).titleLang, 'ja')
  // a title that is not shown is found as well
  assert.equal((await get('search?q=of%20flower')).songs[0].title, '花の塔')
})
await step('second title', async () => {
  await page.goto(base + '/album/' + album.id)
  const row = page.locator('.track').first()
  await expect(row.locator('.track-title')).toHaveText('花の塔')
  await expect(row.locator('.track-second')).toHaveText('Tower of Flower')
  await shot('album')
  await page.goto(base + '/settings/interface')
  await pick(page.getByRole('button', { name: '其他语言的歌名' }), '不显示')
  await shot('setting')
  await page.goto(base + '/album/' + album.id)
  await expect(row.locator('.track-title')).toHaveText('花の塔')
  await expect(row.locator('.track-second')).toHaveCount(0)
  await page.evaluate(() => localStorage.removeItem('liner.secondTitle'))
})
await step('one song in another language, and the file', async () => {
  await page.goto(base + '/album/' + album.id + '/edit#ed-titles')
  await tab('英语').click()
  await star(0).click()
  await save.click()
  await expect.poll(async () => (await song()).title).toBe('Tower of Flower')
  await expect(star(0)).toHaveAttribute('aria-pressed', 'true')
  await tab('文件中的歌名').click()
  await expect(inputs.first()).toHaveValue(first.title)
  await expect(inputs.first()).toHaveAttribute('readonly', '')
  await editor.getByRole('button', { name: '整张专辑显示「文件中的歌名」' }).click()
  await save.click()
  await expect.poll(async () => (await song()).title).toBe(first.title)
  await expect(page.locator('.pb-title')).toHaveText(second.title)
  assert.equal(Object.keys((await song()).titles).length, 2)
})
await step('VGMdb is off until it is turned on', async () => {
  const find = editor.getByRole('button', { name: '查找其他语言的歌名' })
  const dialog = page.getByRole('dialog', { name: '查找其他语言的歌名' })
  assert.equal((await page.request.get(base + '/api/' + path + '/titles/vgmdb?no=1')).status(), 501)
  const discs = [
    { album: '8', disc: '0a00b402', catalogNo: 'BVCL-1', title: '花の塔 / さユり', named: true },
    { album: '7', disc: '0a00b402', catalogNo: 'X-1', title: 'Something else / Z', named: false },
  ]
  const sets = [
    { lang: 'ja', titles: { [first.id]: '花の塔', [second.id]: '夜明け' } },
    { lang: 'en', titles: { [first.id]: 'Hana no Tou', [second.id]: 'Yoake' } },
  ]
  const anew = { json: { discs: discs.slice(0, 1) } }
  let down = false
  const refetched = (r) => new URL(r.request().url()).searchParams.get('refetch') === '1'
  await page.route('**/titles/vgmdb?*', (r) => r.fulfill(!refetched(r) ? { json: { discs } } : down ? { status: 502, json: { error: 'down' } } : anew))
  await page.route('**/titles/vgmdb/8/*', (r) => r.fulfill({ json: { sets: refetched(r) ? sets : sets.slice(0, 1) } }))
  await find.click()
  await expect(dialog.locator('.tf-row')).toHaveCount(2)
  await page.waitForTimeout(600)
  await shot('find')
  // asking anew: a failure leaves what is shown
  const refetch = dialog.getByRole('button', { name: '重新获取' })
  down = true
  await refetch.click()
  await expect(page.getByText('down', { exact: true })).toBeVisible()
  await expect(dialog.locator('.tf-row')).toHaveCount(2)
  down = false
  await expect.poll(() => errors.findIndex((e) => e.includes('status of 502'))).toBeGreaterThanOrEqual(0)
  errors.splice(errors.findIndex((e) => e.includes('status of 502')), 1)
  await refetch.click()
  await expect(dialog.locator('.tf-row')).toHaveCount(1)
  await dialog.locator('.tf-row button').first().click()
  await expect(dialog.locator('section')).toHaveCount(1)
  await refetch.click()
  await expect(dialog.locator('section')).toHaveCount(2)
  // what was found was labelled wrongly
  await pick(dialog.locator('section').nth(1).getByRole('button'), '罗马字')
  await dialog.locator('section').first().locator('input').uncheck()
  await shot('found')
  await dialog.getByRole('button', { name: '填入所选' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(inputs.first()).toHaveValue('Hana no Tou')
  assert.equal((await song()).titles['ja-Latn'], undefined) // not before it is saved
  await save.click()
  await expect.poll(async () => (await song()).titles['ja-Latn']).toBe('Hana no Tou')
  await page.setViewportSize({ width: 390, height: 844 })
  await editor.scrollIntoViewIfNeeded()
  await shot('phone-languages')
})
await step('remove', async () => {
  for (const lang of ['日语', '英语', '罗马字']) {
    await tab(lang).click()
    await editor.getByRole('button', { name: '删除这一栏' }).click()
  }
  await save.click()
  await expect(save).toBeDisabled()
  await expect.poll(async () => (await song()).titles).toBe(undefined)
})
await step('play from search', async () => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const titles = (await get(path)).discs.flatMap((d) => d.tracks).map((t) => t.title)
  await page.goto(base + '/?q=' + encodeURIComponent(second.title))
  const row = page.locator('.song-row').filter({ hasText: album.name }).filter({ has: page.getByText(second.title, { exact: true }) })
  await row.first().click()
  // the whole album plays, from this song
  await expect(page.locator('.pb-title')).toHaveText(second.title)
  await page.locator('.pb-right [aria-label="曲目列表"]').click()
  await expect(page.locator('.q-title')).toHaveText(titles)
  await expect(page.locator('.q-item.current .q-title')).toHaveText(second.title)
  await shot('track-list')
})
await finish()
