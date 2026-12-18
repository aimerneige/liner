// The style of generated sheets: the browser's default in the settings, an
// album's own choice in its editor, and both on the printed case.
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
const select = async (label, option) => {
  await page.locator(`.ui-select[aria-label="${label}"]`).click()
  await page.locator('.ui-select-pop [role=option]', { hasText: option }).first().click()
}
const back = () => page.locator('.edit-preview [data-mesh=backInlay]').evaluate((img) => decodeURIComponent(img.src))
const until = (mark, there = true) => page.waitForFunction(
  ([mark, there]) => decodeURIComponent(document.querySelector('.edit-preview [data-mesh=backInlay]')?.src ?? '').includes(mark) === there, [mark, there])

await login(page)
await page.locator('.acard', { hasText: 'STRAY SHEEP' }).locator('.acard-art').click()
await page.waitForSelector('.album-page')
const id = page.url().split('/album/')[1]
const edit = async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await page.waitForSelector('.ed-case-types')
}

await step('default style', async () => {
  await edit()
  assert.ok(!(await back()).includes('data-print="halftone"'), 'geometric to begin with')
  await page.goto(`${base}/settings/interface`)
  await page.getByRole('button', { name: '网点印刷' }).or(page.getByRole('radio', { name: '网点印刷' })).first().click()
  await shot('01-settings')
  await edit()
  await until('data-screen=')
  // the cover of STRAY SHEEP is red: its case takes the colour without having been on the shelf
  await page.waitForFunction(() => {
    const [r, g, b] = (document.querySelector('.edit-preview .jc-stage').style.getPropertyValue('--case-bg').match(/[\da-f]{2}/gi) ?? []).map((v) => parseInt(v, 16))
    return r > g + 40 && r > b + 40
  })
})

await step('screen and own style', async () => {
  await select('网屏', '线条')
  await until('data-screen="lines"')
  await page.locator('.ui-select[aria-label="网屏"]').scrollIntoViewIfNeeded()
  await shot('02-editor')
  await select('纸品风格', '几何图形')
  await until('data-print="halftone"', false)
  assert.equal(await page.locator('.ui-select[aria-label="网屏"]').count(), 0, 'the geometric style has patterns instead')
  await page.locator('.ui-select[aria-label="生成图案"]').waitFor()
})

await step('other styles', async () => {
  for (const [name, mark] of [['母带记录', 'tape'], ['年轮', 'rings'], ['光晕', 'glow'], ['和纸纹样', 'washi']]) {
    await select('纸品风格', name)
    await until(`data-print="${mark}"`)
    assert.equal(await page.locator('.ui-select[aria-label="生成图案"]').count(), mark === 'washi' ? 1 : 0)
  }
  await select('生成图案', '龟甲')
  await until('data-pattern="kikko"')
})

await step('every case type', async () => {
  await select('纸品风格', '网点印刷')
  for (const [i, type] of ['jewel', 'slim', 'fatbox', 'digipak', 'sleeve'].entries()) {
    await page.locator('.ed-case-type').nth(i).click()
    await until(`data-case="${type}"`)
  }
  await page.locator('.ed-sheets').scrollIntoViewIfNeeded()
  await shot('03-sheets')
})

await step('kept', async () => {
  await page.waitForTimeout(1200)
  await edit()
  await until('data-case="sleeve"')
  assert.ok((await back()).includes('data-print="halftone"'))
})

await finish()
