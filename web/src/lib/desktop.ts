/** What the desktop client's preload script (desktop/src/preload.ts) offers. */
interface DesktopBridge {
  /** lets the person pick the music folder; false when they changed their mind */
  chooseMusicFolder: () => Promise<boolean>
}

declare global {
  interface Window {
    linerDesktop?: DesktopBridge
  }
}

/** This is the desktop client: one person, no accounts, its own server. */
export const isDesktop = typeof window !== 'undefined' && !!window.linerDesktop

/** Liner starts over with the new folder, so after true this page goes away. */
export const chooseMusicFolder = async () => (await window.linerDesktop?.chooseMusicFolder()) ?? false
