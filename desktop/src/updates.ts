import { app, net, shell } from 'electron'
import { readConfig, saveConfig } from './config'
import { note } from './server'

export interface Update {
  version: string
  url: string
}

const RELEASES = 'https://github.com/aimerneige/liner/releases/'
// for tests: a list of their own
const LIST = process.env.LINER_DESKTOP_RELEASES || 'https://api.github.com/repos/aimerneige/liner/releases?per_page=20'
const DAY = 24 * 60 * 60 * 1000

/** Compares versions as in "1.2.3-beta.4": positive when a is the newer one. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => {
    const [, core, pre] = /^v?([\d.]+)(?:-([^+]+))?/.exec(v) ?? [, '0', undefined]
    return { core: core!.split('.').map(Number), pre: pre?.split('.') }
  }
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 3; i++) if ((x.core[i] ?? 0) !== (y.core[i] ?? 0)) return (x.core[i] ?? 0) - (y.core[i] ?? 0)
  // 1.0.0 is newer than 1.0.0-beta
  if (!x.pre || !y.pre) return Number(!x.pre) - Number(!y.pre)
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]]
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1
    if (p === q) continue
    const numbers = /^\d+$/.test(p) && /^\d+$/.test(q)
    return numbers ? Number(p) - Number(q) : p < q ? -1 : 1
  }
  return 0
}

/** An update found earlier, unless it has been installed since. */
export function knownUpdate(): Update | null {
  const { update } = readConfig()
  return update?.version && update.url && compareVersions(update.version, app.getVersion()) > 0 ? { version: update.version, url: update.url } : null
}

/** Asks GitHub for the newest version. Nothing about this computer is sent along. */
export async function lookForUpdate(): Promise<Update | null> {
  const res = await net.fetch(LIST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Liner' }, credentials: 'omit' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const list = (await res.json()) as { tag_name: string; html_url: string; draft: boolean; prerelease: boolean; assets: unknown[] }[]
  const now = app.getVersion()
  // who has a test version wants the next one, too
  const testing = now.includes('-')
  const newest = list
    .filter((r) => !r.draft && (testing || !r.prerelease) && r.assets.length && r.html_url.startsWith(RELEASES))
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name))[0]
  const found = newest && compareVersions(newest.tag_name, now) > 0 ? { version: newest.tag_name.replace(/^v/, ''), url: newest.html_url } : undefined
  saveConfig({ update: { at: Date.now(), ...found } })
  return found ?? null
}

/** Looks once a day while Liner runs, unless that is switched off. */
export function watchUpdates(tell: (u: Update) => void) {
  const look = async () => {
    const { updates, update } = readConfig()
    if (updates === false || Date.now() - (update?.at ?? 0) < DAY) return
    try {
      const found = await lookForUpdate()
      if (found) tell(found)
    } catch (e) {
      note(`looking for a new version: ${(e as Error).message}`)
    }
  }
  // a copy from the source has no version that means anything
  if (!app.isPackaged && !process.env.LINER_DESKTOP_RELEASES) return
  setTimeout(look, 15_000)
  setInterval(look, 60 * 60 * 1000)
}

export function openUpdate() {
  const url = knownUpdate()?.url
  if (url?.startsWith(RELEASES)) void shell.openExternal(url)
}
