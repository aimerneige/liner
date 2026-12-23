// Romanization by AI, and on the KTV stage. Run with scripts/e2e.sh against a
// throwaway library. The LLM is a fake one started here.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { base, confirmYes, login, start } from './lib.mjs'

const prompts = []
const llm = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const prompt = JSON.parse(body).messages[0].content
    prompts.push(prompt)
    const lines = prompt.split('\n').filter((l) => /^\[\d+\] /.test(l))
    const content = lines.map((_, i) => `[${i + 1}] romaji ${i + 1}`).join('\n')
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
})
await new Promise((ok) => llm.listen(0, '127.0.0.1', ok))

const { page, errors, shot, finish } = await start()
page.setDefaultTimeout(12000)
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const put = async (path, data) => assert.ok((await page.request.put(base + '/api/' + path, { data })).ok(), path)
const album = (await get('albums')).albums.find((a) => a.songCount === 3)
const tracks = (await get('albums/' + album.id)).discs.flatMap((d) => d.tracks)
const lyricsPath = (i) => 'songs/' + tracks[i].id + '/lyrics'
const romaji = async (i) => (await get(lyricsPath(i))).romaji

try {
  await put('settings/llm', { endpoint: `http://127.0.0.1:${llm.address().port}/v1`, model: 'fake', key: 'sk-e2e-not-a-real-key' })
  await put(lyricsPath(0), { content: '[00:00.10]夜の街に光が落ちる\n[00:02.00]Hello again\n[00:03.00]静かな風が頬を撫でた', offsetMs: 0 })
  await put(lyricsPath(1), { content: '[00:01.00]青い空', romaji: '[00:01.00]aoi sora' })
  await put(lyricsPath(2), { content: '[00:01.00]English only' })

  // --- the whole album: only the song that needs it and has none ---
  await page.goto(`${base}/album/${album.id}`)
  await page.click('.album-actions button:has-text("歌词")')
  const dialog = page.locator('.album-lyrics')
  await expect(dialog.locator('.lm-row')).toHaveCount(3)
  await dialog.locator('button:has-text("AI 注罗马音")').click()
  await expect(dialog.locator('.lm-job')).toContainText('完成 1 · 跳过 1 · 失败 0')
  await shot('album')
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /^Romanize[\s\S]*\n\[1\] 夜の街に光が落ちる\n\[2\] Hello again\n/)
  // the line in English gets none
  assert.equal(await romaji(0), '[00:00.100]romaji 1\n[00:02.000]\n[00:03.000]romaji 3')
  assert.equal(await romaji(1), '[00:01.00]aoi sora')
  assert.ok(!(await romaji(2)))

  // --- one song: edit, ask again, by hand, remove ---
  await page.goto(base + '/lyrics/' + tracks[2].id)
  await page.waitForSelector('.le-grid')
  await expect(page.locator('button:has-text("AI 注音")')).toHaveCount(0) // nothing to romanize
  await page.goto(base + '/lyrics/' + tracks[0].id)
  const cell = (n) => page.locator(`.le-cell[aria-label="罗马音 ${n}"]`)
  const save = page.locator('.le-tools .btn.primary')
  await expect(cell(1)).toHaveValue('romaji 1')
  await cell(1).fill('yoru no machi ni hikari ga ochiru')
  await save.click()
  await expect.poll(() => romaji(0)).toContain('[00:00.100]yoru no machi')
  await page.click('button:has-text("AI 注音")')
  await confirmYes(page)
  await expect(cell(1)).toHaveValue('romaji 1')
  await shot('editor')
  await expect.poll(() => romaji(0)).toContain('romaji 1') // saved without a click
  await expect(save).toBeDisabled()
  const group = page.locator('.le-ai[aria-label="罗马音"]')
  await group.locator('button:has-text("手动")').click()
  await page.click('.le-manual button:has-text("复制提示词")')
  await expect(page.locator('.le-manual textarea[readonly]')).toHaveValue(/^Romanize/)
  const asked = prompts.length
  const reply = page.locator('.le-manual textarea:not([readonly])')
  await reply.fill('[1] too few')
  await page.click('.le-manual button:has-text("填入")')
  await expect(page.locator('.set-error')).toContainText('需要 3 行罗马音')
  // the browser logs that refused reply
  await expect.poll(() => errors.filter((e) => e.includes('422')).length).toBe(1)
  errors.splice(errors.findIndex((e) => e.includes('422')), 1)
  await reply.fill('[1] yoru no machi ni hikari ga ochiru\n[2] Hello again\n[3] shizuka na kaze ga hoo o nadeta')
  await page.click('.le-manual button:has-text("填入")')
  await confirmYes(page)
  await expect(cell(3)).toHaveValue('shizuka na kaze ga hoo o nadeta')
  assert.equal(prompts.length, asked)
  await expect.poll(() => romaji(0)).toContain('shizuka')

  // --- KTV shows it under the line, unless switched off ---
  await page.click('.page-head button:has-text("播放")')
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage')
  await page.evaluate(() => document.querySelector('.style-btn').click())
  await page.locator('[data-style="ktv"]').first().evaluate((el) => el.click())
  await page.evaluate(() => {
    window.__engine.pause()
    window.__engine.seek(1)
  })
  await expect(page.locator('.ktv-roman')).toHaveText(['yoru no machi ni hikari ga ochiru'])
  await page.waitForTimeout(1500)
  await shot('ktv')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(800)
  await shot('ktv-phone')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press('s')
  await page.locator('.drawer .toggle:has-text("显示罗马音")').evaluate((el) => el.click())
  await expect(page.locator('.ktv-roman')).toHaveCount(0)

  // --- removing it ---
  await page.goto(base + '/lyrics/' + tracks[0].id)
  await page.click('[aria-label="删除罗马音"]')
  await save.click()
  await expect.poll(() => romaji(0)).toBeFalsy()
} catch (e) {
  await shot('failure')
  throw e
} finally {
  llm.close()
}
await finish()
