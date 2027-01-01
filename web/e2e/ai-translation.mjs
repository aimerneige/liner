// Run with scripts/e2e.sh against a throwaway library. The LLM is a fake one
// started here; Liner's server calls it, the browser never does.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { base, choose, confirmYes, login, start } from './lib.mjs'

// The fake model answers every numbered line with "<lang>:<n>"; the language
// tag is read back from the prompt.
const calls = []
const llm = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const json = JSON.parse(body)
    res.setHeader('Content-Type', 'application/json')
    if (req.url.endsWith(':generateContent')) {
      calls.push({ url: req.url, key: req.headers['x-goog-api-key'], prompt: json.contents[0].parts[0].text })
      res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'OK Gemini' }] }, finishReason: 'STOP' }] }))
      return
    }
    const prompt = json.messages[0].content
    calls.push({ auth: req.headers.authorization, model: json.model, prompt })
    const lang = prompt.match(/\(([A-Za-z-]+)\)|（([A-Za-z-]+)）/)?.slice(1).find(Boolean)
    const lines = prompt.split('\n').filter((l) => /^\[\d+\] /.test(l))
    const content = lang ? lines.map((_, i) => `[${i + 1}] ${lang}:${i + 1}`).join('\n') : 'OK'
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
})
await new Promise((ok) => llm.listen(0, '127.0.0.1', ok))
const endpoint = `http://127.0.0.1:${llm.address().port}/v1/chat/completions`
const key = 'sk-e2e-not-a-real-key'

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

