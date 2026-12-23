import { contextBridge, ipcRenderer } from 'electron'

// What the web client may ask of the desktop. Its types are in
// web/src/lib/desktop.ts.
const everywhere = {
  version: () => ipcRenderer.invoke('version'),
  locale: (locale: string) => ipcRenderer.send('locale', locale),
  settings: () => ipcRenderer.invoke('settings'),
  change: (patch: unknown) => ipcRenderer.invoke('change-settings', patch),
  player: (state: unknown) => ipcRenderer.send('player', state),
  command: (command: string) => ipcRenderer.send('command', command),
  update: () => ipcRenderer.invoke('update'),
  lookForUpdate: () => ipcRenderer.invoke('look-for-update'),
  openUpdate: () => ipcRenderer.send('open-update'),
  showDownload: (id: number) => ipcRenderer.send('show-download', id),
  cancelDownload: (id: number) => ipcRenderer.send('cancel-download', id),
  dragLyrics: (phase: string) => ipcRenderer.send('drag-lyrics', phase),
  leaveServer: () => ipcRenderer.send('leave-server'),
  on: (event: 'command' | 'download' | 'update' | 'settings', told: (value: unknown) => void) => {
    const listener = (_e: unknown, value: unknown) => told(value)
    ipcRenderer.on(event, listener)
    return () => void ipcRenderer.off(event, listener)
  },
}

// A Liner server somewhere else is a web page like any other: it gets nothing
// that concerns the files on this computer, and must not take itself for the
// server inside the client, which has no login.
if (process.argv.includes('--liner-server')) contextBridge.exposeInMainWorld('linerClient', everywhere)
else
  contextBridge.exposeInMainWorld('linerDesktop', {
    ...everywhere,
    chooseMusicFolder: () => ipcRenderer.invoke('choose-music-folder'),
    openFolder: (which: string) => ipcRenderer.invoke('open-folder', which),
    showAlbumFolder: (folder: string) => ipcRenderer.invoke('show-album-folder', folder),
    restart: () => ipcRenderer.send('restart'),
    restoreBackup: () => ipcRenderer.invoke('restore-backup'),
    useServer: (address: string) => ipcRenderer.invoke('use-server', address),
  })
