// Settings page, roles and avatars, against two Navidrome servers:
//   LINER_URL      Liner, started with LINER_NAVIDROME_URL = the first server
//   ND2_URL        the second server, as Liner reaches it
//   LINER_PASS     "admin" on the first server;  ND2_PASS: "admin" on the second
//   READER, READER_PASS   a non-admin account on the first server
// node e2e/settings.mjs out/
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

const env = process.env
const base = env.LINER_URL ?? 'http://127.0.0.1:8080'
const out = process.argv[2] ?? 'shots'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch()
const errors = []
async function open(user, pass, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: 'zh-CN' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${user}: ${e.message}`))
  await page.goto(base)
  await page.fill('input[autocomplete=username]', user)
  await page.fill('input[type=password]', pass)
  await page.click('.login-card .btn.primary')
  await page.waitForSelector('.acard')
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
const editLinks = (page) => page.locator('button:has-text("编辑"), button:has-text("匹配歌词")').count()

const admin = await open('admin', env.LINER_PASS)
const reader = await open(env.READER, env.READER_PASS)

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
const album = reader.url().split('/').pop()
await shot(reader, 'reader-album')
await reader.click('.track >> nth=0')
await reader.click('.sidebar button:has-text("正在播放")')
await reader.waitForSelector('.dock')
assert.equal(await reader.locator('.dock [title="编辑歌词 (L)"]').count(), 0)
await reader.click('.dock [title="设置 (S)"]')
await reader.click('.drawer button:has-text("更多设置")') // closes Now Playing
await reader.waitForURL('**/settings/playback')
await reader.waitForSelector('.np', { state: 'detached' })
await reader.goto(`${base}/cabinet`)
await reader.waitForSelector('.spine')
assert.equal(await reader.locator('button:has-text("整理唱片柜")').count(), 0)
await reader.goto(`${base}/album/${album}/edit`)
await reader.waitForSelector('.empty')
await reader.goto(`${base}/settings/server`) // not theirs: falls back to the first section
await reader.waitForURL('**/settings/account')
assert.equal(await reader.locator('.settings-nav a').count(), 3)
assert.equal(await status(reader, 'PUT', `/albums/${album}/meta`, { title: 'x' }), 403)
assert.equal(await status(reader, 'GET', '/settings'), 403)

// --- roles ---
await admin.click('.settings-nav a:has-text("用户")')
const row = admin.locator('.set-user', { hasText: env.READER })
await row.waitFor()
assert.ok(await admin.locator('.set-user', { hasText: 'admin' }).first().locator('select').isDisabled())
await row.locator('select').selectOption('admin')
await row.locator('.chip:has-text("管理员")').waitFor()
await shot(admin, 'users')
await reader.goto(`${base}/album/${album}`)
await reader.waitForSelector('.track')
assert.equal(await editLinks(reader), 2)
await row.locator('select').selectOption('readonly')
await row.locator('.chip:has-text("只读")').waitFor()

// --- interface / playback ---
await admin.click('.settings-nav a:has-text("播放")')
await admin.click('.seg button:has-text("均衡")')
assert.equal(await admin.evaluate(() => JSON.parse(localStorage.getItem('lumina-settings')).state.settings.perf), 'balanced')
await shot(admin, 'playback')
await admin.click('.settings-nav a:has-text("界面")')
await admin.selectOption('.settings-body .lang-switch-select', 'en')
await admin.waitForSelector('h1:has-text("Settings")')
await admin.selectOption('.settings-body .lang-switch-select', 'zh-CN')

// --- server ---
await admin.click('.settings-nav a:has-text("服务器")')
const addr = admin.locator('input[aria-label="服务器地址"]')
await addr.waitFor()
const first = await addr.inputValue()
await admin.click('[role=switch][aria-label="网易云歌词"]')
await admin.waitForSelector('.set-link')
await shot(admin, 'server')
await addr.fill('127.0.0.1:1')
await admin.click('button:has-text("验证并保存")')
await admin.waitForSelector('.set-error:has-text("无法连接")')
await addr.fill(env.ND2_URL + '/app/#/login')
await admin.click('button:has-text("验证并保存")')
await admin.waitForSelector('.set-error:has-text("当前账号无法登录")')
await shot(admin, 'server-credentials')
await admin.fill('.set-inline input[aria-label="用户名"]', 'admin')
await admin.fill('.set-inline input[type=password]', env.ND2_PASS)
await Promise.all([admin.waitForEvent('load'), admin.click('button:has-text("验证并保存")')])
await admin.waitForSelector('button:has-text("恢复默认")')
assert.equal(await addr.inputValue(), env.ND2_URL)
assert.equal(await status(reader, 'GET', '/auth/me'), 401) // everyone else is signed out
await admin.click('.sidebar a:has-text("专辑")')
await admin.waitForSelector('.acard')

// back to the environment's address
await admin.goto(`${base}/settings/server`)
await admin.click('.set-inline button:has-text("恢复默认")')
await admin.waitForSelector('.set-error')
await admin.fill('.set-inline input[aria-label="用户名"]', 'admin')
await admin.fill('.set-inline input[type=password]', env.LINER_PASS)
await Promise.all([admin.waitForEvent('load'), admin.click('button:has-text("验证并保存")')])
await addr.waitFor()
assert.equal(await addr.inputValue(), first)
await admin.click('.set-link')
await admin.waitForSelector('.set-link', { state: 'detached' })

// --- phone ---
const phone = await open('admin', env.LINER_PASS, { width: 390, height: 844 })
await phone.click('.sidebar a:has-text("设置")')
for (const s of ['account', 'server', 'users']) {
  await phone.goto(`${base}/settings/${s}`)
  await phone.waitForSelector('.set-card .set-row, .set-card .set-user')
  const over = await phone.evaluate(() => document.querySelector('#main-scroll').scrollWidth - document.querySelector('#main-scroll').clientWidth)
  assert.equal(over, 0, `${s} scrolls sideways`)
  await shot(phone, `phone-${s}`)
}

assert.deepEqual(errors, [])
console.log('settings e2e ok')
await browser.close()
