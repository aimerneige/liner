import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../api/client'

const { engine } = vi.hoisted(() => {
  class FakeAudio extends EventTarget {
    src = ''
    currentTime = 0
    duration = NaN
    playbackRate = 1
    paused = true
    getAttribute() {
      return this.src || null
    }
    removeAttribute() {
      this.src = ''
    }
    load() {}
    prepare() {}
  }
  const audio = new FakeAudio()
  const engine = {
    audio,
    karaoke: false,
    lyricTime: 0,
    load: vi.fn((url: string | null) => {
      audio.src = url ?? ''
    }),
    setSongGain: vi.fn(),
    fadeOut: vi.fn(),
    endFade: vi.fn(),
    /** as in a page nobody has clicked in */
    blocked: false,
    play: vi.fn(async () => {
      if (engine.blocked) return
      audio.paused = false
      audio.dispatchEvent(new Event('play'))
    }),
    pause: vi.fn(() => {
      audio.paused = true
      audio.dispatchEvent(new Event('pause'))
    }),
    toggle: vi.fn(() => void (audio.paused ? engine.play() : engine.pause())),
    seek: vi.fn((t: number) => void (audio.currentTime = t)),
    setVolume: vi.fn(),
    setAccompaniment: vi.fn(),
  }
  return { engine }
})
vi.mock('../audio/engine', () => ({ engine }))

import { usePlayer } from '../store/player'
import { playerState, runCommand, startRemote } from './remote'

const song = (id: string) => ({ id, title: 'T' + id, album: 'Al', albumId: 'al', artist: 'A', track: 1, discNumber: 1, duration: 200, coverUrl: '' }) as Song

class FakeSocket {
  static OPEN = 1
  static all: FakeSocket[] = []
  readyState = 1
  sent: { type: string; id?: string; code?: string; state?: { playing: boolean } }[] = []
  onopen?: () => void
  onmessage?: (e: { data: string }) => void
  onclose?: (e: { code: number }) => void
  constructor() {
    FakeSocket.all.push(this)
  }
  send(m: string) {
    this.sent.push(JSON.parse(m))
  }
  close() {}
}
const cmd = (command: string, more = {}) => ({ type: 'command' as const, id: 'c', command, ...more })

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/songs/2')) return new Response(JSON.stringify(song('2')))
    if (url.includes('/albums/al')) return new Response(JSON.stringify({ discs: [{ tracks: ['1', '2'].map(song) }] }))
    if (url.includes('/albums/')) return new Response('{"error":"not found"}', { status: 404 })
    return new Response('{"found":false}')
  })
})
afterEach(() => {
  usePlayer.getState().clear()
  engine.blocked = false
  FakeSocket.all = []
  sessionStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const run = async (c: ReturnType<typeof cmd>) => {
  const p = runCommand(c)
  await vi.advanceTimersByTimeAsync(5000)
  return p
}

describe('commands from elsewhere', () => {
  it('plays the album of a song from that song on', async () => {
    expect(await run(cmd('play', { songId: '2' }))).toBe('')
    expect(playerState()).toMatchObject({ playing: true, song: { id: '2', disc: 1 } })
    expect(usePlayer.getState().queue).toHaveLength(2)
    expect(await run(cmd('pause'))).toBe('')
    expect(playerState().playing).toBe(false)
  })
  it('goes on with what another device played', async () => {
    const h = { albumId: 'al', songs: ['2', '1', 'gone'], unshuffled: ['1', '2'], index: 0, position: 42, albums: { ids: ['al', 'b'], at: 0 }, repeat: 'all', source: 'artist' }
    const p = runCommand(cmd('take', { data: h }))
    await vi.advanceTimersByTimeAsync(50)
    engine.audio.dispatchEvent(new Event('loadedmetadata'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(await p).toBe('')
    const P = usePlayer.getState()
    expect([P.queue.map((s) => s.id), P.unshuffled?.map((s) => s.id), P.repeat, P.albums]).toEqual([['2', '1'], ['1', '2'], 'all', h.albums])
    expect(playerState()).toMatchObject({ playing: true, position: 42, song: { id: '2' } })
    expect(await run(cmd('take', { data: { ...h, index: 2 } }))).toBe('notFound')
    usePlayer.setState({ repeat: 'off' })
  })
  it('says why nothing plays', async () => {
    expect(await run(cmd('play'))).toBe('nothingToPlay')
    expect(await run(cmd('play', { albumId: 'gone' }))).toBe('notFound')
    expect(await run(cmd('play', { albumId: 'al', songId: '9' }))).toBe('notFound')
    engine.blocked = true
    expect(await run(cmd('play', { albumId: 'al' }))).toBe('autoplayBlocked')
    expect(await run(cmd('dance'))).toBe('commandFailed')
  })
})

describe('the connection', () => {
  it('says hello, reports changes and answers', async () => {
    const stop = startRemote()
    const [ws] = FakeSocket.all
    ws.onopen!()
    expect(ws.sent.map((m) => m.type)).toEqual(['hello', 'state'])
    ws.onmessage!({ data: JSON.stringify(cmd('play', { albumId: 'al' })) })
    await vi.advanceTimersByTimeAsync(1000)
    expect(ws.sent.at(-1)).toEqual({ type: 'answer', id: 'c', code: '' })
    expect(ws.sent.at(-2)!.state!.playing).toBe(true)
    stop()
  })
  it('takes a new id when another page has it, and stops when logged out', async () => {
    const stop = startRemote()
    const id = () => {
      const ws = FakeSocket.all.at(-1)!
      ws.onopen!()
      return ws.sent[0].id
    }
    const first = id()
    FakeSocket.all[0].onclose!({ code: 1006 })
    await vi.advanceTimersByTimeAsync(2000)
    expect(id()).toBe(first)
    FakeSocket.all[1].onclose!({ code: 4000 })
    await vi.advanceTimersByTimeAsync(4000)
    expect(id()).not.toBe(first)
    FakeSocket.all[2].onclose!({ code: 1008 })
    await vi.advanceTimersByTimeAsync(120_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(FakeSocket.all).toHaveLength(3)
    stop()
  })
})
