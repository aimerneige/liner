export interface ClientSettings {
  /** as Node names it: win32, darwin, linux */
  platform: string
  /** goes on playing when its window is closed */
  background: boolean
  /** looks for new versions */
  updates: boolean
  /** the Liner server it shows instead of its own */
  server?: string
  lyrics: { on: boolean; locked: boolean; size: number }
}

export interface Download {
  id: number
  name: string
  state: 'running' | 'done' | 'failed'
  received: number
  /** 0 when it is not known beforehand */
  total: number
}

export interface Update {
  version: string
  url: string
}

export type ClientCommand = 'toggle' | 'next' | 'previous' | 'settings'

interface ClientEvents {
  command: ClientCommand
  download: Download
  update: Update
  settings: ClientSettings
}

/** What the desktop client's preload script (desktop/src/preload.ts) offers. */
interface ClientBridge {
  version: () => Promise<string>
  /** the interface's language, for the client's own menus and dialogs */
  locale: (locale: string) => void
  settings: () => Promise<ClientSettings>
  change: (patch: { background?: boolean; updates?: boolean; lyrics?: Partial<ClientSettings['lyrics']> }) => Promise<ClientSettings>
  /** what plays, for the tray's menu */
  player: (state: { title: string; artist: string; playing: boolean } | null) => void
  /** from the desktop lyrics' window to the one that plays */
  command: (command: ClientCommand) => void
  /** a new version found earlier */
  update: () => Promise<Update | null>
  lookForUpdate: () => Promise<Update | null>
  openUpdate: () => void
  showDownload: (id: number) => void
  cancelDownload: (id: number) => void
  dragLyrics: (phase: 'start' | 'move' | 'end') => void
  /** back to the music on this computer */
  leaveServer: () => void
  on: <E extends keyof ClientEvents>(event: E, told: (value: ClientEvents[E]) => void) => () => void
}

/** What it offers to the server inside it, but not to one somewhere else. */
interface DesktopBridge extends ClientBridge {
  /** lets the person pick the music folder; false when they changed their mind */
  chooseMusicFolder: () => Promise<boolean>
  /** shows a folder in the file manager; its path if that failed */
  openFolder: (which: 'data' | 'logs' | 'music') => Promise<string | null>
  /** shows a folder inside the music folder; false if it could not */
  showAlbumFolder: (folder: string) => Promise<boolean>
  /** starts the server again */
  restart: () => void
  /** asks for a backup and puts it in place; false when they changed their mind */
  restoreBackup: () => Promise<boolean>
  /** says what is wrong with the address, or goes there */
  useServer: (address: string) => Promise<'unreachable' | 'notLiner' | null>
}

declare global {
  interface Window {
    linerDesktop?: DesktopBridge
    linerClient?: ClientBridge
  }
}

/** This is the desktop client: one person, no accounts, its own server. */
export const isDesktop = typeof window !== 'undefined' && !!window.linerDesktop

/** The desktop client itself, where there is one. */
export const desktopBridge = () => window.linerDesktop

/** The desktop client's window, whether it shows its own server or one somewhere else. */
export const client = typeof window === 'undefined' ? undefined : (window.linerDesktop ?? window.linerClient)

/** Liner starts over with the new folder, so after true this page goes away. */
export const chooseMusicFolder = async () => (await window.linerDesktop?.chooseMusicFolder()) ?? false