try {
  // --- the administrator sets the model up once, on the server ---
  await page.goto(base + '/settings/ai')
  const llms = page.locator('.llm-form[data-models=llm]') // the image models have a form of their own
  const form = llms.locator('.llm-edit')
  const model = (name) => llms.locator(`.llm-model:has(strong:text-is("${name}"))`)
  const fill = async (url, name, secret) => {
    await form.locator('input[type=url]').fill(url)
    await form.locator('.field:has-text("模型") input').fill(name)
    if (secret) await form.locator('input[type=password]').fill(secret)
    else await expect(form.locator('input[type=password]')).toHaveAttribute('placeholder', /已保存/)
    await form.locator('.btn.primary').click()
    await expect(form).toHaveCount(0)
  }
  // Google's Gemini API, told apart by its address
  await form.locator('button:has-text("Gemini")').click()
  await expect(form.locator('input[type=url]')).toHaveValue(/generativelanguage\.googleapis\.com\/v1beta\/models$/)
  await expect(form.locator('.field:has-text("模型") input')).toHaveValue(/^gemini-/)
  await fill(endpoint.replace('/v1/chat/completions', '/v1beta/models'), 'gemini-fake', 'gemini-e2e-key')
  await model('gemini-fake').locator('button:has-text("测试")').click()
  await expect(llms.locator('.set-ok')).toContainText('OK Gemini')
  assert.equal(calls.at(-1).url, '/v1beta/models/gemini-fake:generateContent')
  assert.equal(calls.at(-1).key, 'gemini-e2e-key')

  // more beside it: another endpoint with its key, and a second model there without typing it again
  await llms.locator('button:has-text("添加模型")').click()
  await fill(endpoint, 'fake-model', key)
  await llms.locator('button:has-text("添加模型")').click()
  await fill(endpoint, 'other-mode', '')
  await llms.locator('[aria-label="编辑 other-mode"]').click()
  await form.locator('input[type=number]').fill('5')
  await shot('settings-edit')
  await fill(endpoint, 'other-model', '')
  await expect(model('other-model')).toContainText('同时请求数 5')
  await expect(model('gemini-fake').locator('input')).toBeChecked() // the first stays the default
  await model('fake-model').locator('input').click()
  await expect(model('fake-model').locator('.chip')).toHaveText('默认')
  await model('fake-model').locator('button:has-text("测试")').click()
  await expect(llms.locator('.set-ok')).toContainText('OK')
  await shot('settings')
  assert.equal(calls.at(-1).auth, 'Bearer ' + key)
  assert.equal(calls.at(-1).model, 'fake-model')
  await llms.locator('[aria-label="移除 gemini-fake"]').click()
  await confirmYes(page)
  await expect(llms.locator('.llm-model')).toHaveCount(2)
  assert.doesNotMatch(JSON.stringify(await get('settings')), /sk-e2e/)
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('sk-e2e')), false)

  // --- the album's lyrics: translate the whole album into English ---
  await page.goto(`${base}/album/${album.id}`)
  await page.waitForSelector('.track')
  await page.click('.album-actions button:has-text("歌词")')
  const dialog = page.locator('.album-lyrics')
  await expect(dialog.locator('.lm-row')).toHaveCount(3)
  // only this album, and until chosen by hand the songs still missing the language
  await expect(dialog.locator('.lm-actions')).toContainText('已选 2 首') // the first has NetEase's Chinese
  await choose(dialog.locator('[aria-label="译为"]'), 'en')
  await expect(dialog.locator('.lm-actions')).toContainText('已选 3 首')
  await shot('album-lyrics')
  await dialog.locator('.lm-actions button:has-text("翻译成")').click()
  await expect(dialog.locator('.lm-job')).toContainText('完成 3')
  await shot('album-lyrics-done')
  // all the models shared the work
  assert.deepEqual([...new Set(calls.slice(-3).map((c) => c.model))].sort(), ['fake-model', 'other-model'])
  assert.equal(await langs(0), 'en* zh-CN')
  assert.equal(await langs(1), 'en*')
  assert.equal(await langs(2), 'en*')
  const en = (await get(lyricsPath(0))).translations[0]
  assert.equal(en.content, '[00:01.120]en:1\n[00:04.500]en:2')
  // the prompt held the vocal lines only
  const prompt = calls.at(-1).prompt
  assert.match(prompt, /into English \(en\)/)
  assert.doesNotMatch(prompt, /roman|00:01/)
  // nothing left to translate into English here
  await expect(dialog.locator('.lm-actions')).toContainText('已选 0 首')
  await expect(dialog.locator('.lm-row .lm-ok')).toHaveCount(3)
  // the song with NetEase's Chinese can still be translated into Chinese by AI
  await choose(dialog.locator('[aria-label="译为"]'), 'zh-CN')
  await expect(dialog.locator('.lm-actions')).toContainText('已选 2 首')
  const rows = dialog.locator('.lm-row > button[aria-pressed]')
  for (let i = 0; i < 3; i++) await rows.nth(i).click() // only the first
  await expect(dialog.locator('.lm-actions')).toContainText('已选 1 首')
  // or only the one chosen
  await choose(dialog.locator('[aria-label="模型"]'), (await get('settings')).llm.models.find((m) => m.model === 'other-model').id)
  await dialog.locator('.lm-actions button:has-text("翻译成")').click()
  await expect(dialog.locator('.lm-job')).toContainText('完成 1')
  assert.equal(calls.at(-1).model, 'other-model')
  assert.equal(await langs(0), 'en* zh-CN zh-CN*')
  assert.equal((await get(lyricsPath(0))).translations[1].content, netease)
  await dialog.locator('[aria-label="关闭"]').first().click()
  await expect(dialog).toHaveCount(0)

  // --- one song, line by line, from its row on the album page ---
  await page.locator('.track').first().hover()
  await page.click(`.track [aria-label="编辑《${tracks[0].title}》的歌词"]`)
  await page.waitForSelector('.le-grid')
  // one translation at a time, whichever the dropdown in its heading names
  const lang = page.locator('.le-grid thead [aria-label="译文语言"]')
  await expect(page.locator('.le-grid thead th')).toHaveCount(4)
  await lang.click()
  await expect(page.locator('.ui-select-pop [role=option]')).toHaveText([/英语 · AI 翻译/, /中文/, /中文.*AI 翻译/])
  await shot('editor-languages')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ui-select-pop')).toHaveCount(0)
  await choose(lang, 'zh-CN')
  await expect(page.locator('.le-cell[aria-label$=" 1"]').last()).toHaveValue('网易翻译')
  await choose(lang, 'en/ai')
  const cell = page.locator('.le-cell[aria-label="英语 · AI 翻译 2"]')
  await expect(cell).toHaveValue('en:2')
  await cell.fill('Edited by hand')
  await choose(page.locator('.le-ai [aria-label="译为"]'), 'ja')
  // another model for now
  const other = (await get('settings')).llm.models.find((m) => m.model === 'other-model').id
  await choose(page.locator('.le-ai [aria-label="模型"]'), other)
  await page.click('.le-ai button:has-text("翻译")')
  await expect(page.locator('.le-cell[aria-label="日语 · AI 翻译 1"]')).toHaveValue('ja:1')
  assert.equal(calls.at(-1).model, 'other-model')
  // saved at once; the edit in the other column is still there, and still not saved
  await expect.poll(() => langs(0)).toBe('en* ja* zh-CN zh-CN*')
  await choose(lang, 'en/ai')
  await expect(cell).toHaveValue('Edited by hand')
  const english = async () => (await get(lyricsPath(0))).translations.find((tr) => tr.lang === 'en').content
  assert.match(await english(), /en:2/)
  await shot('editor-saved')

  // leaving with unsaved edits asks: by link, by going back, and before a tab is switched
  const modal = page.locator('.confirm-modal')
  const stay = async () => {
    await expect(modal).toContainText('修改还没有保存')
    await modal.locator('.btn').first().click()
    await expect(modal).toHaveCount(0)
    assert.match(page.url(), /\/lyrics\//)
    await expect(cell).toHaveValue('Edited by hand')
  }
  await page.click('.le-back')
  await stay()
  await page.goBack()
  await stay()
  await page.click('.le-bar [role="tab"]:has-text("文本")')
  await stay()

  // AI's earlier translation is only overwritten when the user says so
  await choose(page.locator('.le-ai [aria-label="译为"]'), 'en')
  const again = page.locator('.le-ai button:has-text("翻译")').first()
  await again.click()
  await expect(modal).toContainText('已有译文')
  await shot('overwrite')
  await modal.locator('.btn').first().click()
  await expect(cell).toHaveValue('Edited by hand')
  await page.click('.le-tools .btn.primary')
  await expect(page.locator('.le-tools .btn.primary')).toBeDisabled()
  await expect.poll(english).toContain('Edited by hand')
  await choose(page.locator('.le-ai [aria-label="译为"]'), 'en')
  await again.click()
  await confirmYes(page)
  await expect(cell).toHaveValue('en:2')
  await expect.poll(english).toContain('en:2')
  await expect(page.locator('.le-tools .btn.primary')).toBeDisabled()
  await cell.fill('Edited by hand')
  await page.click('.le-tools .btn.primary')
  await expect.poll(english).toContain('Edited by hand')

  // with nothing unsaved it just goes
  await page.click('.le-back')
  await page.waitForSelector('.track')
  await page.goBack()
  await page.waitForSelector('.le-grid')
  // and with something unsaved once agreed to
  await cell.fill('Thrown away')
  await page.goBack()
  await confirmYes(page)
  await page.waitForSelector('.track')
  await page.goForward()
  await expect(cell).toHaveValue('Edited by hand')
  assert.equal(await langs(0), 'en* ja* zh-CN zh-CN*')
  const saved = await get(lyricsPath(0))
  assert.equal(saved.translations.find((tr) => tr.lang === 'en').content, '[00:01.120]en:1\n[00:04.500]Edited by hand')
  assert.equal(saved.translations.find((tr) => tr.lang === 'zh-CN' && !tr.ai).content, netease)
  assert.equal(saved.romaji, '[00:04.50]roman')
  assert.equal(saved.offsetMs, 250)

  // by hand: copy the prompt, paste an AI's reply
  await choose(page.locator('.le-ai [aria-label="译为"]'), 'fr')
  await page.click('.le-ai button:has-text("手动")')
  await page.click('.le-manual button:has-text("复制提示词")')
  // shown to copy as well, for browsers without clipboard access
  await expect(page.locator('.le-manual textarea[readonly]')).toHaveValue(/into French \(fr\)[\s\S]*\[1\] Line 0\n\[2\] Last line$/)
  const before = calls.length
  await page.fill('.le-manual textarea[aria-label^="把提示词"]', '```\n[1] Ligne zéro\n[2] Dernière ligne\n```')
  await page.click('.le-manual button:has-text("填入")')
  await expect(page.locator('.le-cell[aria-label="法语 · AI 翻译 2"]')).toHaveValue('Dernière ligne')
  assert.equal(calls.length, before) // the model was not asked
  await expect.poll(() => langs(0)).toBe('en* fr* ja* zh-CN zh-CN*')

  // a column taken away
  await page.click('.le-grid th button[aria-label^="删除法语"]')
  await page.click('.le-tools .btn.primary')
  await expect.poll(() => langs(0)).toBe('en* ja* zh-CN zh-CN*')

  // as text: the same dropdown, and the language chosen last
  await page.click('.le-bar [role="tab"]:has-text("文本")')
  const textLang = page.locator('.lp-tr-bar [aria-label="译文语言"]')
  await choose(textLang, 'ja/ai')
  await expect(page.locator('.lp-translations textarea')).toHaveValue(/ja:1/)
  await shot('text-languages')
  await page.click('.le-bar [role="tab"]:has-text("逐行对照")')
  await expect(page.locator('.le-cell[aria-label="日语 · AI 翻译 1"]')).toHaveValue('ja:1')

  // --- Now Playing shows the chosen language and switches ---
  await page.click('.page-head button:has-text("播放")')
  await expect(page.locator('.le-back')).toHaveText(album.name)
  await page.click('.pb-art')
  await expect(page.locator('.lumina .stage')).toContainText('网易翻译')
  await expect(page.locator('.ib.tr-lang')).toHaveText('zh-CN')
  const pick = async (key) => {
    await page.mouse.move(300, 300) // the dock hides when nothing moves
    await page.mouse.move(320, 320)
    await choose(page.locator('.ib.tr-lang'), key)
  }
  await expect(page.locator('.np-badge')).toHaveCount(0)
  await pick('zh-CN/ai')
  await expect(page.locator('.ib.tr-lang .ui-select-value svg')).toHaveCount(1)
  await expect(page.locator('.ib.tr-lang')).toHaveText('zh-CN')
  await expect(page.locator('.lumina .stage')).toContainText('zh-CN:1')
  await shot('ai-chinese')
  await pick('en/ai')
  await expect(page.locator('.ib.tr-lang')).toHaveText('en')
  await expect(page.locator('.lumina .stage')).toContainText('Edited by hand')
  await expect(page.locator('.np-badge')).toHaveText('AI 翻译')
  await shot('switched')
  // the drawer leads to the editor
  await page.keyboard.press('l')
  await page.click('.lp button:has-text("打开编辑器")')
  await page.waitForURL('**/lyrics/' + tracks[0].id)
  await page.waitForSelector('.le-grid')
  await page.waitForSelector('.np', { state: 'detached' })
} catch (e) {
  await shot('failure')
  throw e
} finally {
  llm.close()
}
await finish()
