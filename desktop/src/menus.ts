import { app, Menu, nativeImage, Tray, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { join } from 'node:path'
import { text } from './messages'

const mac = process.platform === 'darwin'

export type Command = 'toggle' | 'next' | 'previous' | 'settings'

/** What plays, as the web client last said. */
export interface Player {
  title: string
  artist: string
  playing: boolean
}

/** Electron brings no menu for the right mouse button, not even in text fields. */
export function contextMenu(win: BrowserWindow, extra: () => MenuItemConstructorOptions[]) {
  win.webContents.on('context-menu', (_e, p) => {
    const f = p.editFlags
    const items: MenuItemConstructorOptions[] = p.isEditable
      ? [
          { role: 'undo', label: text('menu.undo'), enabled: f.canUndo },
          { role: 'redo', label: text('menu.redo'), enabled: f.canRedo },
          { type: 'separator' },
          { role: 'cut', label: text('menu.cut'), enabled: f.canCut },
          { role: 'copy', label: text('menu.copy'), enabled: f.canCopy },
          { role: 'paste', label: text('menu.paste'), enabled: f.canPaste },
          { type: 'separator' },
          { role: 'selectAll', label: text('menu.selectAll'), enabled: f.canSelectAll },
        ]
      : p.selectionText.trim()
        ? [{ role: 'copy', label: text('menu.copy') }]
        : extra()
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
  })
}

/** The menu bar, which only a Mac shows. */
export function menuBar(run: (c: Command) => void) {
  if (!mac) return Menu.setApplicationMenu(null)
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: text('menu.settings'), accelerator: 'Cmd+,', click: () => run('settings') },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      // without the edit menu, copy and paste would have no keys
      { role: 'editMenu' },
      {
        label: text('menu.view'),
        submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
      },
      { role: 'windowMenu' },
    ]),
  )
}

interface PlayerMenu {
  player?: Player
  lyrics: { on: boolean; locked: boolean }
  run: (c: Command) => void
  setLyrics: (change: { on?: boolean; locked?: boolean }) => void
  show: () => void
}

let tray: Tray | undefined

/** The icon in the system tray, there while wanted; on a Mac also the menu of the icon in the Dock. */
export function playerMenu(wanted: boolean, m: PlayerMenu) {
  const { player, lyrics, run } = m
  const playback: MenuItemConstructorOptions[] = [
    ...(player ? [{ label: [player.title, player.artist].filter(Boolean).join(' – ').replace(/&/g, '&&').slice(0, 80), enabled: false }] : []),
    { label: text(player?.playing ? 'tray.pause' : 'tray.play'), enabled: !!player, click: () => run('toggle') },
    { label: text('tray.next'), enabled: !!player, click: () => run('next') },
    { label: text('tray.previous'), enabled: !!player, click: () => run('previous') },
    { type: 'separator' },
    { label: text('lyrics.title'), type: 'checkbox', checked: lyrics.on, click: () => m.setLyrics({ on: !lyrics.on }) },
    ...(lyrics.on ? [{ label: text('lyrics.lock'), type: 'checkbox' as const, checked: lyrics.locked, click: () => m.setLyrics({ locked: !lyrics.locked }) }] : []),
  ]
  if (mac) app.dock?.setMenu(Menu.buildFromTemplate(playback))
  if (!wanted) {
    tray?.destroy()
    tray = undefined
    return
  }
  if (!tray) {
    // a Mac colours the icon itself to suit the menu bar
    tray = new Tray(nativeImage.createFromPath(join(__dirname, mac ? 'trayTemplate.png' : 'tray.png')))
    if (!mac) tray.on('click', m.show)
  }
  tray.setToolTip(player?.playing ? `${player.title} – ${player.artist}`.slice(0, 100) : 'Liner')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...playback,
      { type: 'separator' },
      { label: text('tray.show'), click: m.show },
      { label: text('start.quit'), click: () => app.quit() },
    ]),
  )
}
