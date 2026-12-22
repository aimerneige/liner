import { contextBridge, ipcRenderer } from 'electron'

// What the web client may ask of the desktop. Its type is in
// web/src/lib/desktop.ts.
contextBridge.exposeInMainWorld('linerDesktop', {
  /** lets the person pick the music folder; false when they changed their mind */
  chooseMusicFolder: (): Promise<boolean> => ipcRenderer.invoke('choose-music-folder'),
})
