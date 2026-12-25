import { useEffect } from 'react'
import { create } from 'zustand'
import { api, ApiError, type PlayingDevice, type Song } from '../api/client'
import { engine } from '../audio/engine'
import { findLineIndex } from '../lumina/core/lines'
import { usePlayer, type Repeat } from '../store/player'
import type { PlaySource } from './history'
import { describeUserAgent } from './userAgent'

/**
 * This page as a device: it tells the server what it plays and does what
 * others ask (other pages, the public API). See server/internal/api/devices.go.
 */

export interface Command {
  type: 'command'
  id: string
  command: string
  albumId?: string
  songId?: string
  value?: number
  name?: string
  data?: unknown
}

/** why a command was not done; '' when it was */
type Outcome = '' | 'nothingToPlay' | 'autoplayBlocked' | 'notFound' | 'commandFailed'

/** close code: another page has this one's id, as after duplicating a tab */
const REPLACED = 4000
const ID_KEY = 'liner.device'
/** the name somebody gave this browser */
const NAME_KEY = 'liner.deviceName'

interface DevicesState {
  /** this page's id among the devices */
  self: string
  connected: boolean
  /** the user's devices, known while something watches them */
  devices?: PlayingDevice[]
}
export const useDevices = create<DevicesState>(() => ({ self: '', connected: false }))

let watchers = 0
let sendWatch: (() => void) | undefined
/** keeps useDevices' list up to date while mounted */
export function useWatchDevices() {
  useEffect(() => {
    watchers++
    sendWatch?.()
    return () => {
      watchers--
      sendWatch?.()
      if (!watchers) useDevices.setState({ devices: undefined })
    }
  }, [])
}

const deviceName = () => localStorage.getItem(NAME_KEY) || describeUserAgent(navigator.userAgent).name

/** what a device tells the one that goes on with its music */
interface Handover {
  albumId: string
  /** in the order they play, and in the album's when that is another */
  songs: string[]
  unshuffled: string[] | null
  index: number
  position: number
  albums: { ids: string[]; at: number } | null
  repeat: Repeat
  source: PlaySource
}

function handover(): Handover | null {
  const P = usePlayer.getState()
  const s = P.current()
  if (!s) return null
  const ids = (list: Song[]) => list.map((x) => x.id)
  return {
    albumId: s.albumId,
    songs: ids(P.queue),
    unshuffled: P.unshuffled && ids(P.unshuffled),
    index: P.index,
    position: playerState().position,
    albums: P.albums,
    repeat: P.repeat,
    source: P.source,
  }
}

async function take(h: Handover): Promise<Outcome> {
  const tracks = new Map((await api.album(h.albumId)).discs.flatMap((d) => d.tracks).map((s) => [s.id, s]))
  const pick = (ids: string[]) => ids.flatMap((id) => tracks.get(id) ?? [])
  const songs = pick(h.songs)
  const index = songs.findIndex((s) => s.id === h.songs[h.index])
  if (index < 0) return 'notFound'
  usePlayer.getState().takeOver(songs, index, h.position, { unshuffled: h.unshuffled && pick(h.unshuffled), albums: h.albums, repeat: h.repeat, source: h.source })
  return sounds()
}

/** kept while the tab is open, reloads included */
function deviceId(fresh = false) {
  let id = fresh ? null : sessionStorage.getItem(ID_KEY)
  if (!id) {
    // not randomUUID(): it is missing on plain-HTTP LAN addresses
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    sessionStorage.setItem(ID_KEY, id)
  }
  return id
}

function lyricLine() {
  const { lyrics } = usePlayer.getState()
  if (!lyrics || lyrics.format === 'text') return null
  const line = lyrics.lines[findLineIndex(lyrics.lines, engine.lyricTime)]
  return line?.text.trim() ? { text: line.text, translation: line.translation, romaji: line.romanization } : null
}

/** what the page says about its player */
export function playerState() {
  const P = usePlayer.getState()
  const s = P.current()
  const { audio } = engine
  return {
    song: s
      ? { id: s.id, title: s.title, artist: s.artist, artistId: s.artistId, album: s.album, albumId: s.albumId, disc: s.discNumber, track: s.track, duration: s.duration, starred: s.starred }
      : null,
    playing: !audio.paused,
    // a song from the last visit is only loaded when it is played
    position: audio.src ? audio.currentTime : s ? Number(localStorage.getItem('liner.pos')) || 0 : 0,
    duration: s ? P.duration || s.duration : 0,
    rate: audio.playbackRate,
    volume: P.volume,
    repeat: P.repeat,
    shuffle: !!P.unshuffled,
    lyric: lyricLine(),
  }
}

/** close code: the session has ended */
const SESSION_ENDED = 1008

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Whether what was just started sounds. Browsers keep a page silent until
 * somebody has clicked in it: play() then fails, or the audio context waits.
 */
async function sounds(): Promise<Outcome> {
  const silent = () => engine.audio.paused || (!!engine.ctx && engine.ctx.state !== 'running')
  await pause(100) // a refused play() says so a moment later
  for (let i = 0; i < 20 && silent(); i++) await pause(100)
  if (!silent()) return ''
  engine.pause()
  return 'autoplayBlocked'
}

