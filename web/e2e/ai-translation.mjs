// Run with scripts/e2e.sh against a throwaway library. Only the LLM is mocked.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, choose, login, start } from './lib.mjs'

const { page, shot, finish } = await start()
page.setDefaultTimeout(12000)
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const album = (await get('albums')).albums.find((a) => a.songCount === 3)
const tracks = (await get('albums/' + album.id)).discs.flatMap((d) => d.tracks)
const lyricsPath = (i) => 'songs/' + tracks[i].id + '/lyrics'
const lyric = (i) => `[00:01.120]<00:01.120>Line <00:02.000>${i}\n[00:04.50]Last line`
const netease = '[00:01.12]网易翻译\n[00:04.50]最后'
for (let i = 0; i < 3; i++) {
  const data = { content: lyric(i), offsetMs: 250, romaji: '[00:04.50]roman', source: 'netease', sourceId: '7' }
  // the first song comes with NetEase's Chinese translation, as a search result would
  if (i === 0) Object.assign(data, { translation: netease, translationLang: 'zh-CN' })
  assert.ok((await page.request.put(base + '/api/' + lyricsPath(i), { data })).ok())
}
const langs = async (i) => ((await get(lyricsPath(i))).translations ?? []).map((tr) => tr.lang + (tr.ai ? '*' : '')).join(' ')

const endpoint = 'https://api.deepseek.com/chat/completions'
const token = 'test-token-not-a-real-key'
const apiCalls = []
const leaks = []
page.on('request', (req) => {
  if (req.url() !== endpoint && JSON.stringify([req.url(), req.headers(), req.postData()]).includes(token)) leaks.push(req.url())
})
await page.route(endpoint, (route) => {
  const req = route.request()
  apiCalls.push({ headers: req.headers(), body: req.postDataJSON() })
  return route.fulfill({ json: { choices: [{ message: { content: '[1] 接口翻译\n[2] 最后一行' } }] } })
})
await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
await page.goto(base + '/album/' + album.id)
await page.locator('.track').first().click()
await page.click('.pb-art')
const edit = async () => {
  await page.keyboard.press('l')
  await page.click('.lp-edit button:has-text("AI 翻译")')
}
const next = async () => page.evaluate(() => document.querySelector('.dock-btns button:last-child').click())
const close = async () => {
  await page.keyboard.press('Escape')
  await page.locator('.lp').waitFor({ state: 'detached' })
}

