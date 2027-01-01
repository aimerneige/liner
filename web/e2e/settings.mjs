// First-run setup, settings page, roles and avatars on a Liner with an empty
// database:
//   LINER_URL                Liner, started without LINER_NAVIDROME_USER
//   ND_URL, ND_USER, ND_PASS a Navidrome server, as Liner reaches it
// node e2e/settings.mjs out/
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { LOCALE, THEME, base, choose, confirmYes, out } from './lib.mjs'

const env = process.env
mkdirSync(out, { recursive: true })

const browser = await chromium.launch()
const errors = []
async function blank(user, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: LOCALE, colorScheme: THEME })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${user}: ${e.message}`))
  await page.goto(base)
  return page
}
async function open(user, pass, viewport = { width: 1440, height: 900 }) {
  const page = await blank(user, viewport)
  await page.fill('input[autocomplete=username]', user)
  await page.fill('input[type=password]', pass)
  await page.click('.login-card .btn.primary')
  await page.waitForSelector('.shell')
  return page
}
const shot = async (page, name) => {
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/${name}.png` })
}
const status = (page, method, path, body) =>
  page.evaluate(
    async ([m, p, b]) =>
      (await fetch('/api' + p, { method: m, body: b && JSON.stringify(b), headers: { 'Content-Type': 'application/json' } })).status,
    [method, path, body],
  )
const editLinks = (page) => page.locator('button:has-text("编辑"), button:has-text("匹配歌词"), .album-actions button:has-text("歌词")').count()

const ADMIN = 'liner-admin-pass'
const READER = 'mika-password'
const toastText = (page, text) => page.waitForSelector(`.toast:has-text("${text}")`)

// --- first run: create the administrator, then connect Navidrome ---
const admin = await blank('admin')
await admin.waitForSelector('button:has-text("创建并登录")')
const pw = admin.locator('.login-card input[type=password]')
await admin.fill('input[autocomplete=username]', 'Admin')
await pw.nth(0).fill(ADMIN)
await pw.nth(1).fill('something else')
await admin.click('.login-card .btn.primary')
await admin.waitForSelector('.login-error:has-text("不一致")')
await shot(admin, 'setup')
await pw.nth(1).fill(ADMIN)
await admin.click('.login-card .btn.primary')
await admin.waitForSelector('.empty:has-text("还没有连接 Navidrome")')
await shot(admin, 'not-connected')
await admin.click('a:has-text("连接 Navidrome")')
const addr = admin.getByLabel('地址', { exact: true })
const ndPass = admin.getByLabel('Navidrome 密码')
await addr.fill('127.0.0.1:1')
await admin.getByLabel('Navidrome 用户名').fill(env.ND_USER)
await ndPass.fill('wrong')
await admin.click('button:has-text("验证并保存")')
await admin.waitForSelector('.set-error:has-text("无法连接")')
await addr.fill(env.ND_URL + '/app/#/login')
await admin.click('button:has-text("验证并保存")')
await admin.waitForSelector('.set-error:has-text("用户名或密码错误")')
await shot(admin, 'server-error')
await ndPass.fill(env.ND_PASS)
await Promise.all([admin.waitForEvent('load'), admin.click('button:has-text("验证并保存")')])
await admin.waitForSelector('button:has-text("恢复默认")')
assert.equal(await addr.inputValue(), env.ND_URL)
await admin.click('.settings-nav a:has-text("歌词")')
await admin.click('[role=switch][aria-label="网易云歌词"]')
await admin.waitForSelector('.set-link')
await shot(admin, 'lyrics')
await admin.click('.set-link')
await admin.waitForSelector('.set-link', { state: 'detached' })
await admin.click('.sidebar a:has-text("专辑")')
await admin.waitForSelector('.acard')

// --- add a read-only user ---
await admin.goto(`${base}/settings/users`)
await admin.getByLabel('用户名').fill('Mika')
await admin.getByLabel('密码', { exact: true }).fill(READER)
await admin.click('button:has-text("添加用户")')
const row = admin.locator('.set-user', { hasText: 'Mika' })
await row.waitFor()
assert.ok(await admin.locator('.set-user', { hasText: 'Admin' }).locator('.ui-select').isDisabled())
const reader = await open('mika', READER)
await reader.waitForSelector('.acard')

// --- own account: avatar ---
await admin.click('.side-user')
await admin.waitForSelector('.set-profile')
await admin.setInputFiles('input[type=file]', {
  name: 'me.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await admin.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 900
      c.height = 600
      const g = c.getContext('2d')
      g.fillStyle = '#e0457b'
      g.fillRect(0, 0, 900, 600)
      g.fillStyle = '#ffd166'
      g.arc(450, 300, 180, 0, 7)
      g.fill()
      return c.toDataURL().split(',')[1]
    }),
    'base64',
  ),
})
await admin.waitForSelector('dialog[open]')
await shot(admin, 'avatar-crop')
assert.equal(await admin.locator('dialog[open] .cut-line').count(), 0, 'avatars are always square')
await admin.locator('dialog[open] .btn.primary').last().click()
await admin.waitForSelector('.set-profile .avatar img')
await admin.waitForSelector('.side-user .avatar img')
const px = await admin.evaluate(async () => {
  const i = document.querySelector('.set-profile .avatar img')
  await i.decode()
  return [i.naturalWidth, i.naturalHeight]
})
assert.deepEqual(px, [512, 512])
await shot(admin, 'account')

