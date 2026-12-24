import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { readConfig, saveConfig, type Config } from './config'

const SIZES = { min: 18, normal: 34, max: 72 }

/** The desktop lyrics: a window without a frame or a background, above all others. */
let win: BrowserWindow | undefined
let grabbed: { x: number; y: number; left: number; top: number } | undefined

export const lyricsSettings = () => {
  const { on = false, locked = false, size = SIZES.normal } = readConfig().lyrics ?? {}
  return { on, locked, size }
}

export function saveLyrics(change: NonNullable<Config['lyrics']>) {
  const size = change.size === undefined ? undefined : Math.round(Math.max(SIZES.min, Math.min(SIZES.max, Number(change.size) || SIZES.normal)))
  saveConfig({ lyrics: { ...readConfig().lyrics, ...change, ...(size && { size }) } })
}

/** Room for a line and its translation, and for the buttons above them. */
function bounds() {
  const { size } = lyricsSettings()
  const place = readConfig().lyrics?.place
  const old = win?.getBounds() ?? place
  const area = old ? screen.getDisplayMatching(old).workArea : screen.getPrimaryDisplay().workArea
  const width = Math.min(area.width, size * 28)
  const height = Math.round(size * 2.6 + 56)
  // a new size keeps the middle where it is
  const x = old ? old.x + (old.width - width) / 2 : area.x + (area.width - width) / 2
  const y = old ? old.y + (old.height - height) / 2 : area.y + area.height - height - 24
  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - width, x))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - height, y))),
    width,
    height,
  }
}

/** Opens, changes or closes the window as the settings say. */
export function showLyrics(page: string | undefined, partition: string | undefined, args: string[]) {
  const { on, locked } = lyricsSettings()
  if (!on || !page) {
    win?.destroy()
    return
  }
  if (!win) {
    const w = new BrowserWindow({
      ...bounds(),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // the window that somebody types in stays the active one
      focusable: false,
      title: 'Liner',
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        partition,
        additionalArguments: args,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    win = w
    w.setAlwaysOnTop(true, 'screen-saver')
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    w.once('ready-to-show', () => w.showInactive())
    w.on('closed', () => {
      if (win === w) win = undefined
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    void w.loadURL(page).catch(() => w.isDestroyed() || w.destroy())
  }
  win.setBounds(bounds())
  // forward: the page still learns where the mouse is
  win.setIgnoreMouseEvents(locked, { forward: true })
}

/** Follows the mouse. An app region would do the moving by itself, but then the page never sees the mouse over it. */
export function dragLyrics(phase: 'start' | 'move' | 'end') {
  if (!win) return
  const { x, y } = screen.getCursorScreenPoint()
  const b = win.getBounds()
  if (phase === 'start') grabbed = { x, y, left: b.x, top: b.y }
  // always with the size: a scaled display would otherwise change it a little with every move
  else if (phase === 'move' && grabbed) win.setBounds({ ...lyricsSize(), x: grabbed.left + x - grabbed.x, y: grabbed.top + y - grabbed.y })
  else if (phase === 'end') {
    grabbed = undefined
    saveLyrics({ place: b })
  }
}

const lyricsSize = () => {
  const { width, height } = bounds()
  return { width, height }
}

export const tellLyrics = (event: string, value: unknown) => win?.webContents.send(event, value)
export const isLyrics = (id: number) => win?.webContents.id === id
