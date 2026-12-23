import { shell, type BrowserWindow, type DownloadItem, type Session } from 'electron'
import { rm } from 'node:fs/promises'
import { basename } from 'node:path'

/** What the web client shows of a file being saved; the browser's download bar is not there to do it. */
export interface Download {
  id: number
  name: string
  state: 'running' | 'done' | 'failed'
  received: number
  /** 0 when it is not known beforehand, as for an album put in a zip */
  total: number
}

const running = new Map<number, DownloadItem>()
const saved = new Map<number, string>()
let last = 0

export function watchDownloads(session: Session, window: () => BrowserWindow | undefined, tell: (d: Download) => void) {
  session.on('will-download', (_e, item) => {
    const id = ++last
    running.set(id, item)
    let told = 0
    const report = (state: Download['state']) => {
      // it starts while the person still chooses where to put it
      const file = item.getSavePath()
      if (file) tell({ id, name: basename(file), state, received: item.getReceivedBytes(), total: item.getTotalBytes() })
    }
    item.on('updated', (_e, state) => {
      // cut off; Electron would wait to be told to go on, but none of these can
      if (state === 'interrupted') return item.cancel()
      if (Date.now() - told < 250) return
      told = Date.now()
      report('running')
      const total = item.getTotalBytes()
      // 2: somewhere in the middle, nobody knows where
      window()?.setProgressBar(total ? item.getReceivedBytes() / total : 2)
    })
    item.once('done', (_e, state) => {
      running.delete(id)
      if (!running.size) window()?.setProgressBar(-1)
      const file = item.getSavePath()
      if (state === 'completed') {
        saved.set(id, file)
        report('done')
      } else {
        // half a zip helps nobody
        if (file) void rm(file, { force: true }).catch(() => {})
        report('failed')
      }
    })
  })
}

export const cancelDownload = (id: number) => running.get(id)?.cancel()

export function showDownload(id: number) {
  const file = saved.get(id)
  if (file) shell.showItemInFolder(file)
}