// --- a read-only user sees neither editing nor administration ---
await reader.click('.acard-art >> nth=0')
await reader.waitForSelector('.track')
assert.equal(await editLinks(reader), 0)
assert.equal(await reader.locator('.track [aria-label^="编辑《"]').count(), 0)
assert.equal(await reader.locator('button[aria-label="收藏"]').count(), 0)
const album = reader.url().split('/').pop()
await shot(reader, 'reader-album')
await reader.click('.track >> nth=0')
await reader.click('.sidebar button:has-text("正在播放")')
await reader.waitForSelector('.dock')
assert.equal(await reader.locator('.dock :is([title="编辑歌词 (L)"], [data-tip="编辑歌词 (L)"])').count(), 0)
// A slow first render can leave the idle player controls hidden: wake them
// with real movement, then click once they are shown.
await reader.mouse.move(700, 600)
await reader.mouse.move(720, 830, { steps: 4 })
await reader.locator('.dock :is([title="设置 (S)"], [data-tip="设置 (S)"])').click({ trial: true })
await reader.locator('.dock :is([title="设置 (S)"], [data-tip="设置 (S)"])').click()
// the drawer holds lyric effects only; timing and karaoke live on the settings page
assert.equal(await reader.locator('.drawer .sec-title:has-text("同步校准")').count(), 0)
assert.equal(await reader.locator('.drawer button:has-text("优先伴奏音轨")').count(), 0)
await reader.click('.drawer button:has-text("更多设置")') // closes Now Playing
await reader.waitForURL('**/settings/playback')
await reader.waitForSelector('.np', { state: 'detached' })
// no lyrics editor, no AI translation, no model settings
assert.equal(await status(reader, 'POST', '/songs/test/lyrics/translations/en/ai', {}), 403)
assert.equal(await status(reader, 'POST', '/lyrics/translate', { lines: ['a'], lang: 'en' }), 403)
assert.equal(await status(reader, 'GET', '/lyrics/library'), 403)
assert.equal(await status(reader, 'PUT', '/settings/llm', {}), 403)
await reader.goto(`${base}/lyrics/test`)
await reader.waitForSelector('.empty')
assert.equal(await reader.locator('.lyrics-editor').count(), 0)
await reader.goto(`${base}/cabinet`)
await reader.waitForSelector('.spine')
assert.equal(await reader.locator('button:has-text("整理唱片柜")').count(), 0)
await reader.goto(`${base}/album/${album}/edit`)
await reader.waitForSelector('.empty')
await reader.goto(`${base}/settings/server`) // not theirs: falls back to the first section
await reader.waitForURL('**/settings/account')
await reader.waitForSelector('.settings-nav a.on')
assert.equal(await reader.locator('.settings-nav a').count(), 5)
// whoever reports a problem can say which version this is
await reader.click('.settings-nav a:has-text("关于")')
const { version } = await (await reader.request.get(`${base}/api/auth/me`)).json()
assert.match(version, /^(\d+\.\d+\.\d+|dev)/)
await reader.waitForSelector(`.settings-body .set-row:has-text("Liner ${version}")`)
await shot(reader, 'about')
assert.equal(await status(reader, 'PUT', `/albums/${album}/meta`, { title: 'x' }), 403)
assert.equal(await status(reader, 'GET', '/settings'), 403)

// --- roles ---
await admin.goto(`${base}/settings/users`)
await choose(row.locator('.ui-select'), 'admin')
await toastText(admin, '已保存')
await reader.goto(`${base}/album/${album}`)
await reader.waitForSelector('.track')
assert.equal(await editLinks(reader), 2)
await choose(row.locator('.ui-select'), 'readonly')
await admin.waitForTimeout(300)
assert.equal(await status(reader, 'GET', '/settings'), 403)

