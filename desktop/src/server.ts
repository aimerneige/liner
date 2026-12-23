import { app, session } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, mkdirSync, renameSync, type WriteStream } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { readConfig, saveConfig } from './config'

export interface Session {
  url: string
  cookie: string
  token: string
}

const resources = app.isPackaged ? process.resourcesPath : null
const vendorName = `${{ win32: 'win', darwin: 'mac' }[process.platform as string] ?? 'linux'}-${process.arch}`
const bin = resources ? join(resources, 'bin') : join(app.getAppPath(), 'vendor', vendorName)
const web = resources ? join(resources, 'web') : join(app.getAppPath(), '../web/dist')
const program = (name: string) => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))

export const dataFolder = () => join(app.getPath('userData'), 'data')
export const logFolder = () => join(app.getPath('userData'), 'logs')

let log: WriteStream | undefined
function openLog() {
  if (log) return log
  mkdirSync(logFolder(), { recursive: true })
  const file = join(logFolder(), 'liner.log')
  try {
    renameSync(file, join(logFolder(), 'liner.old.log'))
  } catch {
    /* the first run */
  }
  return (log = createWriteStream(file))
}

/** Adds a line to the log that people are asked to look at. */
export function note(line: string) {
  console.error(line)
  try {
    openLog().write(`${new Date().toISOString()} ${line}\n`)
  } catch {
    /* no log then, but what it is about goes on */
  }
}

const isFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = createServer()
    s.once('error', () => resolve(false))
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)))
  })

/** The port of the last run or, if some other program has it now, a new one. */
async function pickPort() {
  const { port } = readConfig()
  if (port && (await isFree(port))) return port
  const next = await new Promise<number>((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const a = s.address()
      s.close(() => (a && typeof a === 'object' ? resolve(a.port) : reject(new Error('no free port'))))
    })
  })
  saveConfig({ port: next })
  return next
}

/** What a line from the server says: where it is, or the address of a request that may need a proxy. */
function parse(line: string): { session?: Session; proxyFor?: string } {
  try {
    const m = JSON.parse(line) as (Partial<Session> & { proxyFor?: string }) | null
    if (typeof m?.proxyFor === 'string') return { proxyFor: m.proxyFor }
    return m?.url && m.cookie && m.token ? { session: m as Session } : {}
  } catch {
    return {}
  }
}

/** Go cannot see the system's proxy settings; Chromium can. */
async function answerProxy(child: ChildProcess, proxyFor: string) {
  const proxy = await session.defaultSession.resolveProxy(proxyFor).catch(() => 'DIRECT')
  if (child.stdin?.writable) child.stdin.write(JSON.stringify({ proxyFor, proxy }) + '\n')
}

/** settings meant for a Liner server on this computer are not for this one */
const environment = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^LINER_/i.test(k)))

/** Liner's server, with Navidrome inside. One runs at a time. */
export class Server {
  private child?: ChildProcess
  /** called when it ends without stop() */
  onCrash: () => void = () => {}

  async start(): Promise<Session> {
    const data = dataFolder()
    mkdirSync(data, { recursive: true })
    const { musicFolder } = readConfig()
    const args = ['-data', data, '-web', web, '-navidrome', program('navidrome'), '-ffmpeg', program('ffmpeg'), '-version', app.getVersion(), '-port', String(await pickPort())]
    if (musicFolder) args.push('-music', musicFolder)
    const child = spawn(program('liner-desktop'), args, { cwd: data, env: environment(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    child.stderr.pipe(openLog(), { end: false })
    child.stdin.on('error', () => {}) // it ended first

    return new Promise((resolve, reject) => {
      let ready = false
      // Navidrome has 5 minutes, for a new version that converts a big library
      setTimeout(() => reject(new Error('the server does not answer')), 330_000).unref()
      child.once('error', reject)
      child.once('exit', (code, signal) => {
        const expected = this.child !== child
        if (!expected) this.child = undefined
        if (!ready) reject(new Error(`the server ended (${signal ?? code})`))
        else if (!expected) this.onCrash()
      })
      createInterface({ input: child.stdout }).on('line', (line) => {
        const { session, proxyFor } = parse(line)
        if (proxyFor) return void answerProxy(child, proxyFor)
        if (!session || ready) return note(line)
        ready = true
        resolve(session)
      })
    })
  }

  /** Replaces the data with a backup's while nothing runs; says why if it cannot. */
  restore(file: string): Promise<'notBackup' | 'newer' | 'failed' | undefined> {
    return new Promise((resolve) => {
      const child = spawn(program('liner-desktop'), ['-data', dataFolder(), '-restore', file], { env: environment(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      let out = ''
      child.stdout.on('data', (d: Buffer) => (out += d))
      child.stderr.pipe(openLog(), { end: false })
      child.once('error', () => resolve('failed'))
      child.once('close', (code) => {
        if (code === 0) return resolve(undefined)
        const why = /"error":\s*"(notBackup|newer)"/.exec(out)?.[1]
        resolve((why as 'notBackup' | 'newer' | undefined) ?? 'failed')
      })
    })
  }

  /** Asks it to end, and waits until it has, though not forever: a process that waits for a failing disk cannot even be killed. */
  async stop() {
    const child = this.child
    this.child = undefined
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    child.stdin?.end()
    const late = setTimeout(() => child.kill('SIGKILL'), 20_000)
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 23_000))])
    clearTimeout(late)
  }
}
