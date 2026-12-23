import { app, type Rectangle } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Config {
  musicFolder?: string
  /**
   * Kept from run to run: the web client's localStorage (theme, language, last
   * song, plays not sent yet) belongs to the address, port included.
   */
  port?: number
  window?: { x?: number; y?: number; width: number; height: number; maximized?: boolean }
  /** the interface's language, for what the main process says */
  locale?: string
  /** the address of a Liner server to use instead of the one inside */
  server?: string
  /** goes on playing without its window (always so on a Mac) */
  background?: boolean
  /** false: do not look for new versions */
  updates?: boolean
  update?: { at: number; version?: string; url?: string }
  lyrics?: { on?: boolean; locked?: boolean; size?: number; place?: Rectangle }
}

const file = () => join(app.getPath('userData'), 'desktop.json')

export function readConfig(): Config {
  try {
    const c: unknown = JSON.parse(readFileSync(file(), 'utf8'))
    return c && typeof c === 'object' ? (c as Config) : {}
  } catch {
    return {}
  }
}

export function saveConfig(change: Partial<Config>) {
  const tmp = file() + '.tmp'
  writeFileSync(tmp, JSON.stringify({ ...readConfig(), ...change }, null, 2))
  renameSync(tmp, file())
}
