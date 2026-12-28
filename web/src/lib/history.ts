/**
 * Listening history: what was played, and which cases were looked at. Each
 * play and look gets an id here, so one sent twice is stored once; the server
 * keeps the longest version of a play. What could not be sent waits in
 * localStorage, with the account it belongs to, for the next time.
 */
import { api, ApiError, type Song } from '../api/client'
import { useUI } from '../store/ui'

export type PlaySource = 'library' | 'album' | 'cabinet' | 'inspector' | 'artist' | 'search' | 'restored' | 'stats'
export type PlayEnd = 'finished' | 'skipped' | 'stopped' | 'closed' | 'error'
export type LookKind = 'pull' | 'open' | 'booklet' | 'inspect' | 'obi' | 'slipcase'
export type LookFrom = 'cabinet' | 'inspector' | 'album' | 'nowplaying'

interface PlayEvent {
  id: string
  user: string
  songId: string
  startedAt: string
  endedAt: string
  listened: number
  endReason: PlayEnd
  source?: PlaySource
  shuffle: boolean
  repeat: string
  karaoke: boolean
  title: string
  artist: string
  album: string
  albumId: string
  discNo: number
  track: number
  year?: number
  duration: number
  genre?: string
}

interface LookEvent {
  id: string
  user: string
  albumId: string
  kind: LookKind
  from?: LookFrom
  at: string
  seconds?: number
  pages?: number
  album: string
  artist: string
}

interface Outbox {
  plays: PlayEvent[]
  looks: LookEvent[]
}

const OUTBOX_KEY = 'liner.history.outbox'
const CURRENT_KEY = 'liner.history.current'
/** a browser offline for weeks keeps no more than this */
const MAX_WAITING = 2000
const BATCH = 100
const PAUSE_ENDS_PLAY = 30 * 60_000

/** an id for an event; crypto.randomUUID is missing over plain http */
export function eventId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

const me = () => useUI.getState().me?.username

function readOutbox(): Outbox {
  try {
    const o = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '{}')
    return { plays: Array.isArray(o.plays) ? o.plays : [], looks: Array.isArray(o.looks) ? o.looks : [] }
  } catch {
    return { plays: [], looks: [] }
  }
}

function writeOutbox(o: Outbox) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify({ plays: o.plays.slice(-MAX_WAITING), looks: o.looks.slice(-MAX_WAITING) }))
  } catch {
    /* storage full or off: the events are lost */
  }
}

/** put a play in the outbox, in place of an earlier version of it */
function queuePlay(p: PlayEvent) {
  const o = readOutbox()
  o.plays = o.plays.filter((x) => x.id !== p.id)
  o.plays.push(p)
  writeOutbox(o)
}

function queueLook(l: LookEvent) {
  const o = readOutbox()
  o.looks.push(l)
  writeOutbox(o)
}

/* ---- sending ----------------------------------------------------------- */

let timer = 0
let sending = false

/** send what waits, soon; several events in a row go together */
export function flushSoon(delay = 3000) {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void flush(), delay)
}

/**
 * Send what waits for the account logged in. Sent events leave the outbox
 * once the server took them; when the page is going away the answer never
 * comes, and they are sent again next time, which the ids make harmless.
 */
export async function flush() {
  const user = me()
  if (!user || sending) return
  const o = readOutbox()
  const plays = o.plays.filter((p) => p.user === user).slice(0, BATCH)
  const looks = o.looks.filter((l) => l.user === user).slice(0, BATCH * 2)
  if (!plays.length && !looks.length) return
  sending = true
  try {
    const res = await fetch('/api/stats/events', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plays: plays.map(strip), looks: looks.map(strip) }),
    })
    if (!res.ok) return
    // a play may have grown while it was being sent: that one stays
    const sent = new Map([...plays, ...looks].map((e) => [e.id, JSON.stringify(e)]))
    const left = <T extends { id: string }>(x: T) => sent.get(x.id) !== JSON.stringify(x)
    const now = readOutbox()
    const rest = { plays: now.plays.filter(left), looks: now.looks.filter(left) }
    writeOutbox(rest)
    if (rest.plays.some((p) => p.user === user) || rest.looks.some((l) => l.user === user)) flushSoon(500)
  } catch {
    /* offline: next time */
  } finally {
    sending = false
  }
}

function strip<T extends { user: string }>(e: T): Omit<T, 'user'> {
  const { user: _, ...rest } = e
  return rest
}

/* ---- Navidrome's play counts --------------------------------------------- */

const COUNTS_KEY = 'liner.history.counts'

interface Count {
  user: string
  songId: string
  at: number
}

function readCounts(): Count[] {
  try {
    const l = JSON.parse(localStorage.getItem(COUNTS_KEY) ?? '[]')
    return Array.isArray(l) ? l : []
  } catch {
    return []
  }
}

function writeCounts(l: Count[]) {
  try {
    localStorage.setItem(COUNTS_KEY, JSON.stringify(l.slice(-MAX_WAITING)))
  } catch {
    /* storage full or off */
  }
}

/** the server was not there, rather than refusing */
const unanswered = (e: unknown) => !(e instanceof ApiError) || e.status >= 500

