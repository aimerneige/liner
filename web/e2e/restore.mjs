// Scans restored by an image model: setting the model up, one scan and several,
// comparing, taking the result into use and back, and the mark wherever it is
// shown. The model is a fake one started here; only Liner's server calls it.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { base, choose, login, start } from './lib.mjs'

const { page, errors, shot, step, finish } = await start()
page.setDefaultTimeout(15000)
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()

/** a back insert: the two spines beside the back, with a line of text */
const insert = (pxPerMm, text, blur = 0) =>
  page.evaluate(
    ([s, text, blur]) => {
      const c = document.createElement('canvas')
      c.width = 154 * s
      c.height = 118 * s
      const g = c.getContext('2d')
      if (blur) g.filter = `blur(${blur}px)`
      for (const [colour, x, w] of [['#b33a3a', 0, 8], ['#20486e', 8, 138], ['#2f8f5b', 146, 8]]) {
        g.fillStyle = colour
        g.fillRect(x * s, 0, w * s, c.height)
      }
      g.fillStyle = '#fff'
      g.font = `${9 * s}px sans-serif`
      for (let i = 1; i <= 8; i++) g.fillText(`${i}. ${text}`, 16 * s, (8 + i * 12) * s)
      return c.toDataURL('image/png').split(',')[1]
    },
    [pxPerMm, text, blur],
  )
const [poor, other, clean, square] = [await insert(5, 'Track', 2), await insert(5, 'Other', 2), await insert(13, 'Track'), await page.evaluate(() => {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  return c.toDataURL('image/png').split(',')[1]
})]

const asked = []
let answer = clean
let hold // answers wait for this
const model = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', async () => {
    asked.push({ method: req.method, url: req.url, key: req.headers['x-goog-api-key'], body: body && JSON.parse(body) })
    if (req.method === 'POST') await hold
    res.statusCode = answer ? 200 : 503
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: answer } }] }, finishReason: 'STOP' }] }))
  })
})
await new Promise((ok) => model.listen(0, '127.0.0.1', ok))
const endpoint = `http://127.0.0.1:${model.address().port}/v1beta/models`

