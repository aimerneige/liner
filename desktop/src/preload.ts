import { contextBridge, ipcRenderer } from 'electron'

// What the web client may ask of the desktop. Its type is in
// web/src/lib/desktop.ts.
contextBridge.exposeInMainWorld('linerDesktop', {
  /** lets the person pick the music folder; false when they changed their mind */
  chooseMusicFolder: (): Promise<boolean> => ipcRenderer.invoke('choose-music-folder'),
  version: (): Promise<string> => ipcRenderer.invoke('version'),
  /** shows a folder of Liner's in the file manager; its path if that failed */
  openFolder: (which: 'data' | 'logs'): Promise<string | null> => ipcRenderer.invoke('open-folder', which),
})
