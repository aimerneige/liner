import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell } from 'electron'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { readConfig, saveConfig } from './config'
import { text } from './messages'
import { dataFolder, logFolder, note, Server, type Session } from './server'

const mac = process.platform === 'darwin'

// for tests: a profile of their own
if (process.env.LINER_DESKTOP_PROFILE) app.setPath('userData', process.env.LINER_DESKTOP_PROFILE)

const server = new Server()
let win: BrowserWindow | undefined
let origin = ''
let quitting = false

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

app.on('second-instance', show)
app.on('activate', show)
app.on('window-all-closed', () => app.quit())

// the server gets to finish its writes before the client is gone
let stopped = false
// a question that is still open would keep it from quitting
let asking = new AbortController()
app.on('before-quit', () => {
  quitting = true
  asking.abort()
})
app.on('will-quit', (e) => {
  if (stopped) return
  e.preventDefault()
  void server.stop().finally(() => {
    stopped = true
    app.quit()
  })
})

function show() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

async function start() {
  setMenu()
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) =>
    done(isOurs(contents.getURL()) && ['fullscreen', 'clipboard-sanitized-write', 'persistent-storage'].includes(permission)),
  )
  ipcMain.handle('choose-music-folder', (e) => isOurs(e.senderFrame?.url ?? '') && chooseMusicFolder())
  ipcMain.handle('version', () => app.getVersion())
  ipcMain.handle('open-folder', async (e, which) => {
    if (!isOurs(e.senderFrame?.url ?? '')) return null
    const folder = which === 'logs' ? logFolder() : dataFolder()
    return (await shell.openPath(folder)) ? folder : null
  })
  server.onCrash = () => void failed(new Error('the server ended'))
  createWindow()
  await open()
}

const isOurs = (url: string) => !!origin && URL.canParse(url) && new URL(url).origin === origin

/** Starts the server and shows the web client; the splash is there meanwhile. */
async function open(): Promise<void> {
  let s: Session
  try {
    s = await server.start()
  } catch (e) {
    return failed(e as Error)
  }
  origin = new URL(s.url).origin
  try {
    await within(20_000, session.defaultSession.cookies.set({ url: s.url, name: s.cookie, value: s.token, httpOnly: true, sameSite: 'lax' }))
    await load(s.url)
  } catch (e) {
    return failed(e as Error)
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const within = <T>(ms: number, work: Promise<T>) =>
  Promise.race([work, sleep(ms).then((): never => { throw new Error(`no answer within ${ms / 1000} s`) })])

/** Shows the web client. A load can fail through no fault of its own, as when the network changes meanwhile. */
async function load(url: string) {
  for (let attempt = 1; ; attempt++) {
    if (!win || quitting) return
    try {
      return await within(20_000, win.loadURL(url))
    } catch (e) {
      note(`loading the client, attempt ${attempt}: ${(e as Error).message}`)
      if (!win || quitting) return
      // it went to another page of its own by itself
      if ((e as NodeJS.ErrnoException).code === 'ERR_ABORTED' && isOurs(win.webContents.getURL())) return
      if (attempt === 4) throw e
      await sleep(500)
    }
  }
}

async function failed(e: Error): Promise<void> {
  if (quitting) return
  note(`cannot start: ${e.message}`)
  await server.stop()
  const options = {
    type: 'error' as const,
    message: text('failed'),
    detail: `${text('failedHint')}\n\n${e.message}`,
    buttons: [text('retry'), text('openLogs'), text('quit')],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    signal: asking.signal,
  }
  for (;;) {
    const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
    if (response === 1) {
      await shell.openPath(logFolder())
      continue
    }
    if (response === 2) return app.quit()
    await splash()
    return open()
  }
}

async function chooseMusicFolder(): Promise<boolean> {
  if (!win) return false
  const { musicFolder } = readConfig()
  const picked = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
    defaultPath: musicFolder ?? app.getPath('music'),
  })
  const folder = picked.filePaths[0]
  if (picked.canceled || !folder || folder === musicFolder) return false
  if (!(await stat(folder).catch(() => null))?.isDirectory()) return false
  saveConfig({ musicFolder: folder })
  // after the answer has gone out, as the page that waits for it goes away
  setImmediate(async () => {
    await splash()
    await server.stop()
    await open()
  })
  return true
}

const splash = () => win?.loadFile(join(__dirname, 'splash.html')).catch(() => {})

function createWindow() {
  const saved = readConfig().window
  // a screen may have gone since
  const visible =
    saved?.x !== undefined &&
    saved.y !== undefined &&
    screen.getAllDisplays().some(({ workArea: a }) => saved.x! < a.x + a.width - 80 && saved.x! + saved.width > a.x + 80 && saved.y! >= a.y - 10 && saved.y! < a.y + a.height - 80)
  win = new BrowserWindow({
    width: saved?.width ?? 1320,
    height: saved?.height ?? 860,
    ...(visible && { x: saved!.x, y: saved!.y }),
    minWidth: 420,
    minHeight: 560,
    backgroundColor: '#0b0b10',
    webPreferences: { preload: join(__dirname, 'preload.cjs') },
  })
  if (saved?.maximized) win.maximize()
  void splash()

  win.on('close', (e) => {
    const { x, y, width, height } = win!.getNormalBounds()
    saveConfig({ window: { x, y, width, height, maximized: win!.isMaximized() } })
    // as Mac users expect of a player: the music goes on without the window
    if (mac && !quitting) {
      e.preventDefault()
      if (win!.isFullScreen()) {
        win!.once('leave-full-screen', () => win?.hide())
        win!.setFullScreen(false)
      } else win!.hide()
    }
  })
  win.on('closed', () => (win = undefined))

  // other sites open in the browser; this window only ever shows Liner
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { preload: undefined } } }
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => {
    if (!isOurs(e.url)) e.preventDefault()
  })
  // unsaved work in the page: Electron would otherwise just not close
  win.webContents.on('will-prevent-unload', (e) => {
    show()
    const leave = dialog.showMessageBoxSync(win!, {
      type: 'warning',
      message: text('unsaved'),
      buttons: [text('discard'), text('stay')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }) === 0
    if (leave) return e.preventDefault()
    // it stays open after all
    quitting = false
    asking = new AbortController()
  })
  if (!mac) win.webContents.on('before-input-event', shortcuts)
}

/**
 * Windows and Linux have no menu bar here: Alt, which shows a hidden one,
 * belongs to the tag editor. These are the menu's keys that people miss.
 */
function shortcuts(e: Electron.Event, input: Electron.Input) {
  if (input.type !== 'keyDown' || input.alt || !win) return
  const contents = win.webContents
  const zoom = (by: number) => contents.setZoomLevel(Math.max(-3, Math.min(4, contents.getZoomLevel() + by)))
  if (input.key === 'F11') win.setFullScreen(!win.isFullScreen())
  else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) contents.reload()
  else if (input.control && (input.key === '=' || input.key === '+')) zoom(0.5)
  else if (input.control && input.key === '-') zoom(-0.5)
  else if (input.control && input.key === '0') contents.setZoomLevel(0)
  else return
  e.preventDefault()
}

function setMenu() {
  if (!mac) return Menu.setApplicationMenu(null)
  // without the edit menu, copy and paste would have no keys
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
      { role: 'windowMenu' },
    ]),
  )
}
