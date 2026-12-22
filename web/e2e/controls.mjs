// Liner's own dropdown and confirm dialog (components/Select.tsx,
// components/ConfirmDialog.tsx): mouse, keyboard and both themes.
//   LINER_PASS=... node e2e/controls.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, choose, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)

const sort = page.locator('.page-head .ui-select')
const pop = page.locator('.ui-select-pop')

await step('mouse', async () => {
  await sort.click()
  await pop.waitFor()
  assert.equal(await sort.getAttribute('aria-expanded'), 'true')
  assert.equal(await pop.locator('[aria-selected=true]').count(), 1)
  await shot('select-open')
  // a click elsewhere closes it and changes nothing
  const before = await sort.textContent()
  await page.mouse.click(700, 600)
  await pop.waitFor({ state: 'detached' })
  assert.equal(await sort.textContent(), before)
  await choose(sort, 'alphabeticalByName')
  assert.equal(await sort.textContent(), '专辑名')
})

await step('keyboard', async () => {
  await sort.focus()
  await page.keyboard.press('ArrowDown')
  await pop.waitFor()
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await pop.waitFor({ state: 'detached' })
  assert.equal(await sort.textContent(), '最近添加')
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ui-select')), true)
  // Escape closes without picking
  await page.keyboard.press('Enter')
  await pop.waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await pop.waitFor({ state: 'detached' })
  assert.equal(await sort.textContent(), '最近添加')
})

await step('confirm', async () => {
  await page.click('.acard-art >> nth=0')
  await page.waitForSelector('.album-page')
  const id = page.url().split('/album/')[1]
  await page.goto(`${base}/album/${id}/edit`)
  const rematch = page.locator('button:has-text("全部重新匹配")')
  await rematch.scrollIntoViewIfNeeded()
  await rematch.click()
  const modal = page.locator('.confirm-modal')
  await modal.waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), '确定')
  await page.waitForTimeout(300)
  await shot('confirm')
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  // the editor is still there: Escape went to the dialog only
  await rematch.waitFor()
  await rematch.click()
  await modal.waitFor()
  await modal.locator('.btn:has-text("取消")').click()
  await modal.waitFor({ state: 'detached' })
  // the label numbers the discs when there are several
  const disc = page.locator('.field:text-matches("^(光盘|DISC \\d+ )类型") .ui-select').first()
  await disc.scrollIntoViewIfNeeded()
  await disc.click()
  await pop.waitFor()
  await shot('select-editor')
  await page.keyboard.press('Escape')
})

await finish()
