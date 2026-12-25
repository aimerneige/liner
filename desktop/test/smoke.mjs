// Runs the desktop client like a new user: picks a folder, plays songs, edits
// a tag while its song plays, quits, comes back, crashes. It drives the real
// windows with Playwright, in a profile and with music of its own.
//
//   node test/smoke.mjs [executable] [screenshot folder]
//
// Without an executable it runs the working copy (npm run compile first).
import { _electron } from '@playwright/test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const executable = process.argv[2] && resolve(process.argv[2])
const shots = resolve(process.argv[3] ?? join(root, 'out/smoke'))
const windows = process.platform === 'win32'
const work = mkdtempSync(join(tmpdir(), 'liner-smoke-'))
const profile = join(work, 'profile')
// Windows keeps a folder in use from being renamed, so there the music is on a
// drive of its own, which can be taken away as if it were unplugged
const drive = windows && [...'LMNOPQRSTUVW'].map((l) => l + ':').find((d) => !existsSync(d + '\\'))
if (drive) execFileSync('subst', [drive, work])
const music = join(drive ? drive + '\\' : work, 'Müsic 音楽') // paths are not always plain
const unplug = () => (drive ? execFileSync('subst', [drive, '/D']) : renameSync(music, music + ' away'))
const plugIn = () => (drive ? execFileSync('subst', [drive, work]) : renameSync(music + ' away', music))
mkdirSync(shots, { recursive: true })

const os = { win32: 'win', darwin: 'mac' }[process.platform] ?? 'linux'
const bin = !executable
  ? join(root, 'vendor', `${os}-${process.arch}`)
  : os === 'mac'
    ? join(dirname(executable), '../Resources/bin')
    : join(dirname(executable), 'resources/bin')

function song(folder, name, seconds, source, tags, codec) {
  const dir = join(music, folder)
  mkdirSync(dir, { recursive: true })
  const metadata = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`])
  execFileSync(join(bin, windows ? 'ffmpeg.exe' : 'ffmpeg'), [
    '-v', 'error', '-f', 'lavfi', '-i', source, '-t', String(seconds), '-ac', '2', ...metadata, '-c:a', codec, join(dir, name),
  ])
}
// long and incompressible: the whole song does not fit into the player's buffer
song('Noise', '01 Long.flac', 240, 'anoisesrc=r=44100:a=0.05', { title: 'Long', artist: 'Smoke', album_artist: 'Smoke', album: 'Noise', track: 1 }, 'flac')
song('Tones', '01 Apple.m4a', 20, 'sine=440:r=44100', { title: 'Apple', artist: 'Smoke', album_artist: 'Smoke', album: 'Tones', track: 1 }, 'alac')

// what GitHub would answer
const release = (tag, more) => ({ tag_name: tag, html_url: `https://github.com/aimerneige/liner/releases/tag/${tag}`, draft: false, prerelease: false, assets: [{}], ...more })
const releases = createServer((_req, res) =>
  res.end(JSON.stringify([release('v99.0.0'), release('v99.1.0'), release('v99.2.0', { draft: true }), release('v99.3.0-beta.1', { prerelease: true }), release('v99.4.0', { assets: [] })])),
)
await new Promise((r) => releases.listen(0, '127.0.0.1', r))

const problems = []
async function launch() {
  const env = { ...process.env, LINER_DESKTOP_PROFILE: profile, LINER_DESKTOP_RELEASES: `http://127.0.0.1:${releases.address().port}/` }
  delete env.ELECTRON_RUN_AS_NODE
  // containers and CI have neither a sandbox helper nor a graphics card
  const args = process.platform === 'linux' ? ['--no-sandbox', '--enable-unsafe-swiftshader'] : ['--enable-unsafe-swiftshader']
  const app = await _electron.launch({ executablePath: executable, args: executable ? args : [root, ...args], env, timeout: 60_000 })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  return { app, page }
}

/** Liner's and Navidrome's processes of this run. */
function processes() {
  if (windows) {
    const list = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' })
    return list.split('\n').filter((l) => /^"(navidrome|liner-desktop)\.exe"/i.test(l))
  }
  const list = execFileSync('ps', ['-Ao', 'pid=,stat=,args='], { encoding: 'utf8' })
  return list.split('\n').filter((l) => l.includes(bin) && !/^\s*\d+\s+Z/.test(l))
}
/** Playwright waits forever for a program that does not answer. */
const within = (seconds, work) =>
  Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error(`not done after ${seconds} s`)), seconds * 1000).unref())])