// --- signed-in devices ---
const [second, third] = [await open('MIKA', READER), await open('MIKA', READER)]
await reader.goto(`${base}/settings/account`)
await reader.waitForSelector('.set-device')
assert.equal(await reader.locator('.set-device').count(), 1) // the others are folded away
await shot(reader, 'devices-folded')
await reader.click('.set-others .ui-disclosure-head')
await reader.waitForSelector('.set-others .set-device')
const devices = await reader.locator('.set-device').count()
assert.ok(devices >= 3)
assert.equal(await reader.locator('.set-device .chip:has-text("当前浏览器")').count(), 1)
await shot(reader, 'devices')
await reader.locator('.set-device').nth(1).locator('button').click()
await toastText(reader, '已退出设备')
assert.equal(await reader.locator('.set-device').count(), devices - 1)
const statuses = [await status(second, 'GET', '/auth/me'), await status(third, 'GET', '/auth/me')]
assert.deepEqual(statuses.sort(), [200, 401])
await open('MIKA', READER)
await reader.reload()
await reader.click('button:has-text("全部退出")')
await reader.click('[role=alertdialog] .danger-solid')
await reader.waitForFunction(() => document.querySelectorAll('.set-device').length === 1)
for (const p of [second, third]) assert.equal(await status(p, 'GET', '/auth/me'), 401)
assert.equal(await status(reader, 'GET', '/auth/me'), 200)

// --- API tokens ---
await reader.getByLabel('用途，例如「桌面小屏幕」').fill('屏幕')
await reader.click('button:has-text("创建令牌")')
const token = await reader.locator('.set-token').inputValue()
assert.match(token, /^liner_/)
await shot(reader, 'tokens')
const v1 = async (path) => (await fetch(`${base}/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` } })).status
assert.equal(await v1('/albums'), 200)
assert.equal(await v1(`/albums/${album}/cover?size=128`), 200)
await reader.reload()
await reader.waitForSelector('.set-device:has-text("屏幕")')
assert.equal(await reader.locator('.set-token').count(), 0)
await reader.locator('.set-device:has-text("屏幕") button').click()
await reader.click('[role=alertdialog] .danger-solid')
await toastText(reader, '已删除令牌')
assert.equal(await v1('/albums'), 401)

// --- passwords ---
await reader.getByLabel('当前密码').fill('not it')
await reader.getByLabel('新密码（至少 8 个字符）').fill(READER + '2')
await reader.getByLabel('再次输入密码').fill(READER + '2')
await reader.click('button:has-text("修改密码")')
await reader.waitForSelector('.set-error:has-text("当前密码错误")')
await reader.getByLabel('当前密码').fill(READER)
await reader.click('button:has-text("修改密码")')
await toastText(reader, '密码已修改')
await shot(reader, 'reader-account')
await row.locator('[aria-label="重设密码"]').click()
await row.locator('input[type=password]').fill(READER + '3')
await shot(admin, 'users')
await row.locator('button:has-text("保存")').click()
await toastText(admin, '已重设密码')
assert.equal(await status(reader, 'GET', '/auth/me'), 401)
await open('MIKA', READER + '3')

// --- interface / playback ---
await admin.click('.settings-nav a:has-text("播放")')
await admin.waitForSelector('.seg button:has-text("均衡")')
assert.equal(await admin.locator('.settings-body >> text=AI 翻译').count(), 0) // the model has a section of its own
await admin.click('.seg button:has-text("均衡")')
assert.equal(await admin.evaluate(() => JSON.parse(localStorage.getItem('lumina-settings')).state.settings.perf), 'balanced')
await admin.click('.seg button:has-text("算法消除人声")')
assert.equal(await admin.evaluate(() => JSON.parse(localStorage.getItem('lumina-settings')).state.settings.ktvMode), 'algorithm')
await admin.waitForSelector('button:disabled:has-text("没有个人偏移")')
await shot(admin, 'playback')
await admin.click('.settings-nav a:has-text("界面")')
const theme = () => admin.evaluate(() => document.documentElement.dataset.theme)
assert.equal(await theme(), THEME)
await admin.click('.seg button:has-text("亮色")')
assert.equal(await theme(), 'light')
await admin.reload()
await admin.waitForSelector('.seg button.on:has-text("亮色")')
assert.equal(await theme(), 'light')
await shot(admin, 'interface-light')
await admin.click('.seg button:has-text("跟随系统")')
assert.equal(await theme(), THEME)
await choose(admin.locator('.settings-body .lang-switch-select'), 'en')
await admin.waitForSelector('h1:has-text("Settings")')
await choose(admin.locator('.settings-body .lang-switch-select'), 'zh-CN')

// --- phone ---
const phone = await open('admin', ADMIN, { width: 390, height: 844 })
await phone.click('.sidebar a:has-text("设置")')
for (const s of ['account', 'server', 'online', 'lyrics', 'ai', 'collection', 'users', 'releases', 'writeback']) {
  await phone.goto(`${base}/settings/${s}`)
  await phone.waitForSelector('.set-card .set-row, .set-card .set-user')
  const over = await phone.evaluate(() => document.querySelector('#main-scroll').scrollWidth - document.querySelector('#main-scroll').clientWidth)
  assert.equal(over, 0, `${s} scrolls sideways`)
  await shot(phone, `phone-${s}`)
}

// --- delete ---
await admin.goto(`${base}/settings/users`)
await row.locator('[aria-label="删除用户"]').click()
await confirmYes(admin)
await row.waitFor({ state: 'detached' })

assert.deepEqual(errors, [])
console.log('settings e2e ok')
await browser.close()