const album = (await get('albums')).albums.find((a) => a.songCount === 3)
const path = 'albums/' + album.id
const originals = async () => (await get(path + '/originals')).originals
const upload = async (name, data) => {
  const r = await page.request.post(`${base}/api/${path}/originals`, { multipart: { name, file: { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') } } })
  assert.ok(r.ok())
  return r.json()
}
const scan = await upload('背卡.png', poor)
const second = await upload('另一张.png', other)
const use = async (to, form, x, w) => {
  const r = await page.request.post(`${base}/api/${path}/${to}`, { multipart: { ...form, original: String(scan.id), cut: JSON.stringify({ rotation: 0, x, y: 0, w, h: 1 }) } })
  assert.ok(r.ok(), await r.text())
}
await use('assets', { kind: 'back' }, 8 / 154, 138 / 154)
await use('assets', { kind: 'spine' }, 0, 8 / 154)
await use('assets', { kind: 'spine_right' }, 146 / 154, 8 / 154)
await use('booklet', { title: '第一页' }, 8 / 154, 118 / 154)
await page.request.post(`${base}/api/${path}/booklet`, { data: { title: '文字', text: '没有图片的一页' } })

const card = (id) => page.locator(`.orig-card[data-original="${id}"]`)
const prints = `${base}/album/${encodeURIComponent(album.id)}/prints`
const dialog = page.locator('.restore')
const run = (id) => card(id).locator('button:has-text("AI 修复")')

await step('without a model', async () => {
  await page.goto(prints)
  await run(scan.id).click()
  await expect(dialog).toContainText('还没有设置图片模型')
  await dialog.locator('a:has-text("添加图片模型")').click()
  await page.waitForURL(/\/settings\/ai$/)
})

await step('settings', async () => {
  const form = page.locator('.llm-form[data-models=images]')
  await expect(form.locator('input[type=url]')).toHaveValue('https://generativelanguage.googleapis.com/v1beta/models')
  await expect(form.locator('.field:has-text("模型") input')).toHaveValue('gemini-nano-banana-3')
  await expect(form.locator('input[type=number]')).toHaveCount(0)
  await shot('1-settings-new')
  await form.locator('input[type=url]').fill(endpoint)
  await form.locator('input[type=password]').fill('e2e-not-a-real-key')
  await form.locator('.btn.primary').click()
  await expect(form.locator('.llm-model')).toHaveCount(1)
  await form.locator('button:has-text("测试")').click()
  await expect(form.locator('.set-ok')).toContainText('可以使用')
  assert.equal(asked.length, 1)
  assert.deepEqual([asked[0].method, asked[0].url, asked[0].key], ['GET', '/v1beta/models/gemini-nano-banana-3', 'e2e-not-a-real-key'])
  assert.ok(!(await (await page.request.get(base + '/api/settings')).text()).includes('e2e-not-a-real-key'))
  // no model for lyrics came of it
  await expect(page.locator('.llm-form[data-models=llm] .llm-model')).toHaveCount(0)
  await shot('2-settings')
})

let made
await step('restore one', async () => {
  let go
  hold = new Promise((ok) => (go = ok))
  await page.goto(prints)
  await run(scan.id).click()
  await expect(dialog.locator('input[type=radio]')).toHaveCount(2)
  await expect(dialog).toContainText('127.0.0.1')
  await page.waitForTimeout(400)
  await shot('3-dialog')
  await choose(dialog.locator('.ui-select'), '4')
  await dialog.locator('.btn.primary').click()
  await expect(dialog).toHaveCount(0)
  await expect(card(scan.id).locator('.orig-busy')).toBeVisible()
  await expect(run(scan.id)).toBeDisabled()
  await shot('4-running')
  // it goes on without the page
  await page.reload()
  await expect(card(scan.id).locator('.orig-busy')).toBeVisible()
  go()
  await expect(page.locator('.orig-card')).toHaveCount(3)
  await expect(page.locator('.toast')).toContainText('「背卡.png」修复完成')
  made = (await originals()).find((o) => o.ai)
  assert.equal(made.ai.from, scan.id)
  assert.equal(made.width, 154 * 13)
  const sent = asked.at(-1).body
  assert.equal(sent.generationConfig.imageConfig.imageSize, '4K')
  assert.ok(!JSON.stringify(sent.contents).includes(album.name), 'the album is not named')
  await expect(card(made.id)).toContainText('gemini-nano-banana-3 · 重绘')
  await expect(card(made.id).locator('.ai-mark')).toHaveText('AI 修复')
  await expect(card(scan.id).locator('.ai-mark')).toHaveCount(0)
  await shot('5-done')
})

await step('compare', async () => {
  await card(made.id).locator('.orig-view').click()
  const box = page.locator('.orig-lightbox')
  await expect(box.locator('.ai-mark')).toBeVisible()
  await expect.poll(() => box.locator('.orig-pair img').evaluate((i) => i.naturalWidth)).toBe(154 * 13)
  const before = await box.locator('.orig-pair img').boundingBox()
  await shot('6-result')
  await box.locator('button:has-text("看扫描图")').click()
  const pair = box.locator('.orig-pair img')
  await expect(pair).toHaveCount(2)
  await expect.poll(() => pair.nth(1).evaluate((i) => i.naturalWidth)).toBe(154 * 5)
  await expect(pair.nth(0)).toBeHidden()
  const after = await pair.nth(1).boundingBox()
  for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(before[k] - after[k]) < 1.5, `${k}: ${before[k]} ${after[k]}`)
  await expect(box.locator('.ai-mark')).toHaveCount(0)
  await shot('7-scan')
  await box.locator('button:has-text("看修复结果")').click()
  await expect(pair.nth(0)).toBeVisible()
  await pair.nth(0).click()
  await expect(box.locator('.orig-stage.actual')).toBeVisible()
  assert.equal(Math.round((await pair.nth(0).boundingBox()).width), 154 * 13)
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
})

const marked = async () => {
  const d = await get(path)
  return [...d.assets.filter((a) => a.ai).map((a) => a.kind), ...d.booklet.filter((p) => p.ai).map((p) => p.title)].sort()
}

await step('take it into use', async () => {
  assert.deepEqual(await marked(), [])
  await card(made.id).locator('button:has-text("替换扫描图")').click()
  await expect(page.locator('.toast').last()).toContainText('已更换 4 个部位')
  assert.deepEqual(await marked(), ['back', 'spine', 'spine_right', '第一页'])
  await expect(card(scan.id).locator('.orig-uses')).toContainText('未使用')
  await expect(card(made.id).locator('.orig-uses .chip')).toHaveCount(4)
  await shot('8-used')
  await page.goto(`${base}/album/${encodeURIComponent(album.id)}/edit`)
  await expect(page.locator('.ed-sheet[data-sheet=inlay] .ai-mark')).toHaveCount(3)
  await expect(page.locator('#ed-booklet .ed-page .ai-mark')).toHaveCount(1)
  await page.locator('.ed-sheet[data-sheet=inlay]').scrollIntoViewIfNeeded()
  await shot('9-edit')
})

/** the marks anyone who looks at the album sees */
const look = async (p, name) => {
  await p.goto(`${base}/album/${encodeURIComponent(album.id)}`)
  await p.click('button[aria-label*="360°"], button:has-text("360°")')
  await expect(p.locator('.ci .ai-mark')).toContainText('AI 修复：')
  await p.waitForTimeout(800)
  await shot(name + '-case', p)
  await p.keyboard.press('Escape')
  await expect(p.locator('.ci')).toHaveCount(0)
  await p.locator('button[aria-label="歌词本"], button:has-text("歌词本")').first().click()
  await expect(p.locator('.bk-count')).toBeVisible()
  await expect(p.locator('.bk-nav .ai-mark')).toHaveCount(0) // on the cover, which is no scan
  const next = p.locator('.bk-nav button[aria-label="下一页"]')
  const at = await next.boundingBox()
  await p.keyboard.press('ArrowRight')
  await expect(p.locator('.bk-nav .ai-mark')).toHaveText('AI 修复')
  assert.equal(Math.round((await next.boundingBox()).x), Math.round(at.x), 'the buttons stay in place')
  await p.waitForTimeout(900)
  await shot(name + '-booklet', p)
  await p.keyboard.press('Escape')
}
await step('everyone sees the mark', async () => {
  await look(page, '10')
  const r = await page.request.post(base + '/api/users', { data: { username: 'reader', password: 'reader-password', role: 'readonly' } })
  assert.ok(r.ok(), await r.text())
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', colorScheme: 'light' })
  const phone = await context.newPage()
  phone.on('pageerror', (e) => errors.push('phone: ' + e.message))
  await login(phone, 'reader', 'reader-password')
  await look(phone, '11-reader')
  await context.close()
})

await step('back to the scan', async () => {
  await page.goto(prints)
  await card(made.id).locator('button:has-text("换回扫描图")').click()
  await expect(card(made.id).locator('.orig-uses')).toContainText('未使用')
  assert.deepEqual(await marked(), [])
})

await step('several, and failures', async () => {
  answer = ''
  await page.click('.ed-row button:has-text("AI 修复多张")')
  await expect(page.locator('.orig-pick')).toHaveCount(2) // the scans alone
  await page.click(`.orig-pick[data-original="${scan.id}"]`)
  await page.click(`.orig-pick[data-original="${second.id}"]`)
  await page.click('.orig-pick-bar button')
  await expect(dialog).toContainText('2 张扫描图')
  await dialog.locator('input[type=radio]').nth(1).click()
  await shot('12-several')
  await dialog.locator('.btn.primary').click()
  await expect(page.locator('.orig-failed')).toHaveCount(2)
  await expect(page.locator('.orig-failed').first()).toHaveText('修复失败：LLM endpoint answered HTTP 503')
  assert.equal(asked.at(-1).body.generationConfig.imageConfig.task, 'UPSCALE')
  await shot('13-failed')
  // one of another shape can be cut but not simply put in place of the scan
  answer = square
  await run(scan.id).click()
  await dialog.locator('.btn.primary').click()
  await expect(page.locator('.orig-card')).toHaveCount(4)
  await expect(page.locator('.orig-failed')).toHaveCount(1)
  const odd = (await originals()).find((o) => o.ai && o.width === 64)
  await expect(card(odd.id).locator('button:has-text("裁切使用")')).toBeVisible()
  await expect(card(odd.id).locator('button:has-text("替换扫描图")')).toHaveCount(0)
})

await step('phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot('14-phone')
  await run(scan.id).click()
  await page.waitForTimeout(500)
  await shot('15-phone-dialog')
  const box = await dialog.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

model.close()
await finish()