/** The song was played for long enough to count; told later when there is no connection. */
export function countPlay(songId: string) {
  const user = me()
  const at = Date.now()
  api.scrobble(songId, true, at).catch((e) => user && unanswered(e) && writeCounts([...readCounts(), { user, songId, at }]))
}

let counting = false
async function flushCounts() {
  const user = me()
  if (!user || counting) return
  counting = true
  try {
    for (const c of readCounts().filter((c) => c.user === user)) {
      try {
        await api.scrobble(c.songId, true, c.at)
      } catch (e) {
        if (unanswered(e)) return
      }
      writeCounts(readCounts().filter((x) => x.at !== c.at || x.songId !== c.songId))
    }
  } finally {
    counting = false
  }
}

/* ---- the play going on ------------------------------------------------- */

interface Current {
  event: PlayEvent
  song: Song
}

let current: Current | null = null
let savedAt = 0

export interface PlayContext {
  source?: PlaySource
  shuffle: boolean
  repeat: string
}

/**
 * Count dt seconds heard of song. A play starts with its first second heard,
 * so a song loaded but never played leaves nothing.
 */
export function heard(song: Song, dt: number, ctx: () => PlayContext, karaoke: boolean) {
  const user = me()
  if (!user) return
  const now = Date.now()
  if (current && current.song.id !== song.id) endPlay('skipped')
  // paused for long: what follows is another time of listening
  else if (current && now - Date.parse(current.event.endedAt) > PAUSE_ENDS_PLAY) endPlay('stopped')
  if (!current) {
    const c = ctx()
    current = {
      song,
      event: {
        id: eventId(),
        user,
        songId: song.id,
        startedAt: new Date(now - dt * 1000).toISOString(),
        endedAt: new Date(now).toISOString(),
        listened: 0,
        endReason: 'closed',
        source: c.source,
        shuffle: c.shuffle,
        repeat: c.repeat,
        karaoke: false,
        title: song.title,
        artist: song.artist,
        album: song.album,
        albumId: song.albumId,
        discNo: song.discNumber,
        track: song.track,
        year: song.year,
        duration: Math.round(song.duration),
        genre: song.genre,
      },
    }
  }
  const e = current.event
  e.listened += dt
  e.endedAt = new Date(now).toISOString()
  e.karaoke ||= karaoke
  // a tab that is killed leaves this behind, for the next start
  if (now - savedAt > 5000) {
    savedAt = now
    try {
      localStorage.setItem(CURRENT_KEY, JSON.stringify(e))
    } catch {
      /* ignore */
    }
  }
}

/** the play going on ends: the next song, the end of the queue, an error */
export function endPlay(reason: PlayEnd) {
  if (!current) return
  const e = { ...current.event, endReason: reason }
  current = null
  localStorage.removeItem(CURRENT_KEY)
  if (e.listened >= 1) {
    queuePlay(e)
    flushSoon()
  }
}

/** the page may be going away: send how far the play got, and keep playing */
function sendProgress() {
  if (current && current.event.listened >= 1) queuePlay({ ...current.event, endReason: 'closed' })
  void flush()
}

/* ---- looks ------------------------------------------------------------- */

interface LookAlbum {
  id: string
  name: string
  artist: string
}

export function recordLook(album: LookAlbum, kind: LookKind, from?: LookFrom) {
  const user = me()
  if (!user || !album.id) return
  queueLook({ id: eventId(), user, albumId: album.id, kind, from, at: new Date().toISOString(), album: album.name, artist: album.artist })
  flushSoon(10_000)
}

const openLooks = new Set<() => void>()

/**
 * A look that lasts: the booklet or the 360° view open. It is recorded when
 * the returned function is called with what was done, or when the page goes
 * away first.
 */
export function openLook(album: LookAlbum, kind: LookKind, from?: LookFrom) {
  const user = me()
  const started = Date.now()
  const id = eventId()
  let pages = 0
  let done = false
  const close = () => {
    if (done) return
    done = true
    openLooks.delete(close)
    if (!user || !album.id) return
    queueLook({
      id, user, albumId: album.id, kind, from, at: new Date(started).toISOString(),
      seconds: Math.round((Date.now() - started) / 100) / 10, pages, album: album.name, artist: album.artist,
    })
    flushSoon(10_000)
  }
  openLooks.add(close)
  return {
    turned: () => void pages++,
    close,
  }
}

/* ---- wiring ------------------------------------------------------------ */

function sendWaiting() {
  flushSoon(1000)
  void flushCounts()
}

let started = false

/** start sending once logged in; a play cut off last time is sent as closed */
export function startHistory() {
  if (started) return
  started = true
  try {
    const left = localStorage.getItem(CURRENT_KEY)
    if (left) {
      localStorage.removeItem(CURRENT_KEY)
      const e = JSON.parse(left) as PlayEvent
      if (e?.id && e.listened >= 1) queuePlay({ ...e, endReason: 'closed' })
    }
  } catch {
    /* ignore */
  }
  window.addEventListener('pagehide', () => {
    for (const close of openLooks) close()
    sendProgress()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendProgress()
  })
  useUI.subscribe((s, prev) => {
    if (s.me?.username && !s.offline && (s.me.username !== prev.me?.username || (prev.unreachable && !s.unreachable))) sendWaiting()
  })
  window.addEventListener('online', sendWaiting)
  sendWaiting()
}
