import { app, BrowserWindow, dialog, ipcMain, screen, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { readConfig, saveConfig } from './config'
import { cancelDownload, showDownload, watchDownloads } from './downloads'
import { dragLyrics, isLyrics, lyricsSettings, saveLyrics, showLyrics, tellLyrics } from './lyrics'
import { contextMenu, menuBar, playerMenu, type Command, type Player } from './menus'
import { text } from './messages'
import { dataFolder, logFolder, note, Server } from './server'
import { knownUpdate, lookForUpdate, openUpdate, watchUpdates } from './updates'

const mac = process.platform === 'darwin'

// for tests: a profile of their own
if (process.env.LINER_DESKTOP_PROFILE) app.setPath('userData', process.env.LINER_DESKTOP_PROFILE)

const server = new Server()
let win: BrowserWindow | undefined
/** where the web client comes from: the server inside, or one somewhere else */
let origin = ''
let quitting = false
let player: Player | undefined
let creatingWindow = false

function withOwnWindow<T>(fn: () => T): T {
  creatingWindow = true
  try {
    return fn()
  } finally {
    creatingWindow = false
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

app.on('second-instance', show)
app.on('activate', show)
app.on('window-all-closed', () => app.quit())
// Restrict child windows opened by the web client; main and lyrics windows set their own handlers.
app.on('web-contents-created', (_e, contents) => {
  // only windows that a page opened; not the developer tools
  if (creatingWindow || contents.getType() !== 'window') return
  contents.setWindowOpenHandler(({ url }) => {
    if (!isOurs(url) && /^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (e) => {
    if (!isOurs(e.url)) e.preventDefault()
  })
  contents.on('will-redirect', (e) => {
    if (!isOurs(e.url)) e.preventDefault()
  })
})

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

/** The browser data of a server elsewhere is kept apart: cookies do not tell ports from each other. */
const partition = () => (readConfig().server ? 'persist:server' : undefined)
const pageArguments = () => (readConfig().server ? ['--liner-server'] : [])
const prepared = new Set<Electron.Session>()
function prepare() {
  const name = partition()
  const s = name ? session.fromPartition(name) : session.defaultSession
  if (prepared.has(s)) return
  prepared.add(s)
  s.setPermissionRequestHandler((contents, permission, done) =>
    done(isOurs(contents.getURL()) && ['fullscreen', 'clipboard-sanitized-write', 'persistent-storage', 'speaker-selection', 'screen-wake-lock'].includes(permission)),
  )
  watchDownloads(s, () => win, (d) => tell('download', d))
}

async function start() {
  listen()
  server.onCrash = () => void failed(new Error('the server ended'))
  createWindow()
  refreshMenus()
  watchUpdates((u) => tell('update', u))
  await open()
}

const isOurs = (url: string) => !!origin && URL.canParse(url) && new URL(url).origin === origin
const tell = (event: string, value: unknown) => win?.webContents.send(event, value)

/** What the web client may ask for; see preload.ts. */
function listen() {
  const ours = (e: IpcMainInvokeEvent | IpcMainEvent) => isOurs(e.senderFrame?.url ?? '')
  // what concerns this computer is not for a server elsewhere
  const mine = (e: IpcMainInvokeEvent | IpcMainEvent) => ours(e) && !readConfig().server
  const answer = (name: string, may: typeof ours, run: (value: never) => unknown) =>
    ipcMain.handle(name, (e, value) => {
      if (!may(e)) throw new Error('not allowed')
      return run(value as never)
    })
  const on = (name: string, may: typeof ours, run: (value: never) => unknown) => ipcMain.on(name, (e, value) => void (may(e) && run(value as never)))

  answer('version', ours, () => app.getVersion())
  on('locale', ours, (locale: string) => {
    if (typeof locale !== 'string' || !/^[A-Za-z0-9-]{1,35}$/.test(locale) || locale === readConfig().locale) return
    saveConfig({ locale })
    refreshMenus()
  })
  answer('settings', ours, settings)
  answer('change-settings', ours, (change: { background?: boolean; updates?: boolean; lyrics?: { on?: boolean; locked?: boolean; size?: number } }) => {
    if (change.background !== undefined) saveConfig({ background: !!change.background })
    if (change.updates !== undefined) saveConfig({ updates: !!change.updates })
    if (change.lyrics) {
      const { on, locked, size } = change.lyrics
      saveLyrics({ ...(on !== undefined && { on: !!on }), ...(locked !== undefined && { locked: !!locked }), ...(size !== undefined && { size }) })
      placeLyrics()
    }
    settingsChanged()
    return settings()
  })
  on('player', ours, (state: Player | null) => {
    player = state ? { title: String(state.title), artist: String(state.artist), playing: !!state.playing } : undefined
    refreshMenus()
    // now it is known that the page is one that has desktop lyrics
    placeLyrics()
  })
  on('command', ours, (c: Command) => ['toggle', 'next', 'previous'].includes(c) && tell('command', c))
  ipcMain.on('drag-lyrics', (e, phase) => void (isLyrics(e.sender.id) && dragLyrics(phase)))
  answer('update', ours, knownUpdate)
  answer('look-for-update', ours, lookForUpdate)
  on('open-update', ours, openUpdate)
  on('show-download', ours, showDownload)
  on('cancel-download', ours, cancelDownload)
  on('leave-server', ours, () => readConfig().server && void useServer(undefined))

  answer('choose-music-folder', mine, chooseMusicFolder)
  answer('open-folder', mine, async (which: 'data' | 'logs' | 'music') => {
    const folder = which === 'logs' ? logFolder() : which === 'music' ? readConfig().musicFolder : dataFolder()
    return folder && (await shell.openPath(folder)) ? folder : null
  })
  answer('show-album-folder', mine, async (inside: string) => {
    const { musicFolder } = readConfig()
    if (!musicFolder || typeof inside !== 'string') return false
    const folder = resolve(musicFolder, inside)
    const way = relative(musicFolder, folder)
    if (way.startsWith('..') || isAbsolute(way)) return false
    // openPath would run a program
    if (!(await stat(folder).catch(() => null))?.isDirectory()) return false
    return !(await shell.openPath(folder))
  })
  on('restart', mine, () => void startOver())
  answer('restore-backup', mine, restoreBackup)
  answer('use-server', mine, connect)
}

const settings = () => {
  const { background = false, updates = true, server } = readConfig()
  return { platform: process.platform, background, updates, server, lyrics: lyricsSettings() }
}

function settingsChanged() {
  refreshMenus()
  tell('settings', settings())
  tellLyrics('settings', settings())
}

function placeLyrics() {
  withOwnWindow(() => showLyrics(player && origin ? new URL('/desktop-lyrics.html', origin).href : undefined, partition(), pageArguments()))
}

function refreshMenus() {
  const run = (c: Command) => {
    if (c === 'settings') show()
    tell('command', c)
  }
  const lyrics = lyricsSettings()
  menuBar(run)
  // locked lyrics can be reached only from here once Liner's window is closed
  playerMenu((!mac && !!readConfig().background) || lyrics.on, {
    player,
    lyrics,
    run,
    show,
    setLyrics: (change) => {
      saveLyrics(change)
      placeLyrics()
      settingsChanged()
    },
  })
}

/** Starts the server and shows the web client; the splash is there meanwhile. */
async function open(): Promise<void> {
  const { server: elsewhere } = readConfig()
  try {
    if (elsewhere) {
      origin = new URL(elsewhere).origin
      return await load(elsewhere)
    }
    const s = await server.start()
    origin = new URL(s.url).origin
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
  const { server: elsewhere } = readConfig()
  note(`cannot start: ${e.message}`)
  player = undefined
  placeLyrics()
  await server.stop()
  const options = {
    type: 'error' as const,
    message: text(elsewhere ? 'server.failed' : 'start.failed'),
    detail: elsewhere ? `${text('server.failedHint')}\n\n${elsewhere}\n${e.message}` : `${text('start.failedHint')}\n\n${e.message}`,
    buttons: [text('start.retry'), text(elsewhere ? 'server.leave' : 'start.openLogs'), text('start.quit')],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    signal: asking.signal,
  }
  show()
  for (;;) {
    const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
    if (response === 1 && elsewhere) return useServer(undefined)
    if (response === 1) {
      await shell.openPath(logFolder())
      continue
    }
    if (response === 2) return app.quit()
    await splash()
    return open()
  }
}

/** Stops the server, does something while nothing runs, and starts again. */
async function startOver(between?: () => Promise<void>) {
  player = undefined
  placeLyrics()
  await splash()
  await server.stop()
  await between?.()
  await open()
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
  setImmediate(() => void startOver())
  return true
}

async function restoreBackup(): Promise<boolean> {
  if (!win) return false
  const picked = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Liner', extensions: ['zip'] }] })
  const file = picked.filePaths[0]
  if (picked.canceled || !file) return false
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: text('backup.ask'),
    detail: `${file}\n\n${text('backup.askHint', { folder: dataFolder() + '.before-restore' })}`,
    buttons: [text('backup.go'), text('backup.cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  })
  if (response !== 0) return false
  setImmediate(() =>
    void startOver(async () => {
      const error = await server.restore(file)
      if (error && win) await dialog.showMessageBox(win, { type: 'error', message: text(`backup.${error}`), noLink: true })
    }),
  )
  return true
}

/** Goes over to a Liner server; says what is wrong with the address if it cannot. */
async function connect(typed: string): Promise<'unreachable' | 'notLiner' | null> {
  const address = String(typed).trim().replace(/\/+$/, '')
  // people type "nas:8080"; https is tried first
  const tries = /^https?:\/\//i.test(address) ? [address] : [`https://${address}`, `http://${address}`]
  let answered = false
  for (const t of tries) {
    if (!URL.canParse(t)) continue
    const { origin } = new URL(t)
    try {
      const res = await within(8000, session.fromPartition('persist:server').fetch(`${origin}/api/health`, { cache: 'no-store' }))
      answered = true
      if (res.ok && ((await res.json().catch(() => null)) as { ok?: boolean } | null)?.ok === true) {
        // Save the final origin after any redirect (e.g. http -> https) so navigation guards match.
        const target = URL.canParse(res.url) && /^https?:$/i.test(new URL(res.url).protocol) ? new URL(res.url).origin : origin
        setImmediate(() => void useServer(target))
        return null
      }
    } catch (e) {
      note(`${origin}: ${(e as Error).message}`)
    }
  }
  return answered ? 'notLiner' : 'unreachable'
}

/** Changes between a server elsewhere and the one inside, in a window of its own kind. */
async function useServer(address: string | undefined) {
  player = undefined
  placeLyrics()
  origin = ''
  const old = win
  saveConfig({ server: address })
  createWindow(old?.getBounds())
  old?.destroy()
  refreshMenus()
  await server.stop()
  await open()
}

const splash = () => win?.loadFile(join(__dirname, 'splash.html')).catch(() => {})

function createWindow(at?: Electron.Rectangle) {
  prepare()
  const saved = readConfig().window
  // a screen may have gone since
  const visible =
    saved?.x !== undefined &&
    saved.y !== undefined &&
    screen.getAllDisplays().some(({ workArea: a }) => saved.x! < a.x + a.width - 80 && saved.x! + saved.width > a.x + 80 && saved.y! >= a.y - 10 && saved.y! < a.y + a.height - 80)
  const w = withOwnWindow(
    () =>
      new BrowserWindow({
        width: saved?.width ?? 1320,
        height: saved?.height ?? 860,
        ...(visible && { x: saved!.x, y: saved!.y }),
        ...at,
        minWidth: 420,
        minHeight: 560,
        backgroundColor: '#0b0b10',
        webPreferences: {
          preload: join(__dirname, 'preload.cjs'),
          partition: partition(),
          additionalArguments: pageArguments(),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          // it would fetch dictionaries from Google, to underline the names of bands
          spellcheck: false,
        },
      }),
  )
  win = w
  if (saved?.maximized) w.maximize()
  void splash()

  w.on('close', (e) => {
    const { x, y, width, height } = w.getNormalBounds()
    saveConfig({ window: { x, y, width, height, maximized: w.isMaximized() } })
    // as Mac users expect of a player: the music goes on without the window
    if (quitting || !(mac || readConfig().background)) return
    e.preventDefault()
    if (w.isFullScreen()) {
      w.once('leave-full-screen', () => w.hide())
      w.setFullScreen(false)
    } else w.hide()
  })
  w.on('closed', () => {
    if (win !== w) return // another has taken its place
    win = undefined
    // the lyrics' window does not keep Liner running
    app.quit()
  })

  // other sites open in the browser; this window only ever shows Liner
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: { preload: undefined, sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      }
    }
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e) => {
    if (!isOurs(e.url)) e.preventDefault()
  })
  w.webContents.on('will-redirect', (e) => {
    if (e.isMainFrame && !isOurs(e.url)) e.preventDefault()
  })
  // unsaved work in the page: Electron would otherwise just not close
  w.webContents.on('will-prevent-unload', (e) => {
    show()
    const leave = dialog.showMessageBoxSync(w, {
      type: 'warning',
      message: text('start.unsaved'),
      buttons: [text('start.discard'), text('start.stay')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }) === 0
    if (leave) return e.preventDefault()
    // it stays open after all
    quitting = false
    asking = new AbortController()
  })
  // the page's process can end by itself, as when the graphics memory runs out
  let crashes: number[] = []
  w.webContents.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit' || quitting || win !== w) return
    note(`the page ended: ${reason}`)
    crashes = [...crashes.filter((at) => at > Date.now() - 60_000), Date.now()]
    if (crashes.length > 2 || !origin) return void failed(new Error(`the page ended (${reason})`))
    void load(origin).catch(failed)
  })
  contextMenu(w, () => (readConfig().server ? [{ label: text('server.leave'), click: () => void useServer(undefined) }] : []))
  if (!mac) w.webContents.on('before-input-event', shortcuts)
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