try {
  await page.waitForSelector('.lumina .stage:has-text("Last line")')
  await expect(page.locator('.lumina .stage')).toContainText('网易翻译')
  await edit()
  // Chinese is taken by NetEase's translation, so English is offered
  const target = page.locator('.ai-translation [aria-label="译为"]')
  await expect(target).toContainText('英语')
  await target.click()
  await expect(page.locator('.ui-select-pop [role=option][data-value="zh-CN"]')).toHaveAttribute('aria-disabled', 'true')
  await page.click('.ui-select-pop [role=option][data-value="en"]')
  await page.click('button:has-text("复制提示词")')
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  assert.match(prompt, /into English \(en\)/)
  assert.match(prompt, /\[1\] Line 0\n\[2\] Last line$/)
  assert.doesNotMatch(prompt, /roman|00:01/)
  await shot('manual')
  // A non-secure LAN origin may have no Clipboard API. Provide selectable text.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.click('button:has-text("复制提示词")')
  await expect(page.locator('.ai-translation textarea[readonly]')).toHaveValue(prompt)
  assert.ok(await page.locator('.lp .drawer-body').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot('mobile-copy')
  await page.setViewportSize({ width: 1440, height: 900 })
  const result = page.locator('.ai-translation textarea').last()
  await result.fill('[1] 缺行')
  await page.click('button:has-text("回写 AI 译文")')
  await expect(page.locator('.ai-error')).toContainText('2 行')
  assert.equal(await langs(0), 'zh-CN')
  await next()
  await page.waitForSelector('.lp-moved')
  await result.fill('[1] 手动翻译\n[2] 最后一行')
  await page.click('button:has-text("回写 AI 译文")')
  await page.waitForSelector('.lp-edit button:has-text("AI 翻译")')
  const saved = await get(lyricsPath(0))
  assert.deepEqual(saved.translations.map(({ lang, content, ai }) => [lang, content, !!ai]), [
    ['en', '[00:01.120]手动翻译\n[00:04.500]最后一行', true],
    ['zh-CN', netease, false],
  ])
  assert.equal(saved.content, lyric(0))
  assert.equal(saved.offsetMs, 250)
  assert.equal(saved.romaji, '[00:04.50]roman')
  assert.equal(await langs(1), '')
  assert.equal(apiCalls.length, 0)

  await page.click('.lp-edit button:has-text("AI 翻译")')
  await page.click('button:has-text("API 设置")')
  await expect(page.locator('.ai-presets [aria-pressed=true]')).toHaveText('OpenAI')
  await page.fill('.ai-settings input[type=password]', 'old-openai-key')
  await page.click('.ai-presets button:has-text("DeepSeek")')
  await expect(page.locator('.ai-settings input[type=password]')).toHaveValue('')
  await expect(page.locator('.ai-settings input[type=url]')).toHaveValue(endpoint)
  await expect(page.locator('.ai-fields input:not([type])')).toHaveValue('deepseek-flash')
  await page.fill('.ai-settings input[type=password]', token)
  await page.check('.ai-auto input')
  // into Japanese from now on, also when playing
  await choose(page.locator('.ai-settings [aria-label="译为"]'), 'ja')
  await shot('configuration')
  await page.click('.ai-settings .btn.primary')
  await expect(target).toContainText('日语')
  await page.click('button:has-text("调用 API 并保存")')
  await expect(page.locator('.lp-edit .chip.accent')).toHaveText('AI 翻译')
  await expect(page.locator('.lp-tr-tabs [role=tab]')).toHaveText(['日语'])
  await page.click('.lp-tabs button:has-text("时间校准")')
  await page.click('.lp-nudges button:has-text("+0.5s")')
  await page.click('.lp-offset .lp-actions .btn')
  await expect.poll(async () => (await get(lyricsPath(1))).offsetMs).toBe(750)
  await close()
  await expect(page.locator('.np-badge')).toHaveText('AI 翻译')
  await expect(page.locator('.lumina .stage')).toContainText('接口翻译')
  await shot('badge')
  assert.equal(apiCalls.length, 1)
  assert.equal(apiCalls[0].headers.authorization, 'Bearer ' + token)
  assert.equal(apiCalls[0].headers.cookie, undefined)
  assert.equal(apiCalls[0].body.model, 'deepseek-flash')
  assert.match(apiCalls[0].body.messages[0].content, /\[1\] Line 1/)
  assert.match(apiCalls[0].body.messages[0].content, /into Japanese \(ja\)/)
  assert.equal(await langs(1), 'ja*')

  await next()
  await expect.poll(() => langs(2), { timeout: 10000 }).toBe('ja*')
  // The fixture wraps back to the first track, now with a human Japanese translation
  const data = { content: lyric(0), translations: [{ lang: 'ja', content: '[00:04.50]人工翻译' }, { lang: 'zh-CN', content: netease }] }
  assert.ok((await page.request.put(base + '/api/' + lyricsPath(0), { data })).ok())
  await next()
  // the interface's language first, and a switch to the other
  await expect(page.locator('.lumina .stage')).toContainText('最后')
  await page.waitForTimeout(3200)
  assert.equal(apiCalls.length, 2)
  assert.equal(await langs(0), 'ja zh-CN')
  await expect(page.locator('.ib.tr-lang')).toHaveText('zh-CN')
  await page.evaluate(() => document.querySelector('.ib.tr-lang').click())
  await expect(page.locator('.lumina .stage')).toContainText('人工翻译')
  await expect(page.locator('.ib.tr-lang')).toHaveText('ja')
  await shot('switched')
  // the AI can still add other languages
  await page.keyboard.press('l')
  await page.waitForSelector('.lp-edit button:has-text("AI 翻译")')
  await expect(page.locator('.lp-tr-tabs [role=tab][aria-selected=true]')).toHaveText('日语')
  await page.waitForTimeout(500)
  await shot('editor')
  await page.keyboard.press('Escape')
  await page.locator('.lp').waitFor({ state: 'detached' })
  // the drawer's setting names the language and remembers the choice
  await page.keyboard.press('s')
  await expect(page.locator('.drawer [aria-label="译文语言"]')).toContainText('日语')
  await page.waitForTimeout(500)
  await shot('drawer')
  await page.keyboard.press('Escape')

  await page.goto(base + '/settings/playback')
  await expect(page.locator('.ai-settings input[type=password]')).toHaveValue(token)
  await expect(page.locator('.ai-presets [aria-pressed=true]')).toHaveText('DeepSeek')
  await page.click('.ai-presets button:has-text("OpenAI")')
  await expect(page.locator('.ai-settings input[type=password]')).toHaveValue('')
  await expect(page.locator('.ai-settings input[type=url]')).toHaveValue('https://api.openai.com/v1/chat/completions')
  await page.click('.ai-settings .btn.ghost')
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('test-token-not-a-real-key')), false)
  assert.deepEqual(leaks, [])
} catch (e) {
  await shot('failure')
  throw e
}
await finish()