async function until(what, ok, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if (await ok()) return
  throw new Error(`never: ${what}`)
}
const json = (page, path, body) =>
  page.evaluate(
    async ([path, body]) => {
      const res = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      return { status: res.status, ...(await res.json()) }
    },
    [path, body],
  )
const album = async (page, name) => {
  const { albums } = await json(page, '/api/albums?type=alphabeticalByName&size=50')
  return json(page, `/api/albums/${albums.find((a) => a.name === name).id}`)
}
const position = (page) => page.evaluate(() => window.__engine.audio.currentTime)
async function play(page, song) {
  await page.evaluate((s) => {
    localStorage.setItem('liner.pos', '0')
    localStorage.setItem('liner.player', JSON.stringify({ queue: [s], index: 0, volume: 0.1, repeat: 'off' }))
  }, song)
  await page.goto(new URL('/', page.url()).href)
  await page.waitForFunction(() => !!window.__engine)
  await page.waitForSelector('.acard')
  await page.waitForTimeout(500)
  await page.keyboard.press('Space')
  await until(`${song.title} plays`, async () => (await position(page)) > 0.5)
}

let app
async function step(name, run) {
  const from = Date.now()
  try {
    await within(180, run())
    console.log(`ok    ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
  } catch (e) {
    console.log(`FAIL  ${name}`)
    // a dialog, as when Liner cannot start, is not in this picture
    await app?.windows()[0]?.screenshot({ path: join(shots, 'fail.png') }).catch(() => {})
    throw e
  }
}

let failed = false
try {
  let page, url
  await step('starts and asks for a music folder', async () => {
    ;({ app, page } = await launch())
    await page.waitForSelector('.login-folder .btn.primary', { timeout: 60_000 })
    await page.screenshot({ path: join(shots, '1-folder.png') })
  })
  await step('reads the folder', async () => {
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, music)
    await page.click('.login-folder .btn.primary')
    await page.waitForSelector('.acard[data-album]', { timeout: 90_000 })
    await until('both albums', async () => (await page.locator('.acard[data-album]').count()) === 2)
    await page.screenshot({ path: join(shots, '2-library.png') })
    url = new URL(page.url()).origin
  })
  await step('keeps other programs out', async () => {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.equal((await fetch(url + '/api/albums')).status, 401)
    assert.equal((await fetch(url + '/api/auth/setup')).status, 404)
  })
  await step('hides accounts and Navidrome', async () => {
    // in a narrow window it is laid out as on a phone
    const { width, height } = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    for (const w of [500, width]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [w, height])
      await page.waitForTimeout(500)
      assert.equal(await page.locator('.avatar, .side-foot, [href="/settings/account"]').count(), 0)
      await page.screenshot({ path: join(shots, `2-library-${w === width ? 'wide' : 'narrow'}.png`) })
    }
    for (const section of ['online', 'lyrics', 'ai', 'files', 'playback', 'client', 'about']) {
      await page.evaluate((s) => (history.pushState({}, '', '/settings/' + s), dispatchEvent(new PopStateEvent('popstate'))), section)
      await page.waitForSelector('.settings-body .set-group')
      await page.waitForTimeout(800)
      assert.doesNotMatch(await page.locator('.settings').innerText(), /Navidrome|LINER_/)
      await page.screenshot({ path: join(shots, `3-${section}.png`) })
    }
  })
  await step('says its version and opens its folders', async () => {
    const [version, data] = await app.evaluate(({ app, shell }) => {
      globalThis.opened = []
      shell.openPath = async (folder) => (globalThis.opened.push(folder), '')
      return [app.getVersion(), app.getPath('userData')]
    })
    assert.ok((await page.locator('.settings').innerText()).includes(`Liner ${version}`))
    for (const icon of await page.locator('.settings-body .btn .lucide-folder-open').all()) await icon.click()
    const opened = () => app.evaluate(() => globalThis.opened)
    await until('both were opened', async () => (await opened()).length === 2)
    assert.deepEqual(await opened(), [join(data, 'data'), join(data, 'logs')])
    for (const folder of await opened()) assert.ok(existsSync(folder), folder)
  })
  await step('shows its own picture for an album without a cover', async () => {
    // asked for by id: once the album is known to have none, it has no coverUrl
    const { id } = await album(page, 'Noise')
    const shown = await page.evaluate(async (id) => [...new Uint8Array(await (await fetch(`/api/cover/al-${id}`)).arrayBuffer())], id)
    assert.ok(Buffer.from(shown).equals(readFileSync(join(root, '../server/internal/desktop/album-placeholder.webp'))), `${shown.length} bytes`)
  })
  // enough of it that the sound moves within the file
  await step('writes tags into the song that plays, which plays on', async () => {
    const noise = await album(page, 'Noise')
    const [track] = noise.discs[0].tracks
    await play(page, track)
    const { folder } = await json(page, `/api/tags/album/${noise.id}`)
    const saved = await json(page, '/api/tags/save', { folder, changes: [{ path: `${folder}/01 Long.flac`, tags: { GENRE: ['Smoke'], COMMENT: ['x'.repeat(30_000)] } }] })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.errors, [])
    assert.ok(readFileSync(join(music, 'Noise/01 Long.flac')).subarray(0, 65536).includes('Smoke'))
    const at = await position(page)
    // by then Chrome has forgotten the file's beginning, but not its length
    await until('it goes on', async () => (await position(page)) > at + 6)
    // beyond what the player had when the file changed
    await page.evaluate(() => window.__engine.seek(200))
    await until('it goes on near the end', async () => (await position(page)) > 202)
  })
  await step('plays Apple Lossless, converted, and seeks in it', async () => {
    const [track] = (await album(page, 'Tones')).discs[0].tracks
    await play(page, track)
    assert.match(await page.evaluate(() => window.__engine.audio.currentSrc), /format=flac/)
    await page.evaluate(() => window.__engine.seek(12))
    await until('it goes on after seeking', async () => (await position(page)) > 13)
  })
  await step('goes through the system proxy', async () => {
    // Liner's server asks the client, which knows the system's settings
    const asked = []
    const proxy = createServer((req, res) => (asked.push(req.url), res.writeHead(502).end())).on('connect', (req, socket) => (asked.push(req.url), socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')))
    await new Promise((r) => proxy.listen(0, '127.0.0.1', r))
    const set = (rules) => app.evaluate(({ session }, proxyRules) => session.defaultSession.setProxy(proxyRules ? { proxyRules } : { mode: 'system' }), rules)
    await set(`127.0.0.1:${proxy.address().port}`)
    await json(page, '/api/lyrics/search?title=Long&artist=Smoke')
    await until('lyrics are looked for through it', () => asked.some((a) => a.includes('lrclib.net')))
    await set()
    proxy.close()
  })
  const client = (what, ...args) => page.evaluate(([what, args]) => window.linerDesktop[what](...args), [what, args])
  const files = async () => {
    await page.evaluate((id) => (history.pushState({}, '', `/album/${id}/edit`), dispatchEvent(new PopStateEvent('popstate'))), (await album(page, 'Noise')).id)
    await page.waitForSelector('.ed-files')
  }
  await step('shows an album in the file manager', async () => {
    await files()
    await app.evaluate(() => void (globalThis.opened = []))
    await page.locator('.ed-files .btn', { has: page.locator('.lucide-folder-open') }).click()
    await until('its folder was opened', async () => (await app.evaluate(() => globalThis.opened)).length === 1)
    assert.deepEqual(await app.evaluate(() => globalThis.opened), [join(music, 'Noise')])
    for (const outside of ['..', '../..', profile]) assert.equal(await client('showAlbumFolder', outside), false, outside)
    assert.equal(await client('showAlbumFolder', 'Noise/01 Long.flac'), false)
  })
  await step('exports an album and says so', async () => {
    const target = join(work, 'Noise.zip')
    await app.evaluate(({ session }, file) => void session.defaultSession.on('will-download', (_e, item) => item.setSavePath(file)), target)
    await page.locator('.ed-files a[download]').click()
    await page.waitForSelector('.toast.success', { timeout: 30_000 })
    await page.screenshot({ path: join(shots, '5-exported.png') })
    assert.equal(readFileSync(target).subarray(0, 2).toString(), 'PK')
  })
  await step('imports albums that are dropped on it or picked', async () => {
    const tags = { artist: 'Import', album_artist: 'Import', album: 'Fresh', date: 2001 }
    song('../incoming/rip/CD1', '01  One.flac', 3, 'sine=300:r=44100', { title: 'One', track: 1, ...tags }, 'flac')
    song('../incoming/rip/CD2', '01  Two.flac', 3, 'sine=500:r=44100', { title: 'Two', track: 1, ...tags }, 'flac')
    await page.locator('.nav-link').first().click()
    await page.waitForSelector('.page-head button[aria-label="Import music"]')
    // a drop, as far as it can be made up: one song
    const drag = await page.evaluateHandle(async (b64) => {
      const data = new DataTransfer()
      data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], '09 Dropped.flac', { type: 'audio/flac' }))
      return data
    }, readFileSync(join(work, 'incoming/rip/CD1/01  One.flac')).toString('base64'))
    await page.dispatchEvent('.page', 'dragover', { dataTransfer: drag })
    await page.waitForSelector('.import-drop')
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, '5-drop.png') })
    await page.dispatchEvent('.page', 'drop', { dataTransfer: drag })
    await page.waitForSelector('.import-plan li')
    await page.waitForSelector('.import-drop', { state: 'detached' })
    await page.locator('.import .btn.ghost').click()
    await page.locator('.confirm-modal .danger-solid').click()
    await page.waitForSelector('.import', { state: 'detached' })
    assert.ok(!existsSync(join(music, 'Import')))

    await page.locator('.page-head button[aria-label="Import music"]').click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, '5-import.png') })
    await page.locator('.import input[webkitdirectory]').setInputFiles(join(work, 'incoming/rip'))
    await page.waitForSelector('.import-plan li')
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, '5-import-plan.png') })
    assert.equal(await page.locator('.import-plan li').count(), 1)
    await page.locator('.import .btn.primary').click()
    await page.waitForSelector('.import', { state: 'detached' })
    for (const f of ['CD1/01  One.flac', 'CD2/01  Two.flac']) assert.ok(existsSync(join(music, 'Import/Fresh (2001)', f)), f)
    await page.waitForSelector('.acard[data-album]:has-text("Fresh")', { timeout: 60_000 })
  })
  await step('says when a file cannot be saved', async () => {
    const half = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': 2_000_000, 'Content-Disposition': 'attachment; filename="half.zip"' })
      res.write(Buffer.alloc(1_000_000))
      setTimeout(() => res.destroy(), 300)
    })
    await new Promise((r) => half.listen(0, '127.0.0.1', r))
    const target = join(work, 'half.zip')
    await app.evaluate(
      ({ session, BrowserWindow }, { target, url }) => {
        session.defaultSession.once('will-download', (_e, item) => item.setSavePath(target))
        BrowserWindow.getAllWindows()[0].webContents.downloadURL(url)
      },
      { target, url: `http://127.0.0.1:${half.address().port}/half.zip` },
    )
    await page.waitForSelector('.toast.error', { timeout: 30_000 })
    half.close()
  })
  await step('has a menu for the right mouse button', async () => {
    await app.evaluate(({ Menu }) => {
      globalThis.menus = []
      Menu.prototype.popup = function () {
        globalThis.menus.push(this.items.map((i) => i.role ?? i.label))
      }
    })
    const menus = () => app.evaluate(() => globalThis.menus)
    await page.locator('.albumedit input, .page input').first().click({ button: 'right' })
    await until('the menu of a text field', async () => (await menus()).length === 1)
    assert.ok((await menus())[0].includes('paste'))
  })
  await step('keeps the screen on while lyrics are shown', async () => {
    assert.equal(await page.evaluate(async () => (await navigator.wakeLock.request('screen')).type), 'screen')
  })
  await step('shows the lyrics on the desktop', async () => {
    const [track] = (await album(page, 'Noise')).discs[0].tracks
    const saved = await page.evaluate(
      async ([id, content]) => (await fetch(`/api/songs/${id}/lyrics`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, format: 'lrc', source: 'manual' }) })).status,
      [track.id, '[00:00.00]First line of the song\n[00:30.00]Second line\n[01:00.00]Third line'],
    )
    assert.equal(saved, 200)
    await play(page, track)
    const opens = app.waitForEvent('window')
    await client('change', { lyrics: { on: true } })
    const lyrics = await opens
    lyrics.on('pageerror', (e) => problems.push(`lyrics: ${e.message}`))
    await lyrics.waitForFunction(() => document.querySelector('.dl-line')?.textContent === 'First line of the song')
    assert.equal(await lyrics.locator('.dl-below').textContent(), 'Second line')
    await page.evaluate(() => window.__engine.seek(31))
    await lyrics.waitForFunction(() => document.querySelector('.dl-line')?.textContent === 'Second line')
    await lyrics.locator('.dl').hover()
    await lyrics.screenshot({ path: join(shots, '6-lyrics.png') })
    // its buttons control the other window
    await lyrics.locator('.dl-bar button').nth(1).click()
    await until('it is paused', () => page.evaluate(() => window.__engine.audio.paused))
    const height = () => app.evaluate(({ BrowserWindow }) => Math.min(...BrowserWindow.getAllWindows().map((w) => w.getBounds().height)))
    const before = await height()
    await lyrics.locator('.dl-bar button').nth(4).click()
    await until('it is larger', async () => (await height()) > before)
    await lyrics.locator('.dl-bar button').last().click()
    await until('it is closed', () => app.windows().length === 1)
    assert.equal((await client('settings')).lyrics.on, false)
  })
  await step('says when the music folder has gone, and goes on once it is back', async () => {
    unplug()
    await page.evaluate(() => dispatchEvent(new Event('focus')))
    await page.waitForSelector('.folder-gone')
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(shots, '7-folder-gone.png') })
    plugIn()
    await page.waitForSelector('.folder-gone', { state: 'detached', timeout: 30_000 })
    await page.waitForSelector('.shell', { timeout: 60_000 })
    assert.equal((await json(page, '/api/desktop/music-folder')).missing, false)
  })
  await step('comes back when its page crashes', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer())
    await until('the page is back', () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('!!document.querySelector(".shell")').catch(() => false)),
    )
  })
  await step('plays on without its window when asked to', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('linerDesktop.change({ background: true })'))
    const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await until('the window is hidden', async () => (await visible()) === false)
    assert.ok(processes().length >= 2)
    await app.evaluate(({ app }) => app.emit('second-instance'))
    await until('the window is back', visible)
  })
  // the page is another one after a crash, a restart or a change of servers
  const run = (code) => app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(code), code)
  const ready = () => until('Liner is there', () => run('!!document.querySelector(".shell")').catch(() => false), 60)
  await step('backs everything up, and restores it', async () => {
    const file = join(work, 'backup.zip')
    await app.evaluate(({ session }, file) => void session.defaultSession.on('will-download', (_e, item) => item.setSavePath(file)), file)
    const { id } = JSON.parse(await run(`fetch('/api/albums?type=alphabeticalByName&size=50').then((r) => r.json()).then((r) => JSON.stringify(r.albums.find((a) => a.name === 'Tones')))`))
    const rename = (title) =>
      run(`fetch('/api/albums/${id}/meta', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: ${JSON.stringify(title)} }) }).then((r) => r.status)`)
    const name = () => run(`fetch('/api/albums/${id}').then((r) => r.json()).then((r) => r.name)`)
    assert.equal(await rename('Before'), 200)
    await run(`void Object.assign(document.createElement('a'), { href: '/api/backup', download: '' }).click()`)
    await until('the backup is written', () => existsSync(file), 30)
    await until('Liner says so', () => run(`!!document.querySelector('.toast.success')`))
    assert.equal(await rename('After'), 200)
    assert.equal(await name(), 'After')
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      dialog.showMessageBox = async () => ({ response: 0 })
    }, file)
    await run('void linerDesktop.restoreBackup()')
    await until('the name of before is back', async () => (await name().catch(() => '')) === 'Before', 60)
    assert.ok(existsSync(join(profile, 'data.before-restore/liner/liner.db')))
    await ready()
  })
  await step('shows a Liner server somewhere else, and comes back', async () => {
    const elsewhere = createServer((req, res) => {
      if (req.url === '/api/health') return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}')
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>elsewhere</h1>')
    })
    const other = createServer((_req, res) => res.end('something else'))
    await Promise.all([elsewhere, other].map((s) => new Promise((r) => s.listen(0, '127.0.0.1', r))))
    const at = (s) => `127.0.0.1:${s.address().port}`
    assert.equal(await run(`linerDesktop.useServer('http://${at(other)}')`), 'notLiner')
    assert.equal(await run(`linerDesktop.useServer('http://127.0.0.1:1')`), 'unreachable')
    // typed without http://
    void run(`linerDesktop.useServer('${at(elsewhere)}')`).catch(() => {})
    await until('its page is shown', () => run(`document.querySelector('h1')?.textContent === 'elsewhere'`).catch(() => false), 30)
    assert.equal(await run('typeof linerDesktop'), 'undefined')
    assert.equal(await run('typeof linerClient.chooseMusicFolder'), 'undefined')
    await until('the server inside has ended', () => processes().length === 0)
    void run('linerClient.leaveServer()').catch(() => {})
    await until('the music here is back', () => run(`!!window.linerDesktop && !!document.querySelector('.acard[data-album]')`).catch(() => false), 60)
    elsewhere.closeAllConnections()
    elsewhere.close()
    other.close()
  })
  await step('finds a new version', async () => {
    const found = JSON.parse(await run('linerDesktop.lookForUpdate().then(JSON.stringify)'))
    // a test version is told of the next one, too
    const newest = (await app.evaluate(({ app }) => app.getVersion())).includes('-') ? '99.3.0-beta.1' : '99.1.0'
    assert.deepEqual(found, { version: newest, url: `https://github.com/aimerneige/liner/releases/tag/v${newest}` })
  })
  await step('ends with everything it started', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript("localStorage.setItem('liner.theme', 'light')"))
    assert.ok(processes().length >= 2)
    await app.close()
    await until('no process is left', () => processes().length === 0)
  })
  await step('comes back as it was left', async () => {
    ;({ app, page } = await launch())
    await page.waitForSelector('.acard[data-album]', { timeout: 60_000 })
    assert.equal(new URL(page.url()).origin, url)
    assert.equal(await page.evaluate(() => localStorage.getItem('liner.theme')), 'light')
    await page.screenshot({ path: join(shots, '4-again.png') })
  })
  await step('leaves nothing behind after a crash', async () => {
    // by its own id: on Windows app.process() is the shell that Playwright starts it with
    const pid = await app.evaluate(() => process.pid)
    const gone = new Promise((r) => app.process().once('exit', r))
    process.kill(pid, 'SIGKILL')
    await gone
    await until('no process is left', () => processes().length === 0)
  })
  assert.deepEqual(problems, [])
} catch (e) {
  failed = true
  console.error(e)
  const log = join(profile, 'logs/liner.log')
  if (existsSync(log)) console.error('--- liner.log\n' + readFileSync(log, 'utf8').split('\n').slice(-40).join('\n'))
} finally {
  await within(40, app?.close()).catch((e) => console.error(`closing: ${e.message}`))
  if (drive && existsSync(drive + '\\')) execFileSync('subst', [drive, '/D'])
  await until('the files are free', () => {
    rmSync(work, { recursive: true, force: true })
    return true
  }).catch(() => {})
}
process.exit(failed ? 1 : 0)