/** plays an album, from one of its songs if that is named */
async function playAlbum(albumId?: string, songId?: string): Promise<Outcome> {
  const id = albumId || (await api.song(songId!)).albumId
  const songs = (await api.album(id)).discs.flatMap((d) => d.tracks)
  const at = songId ? songs.findIndex((s) => s.id === songId) : 0
  if (at < 0 || !songs.length) return 'notFound'
  usePlayer.getState().playList(songs, at)
  return sounds()
}

export async function runCommand(c: Command): Promise<Outcome> {
  const P = usePlayer.getState()
  try {
    if (c.command === 'play' && (c.albumId || c.songId)) return await playAlbum(c.albumId, c.songId)
    if (c.command === 'volume') {
      P.setVolume(c.value!)
      return ''
    }
    if (c.command === 'take') return await take(c.data as Handover)
    if (!P.current()) return 'nothingToPlay'
    const { paused } = engine.audio
    switch (c.command) {
      case 'pause':
        engine.pause()
        return ''
      case 'play':
      case 'toggle':
        if (paused) P.toggle()
        else if (c.command === 'toggle') {
          engine.pause()
          return ''
        }
        return await sounds()
      case 'next':
      case 'previous': {
        if (c.command === 'next') P.next()
        else P.prev()
        // the start of a song that is paused stays paused
        return c.command === 'previous' && paused && engine.audio.paused ? '' : await sounds()
      }
      case 'seek':
        if (!isFinite(engine.audio.duration)) return 'nothingToPlay'
        P.seek(c.value!)
        return ''
    }
    return 'commandFailed'
  } catch (e) {
    return e instanceof ApiError && e.status === 404 ? 'notFound' : 'commandFailed'
  }
}

/** Connects the page until the returned function is called. */
export function startRemote() {
  let ws: WebSocket | undefined
  let id = deviceId()
  let stopped = false
  let retry = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let queued = false
  let last = ''
  let sentAt = 0

  const send = (m: object) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m))
  /** sends the state if something changed, or `moved`: the position is not where it was going */
  const report = (moved = false) => {
    const state = playerState()
    const key = JSON.stringify({ ...state, position: 0 })
    if (!moved && key === last) return
    last = key
    sentAt = Date.now()
    send({ type: 'state', state })
  }
  const sayName = () => send({ type: 'name', name: deviceName() })
  // another tab of this browser was renamed
  const onStorage = (e: StorageEvent) => e.key === NAME_KEY && sayName()
  const watch = () => void send({ type: 'watch', on: watchers > 0 })
  sendWatch = watch
  // one action changes several things at once
  const soon = () => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      report()
    })
  }
  const moved = () => report(true)
  // also finds the next lyric line; the position is told again now and then
  const tick = () => report(Date.now() - sentAt > 15_000)

  const connect = () => {
    clearTimeout(timer)
    if (stopped) return
    const url = new URL('/api/devices/connect', location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    ws = socket
    let opened = 0
    socket.onopen = () => {
      opened = Date.now()
      send({ type: 'hello', id, name: deviceName(), mobile: describeUserAgent(navigator.userAgent).mobile })
      report(true)
      useDevices.setState({ self: id, connected: true })
      if (watchers) sendWatch?.()
    }
    socket.onmessage = async (e: MessageEvent<string>) => {
      const c = JSON.parse(e.data) as Command | { type: 'devices'; devices: PlayingDevice[] }
      if (c.type === 'devices') {
        if (watchers) useDevices.setState({ devices: c.devices })
        return
      }
      if (c.type !== 'command') return
      if (c.command === 'handover') {
        const data = handover()
        return void send({ type: 'answer', id: c.id, code: data ? '' : 'nothingToPlay', data })
      }
      if (c.command === 'rename') {
        if (c.name) localStorage.setItem(NAME_KEY, c.name)
        else localStorage.removeItem(NAME_KEY)
        sayName()
        return void send({ type: 'answer', id: c.id, code: '' })
      }
      const code = await runCommand(c)
      report(true) // before the answer, which shows it
      send({ type: 'answer', id: c.id, code })
    }
    socket.onclose = (e) => {
      if (ws !== socket) return
      ws = undefined
      useDevices.setState({ connected: false, devices: undefined })
      if (e.code === SESSION_ENDED) stopped = true // logging in again starts all this anew
      if (stopped) return
      if (opened && Date.now() - opened > 10_000) retry = 0
      if (e.code === REPLACED) id = deviceId(true)
      // seconds at first, up to a minute: a proxy may not pass WebSockets on
      timer = setTimeout(connect, Math.min(60_000, 1000 * 2 ** retry++) * (0.75 + Math.random() / 2))
    }
  }
  /** at once when there is a reason to think it works again */
  const again = () => {
    if (document.hidden || ws) return
    retry = 0
    connect()
  }

  const { audio } = engine
  const jumps = ['play', 'playing', 'pause', 'seeked', 'ratechange', 'loadedmetadata']
  for (const e of jumps) audio.addEventListener(e, moved)
  audio.addEventListener('timeupdate', tick)
  const unsubscribe = usePlayer.subscribe(soon)
  window.addEventListener('online', again)
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', again)
  connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    for (const e of jumps) audio.removeEventListener(e, moved)
    audio.removeEventListener('timeupdate', tick)
    unsubscribe()
    window.removeEventListener('online', again)
    window.removeEventListener('storage', onStorage)
    if (sendWatch === watch) sendWatch = undefined
    useDevices.setState({ connected: false, devices: undefined })
    document.removeEventListener('visibilitychange', again)
    ws?.close()
  }
}
