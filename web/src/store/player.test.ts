import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../api/client'

const { engine } = vi.hoisted(() => {
  class FakeAudio extends EventTarget {
    src = ''
    currentTime = 0
    duration = NaN
    paused = true
    error: { code: number } | null = null
    getAttribute() {
      return this.src || null
    }
    removeAttribute() {
      this.src = ''
    }
    load() {}
    prepare = vi.fn<(url: string | null, gain?: number) => void>()
  }
  const audio = new FakeAudio()
  const set = (paused: boolean) => {
    audio.paused = paused
    audio.dispatchEvent(new Event(paused ? 'pause' : 'play'))
  }
  return {
    engine: {
      audio,
      karaoke: false,
      play: vi.fn(async () => set(false)),
      pause: vi.fn(() => set(true)),
      toggle: vi.fn(() => set(!audio.paused)),
      seek: vi.fn((t: number) => {
        audio.currentTime = t
      }),
      load: vi.fn((url: string | null) => {
        audio.src = url ?? ''
      }),
      setSongGain: vi.fn(),
      fadeOut: vi.fn(),
      endFade: vi.fn(),
      setVolume: vi.fn(),
      setAccompaniment: vi.fn(),
    },
  }
})
vi.mock('../audio/engine', () => ({ engine }))

import { setSleep, useSleep } from '../lib/sleep'
import { useStore as useLumina } from '../lumina/core/store'
import { useUI } from './ui'
import { usePlayer } from './player'

const song = (id: string, more: Partial<Song> = {}): Song => ({
  id, title: 'T' + id, album: 'Al', albumId: 'al', artist: 'A', track: 1, discNumber: 1, duration: 200, coverUrl: '', starred: false, hasLyrics: false, ...more,
}) as Song
const songs = (ids: string) => [...ids].map((id) => song(id))

const P = () => usePlayer.getState()
const ids = () => P().queue.map((s) => s.id).join('')
const now = () => P().current()?.id
/** the requests made to a path, the answers all being "nothing there" */
const fetched = vi.fn(async (url: string) => (url.includes('/scrobble') ? new Response(null, { status: 204 }) : new Response('{"found":false}')))
const scrobbles = () => fetched.mock.calls.map(([url]) => url).filter((url) => url.includes('submission=true'))
const settled = () => vi.waitFor(() => expect([P().lyricsStatus, P().accompanimentStatus]).toEqual(['none', 'none']))
const fire = (name: string) => engine.audio.dispatchEvent(new Event(name))
/** the song sounds for this long, a second at a time */
const listen = (seconds: number) => {
  for (let i = 0; i < seconds; i++) {
    engine.audio.currentTime++
    fire('timeupdate')
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetched)
})
afterEach(async () => {
  P().clear()
  usePlayer.setState({ repeat: 'off' })
  engine.audio.currentTime = 0
  fire('timeupdate')
  engine.audio.error = null
  useUI.setState({ toasts: [] })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetched.mockClear()
})

describe('play queue', () => {
  it('plays from the chosen song, and another list takes its place', () => {
    P().playList(songs('abc'), 1, { source: 'album' })
    expect([ids(), now(), P().playing, P().source]).toEqual(['abc', 'b', true, 'album'])
    expect(engine.audio.src).toContain('b')
    P().playList(songs('xyz'), 2)
    expect([ids(), now(), P().playing]).toEqual(['xyz', 'z', true])
    P().playList([]) // nothing to play: go on
    expect([ids(), now()]).toEqual(['xyz', 'z'])
    P().clear()
    expect([now(), P().playing, engine.audio.src]).toEqual([undefined, false, ''])
  })

  it('goes on at the end of a song as repeat says', () => {
    P().playList(songs('ab'))
    fire('ended')
    expect(now()).toBe('b')
    fire('ended') // the last one: stop there
    expect([now(), P().playing]).toEqual(['b', false])

    P().cycleRepeat()
    expect(P().repeat).toBe('all')
    fire('ended')
    expect(now()).toBe('a')

    P().cycleRepeat()
    expect(P().repeat).toBe('one')
    engine.audio.currentTime = 199
    fire('ended')
    expect([now(), engine.audio.currentTime]).toEqual(['a', 0])
    P().next() // asked for by hand
    expect(now()).toBe('b')
    P().cycleRepeat()
    expect(P().repeat).toBe('off')
    P().next()
    expect(now()).toBe('a')
  })

  it('goes back to the start of the song first, then to the one before', () => {
    P().playList(songs('abc'), 1)
    engine.audio.currentTime = 10
    P().prev()
    expect([now(), engine.audio.currentTime]).toEqual(['b', 0])
    P().prev()
    expect(now()).toBe('a')
    P().prev()
    expect(now()).toBe('c')
  })

  it('shuffles around the current song and puts the order back', async () => {
    P().playList(songs('abcdef'), 2)
    await settled() // which replaced the song by one with more details
    P().toggleShuffle()
    expect([now(), P().index, [...ids()].sort().join('')]).toEqual(['c', 0, 'abcdef'])
    P().patchSong('c', { title: 'new' })
    P().toggleShuffle()
    expect([ids(), now(), P().index, P().current()?.title]).toEqual(['abcdef', 'c', 2, 'new'])
  })

  it('starts a shuffled list with the song asked for', () => {
    P().playList(songs('abcd'), 3, { shuffle: true })
    expect([now(), P().index, ids().length]).toEqual(['d', 0, 4])
    P().toggleShuffle()
    expect([ids(), P().index]).toEqual(['abcd', 3])
  })

  it('takes over new titles without starting the song again', () => {
    P().playList(songs('ab'))
    const { queue } = P()
    engine.play.mockClear()
    P().syncSongDetails([song('a', { artist: 'Elsewhere' }), song('x')])
    expect(P().queue).toBe(queue) // nothing shown has changed
    P().syncSongDetails([song('a', { title: 'New', artist: 'Elsewhere' })])
    expect(P().current()).toMatchObject({ title: 'New', artist: 'A' })
    expect(engine.play).not.toHaveBeenCalled()
  })
})

describe('albums in a row', () => {
  const library: Record<string, string> = { x: 'ab', none: '', y: 'cd' }
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) => {
      const id = /^\/api\/albums\/(\w+)$/.exec(url)?.[1]
      if (!id) return fetched(url)
      if (!(id in library)) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify({ id, discs: [{ no: 1, tracks: songs(library[id]).map((s) => ({ ...s, albumId: id })) }], assets: [] }))
    })
  })
  const at = () => [ids(), now()].join(' ')
  const comes = (what: string) => vi.waitFor(() => expect(at()).toBe(what))

  it('has one album in the queue and goes on to the next by itself', async () => {
    await P().playAlbums(['x', 'none', 'y'], { source: 'artist' })
    expect([at(), P().source]).toEqual(['ab a', 'artist'])
    fire('ended')
    expect(at()).toBe('ab b')
    fire('ended') // past the album with nothing to play
    await comes('cd c')
    expect([P().playing, P().source]).toEqual([true, 'artist'])
    expect(JSON.parse(localStorage.getItem('liner.player')!).albums).toEqual({ ids: ['x', 'none', 'y'], at: 2 })
    P().prev()
    await comes('ab b')
    P().next()
    await comes('cd c')
    fire('ended')
    fire('ended') // the last album: stop
    await new Promise((r) => setTimeout(r))
    expect([at(), P().playing]).toEqual(['cd d', false])
    P().cycleRepeat()
    fire('ended')
    await comes('ab a')
  })

  it('picks an album at random and plays it in order', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // swaps the two
    await P().playAlbums(['x', 'y'], { shuffle: true })
    expect([at(), P().unshuffled]).toEqual(['cd c', null])
  })

  it('is over once something else is played, also while an album is on its way', async () => {
    await P().playAlbums(['x', 'y'])
    P().jump(1)
    P().next()
    P().playList(songs('z'))
    await new Promise((r) => setTimeout(r))
    expect([at(), P().albums]).toEqual(['z z', null])
  })

  it('stops at the end when the last album has nothing to play', async () => {
    await P().playAlbums(['x', 'none'])
    P().jump(1)
    fire('ended')
    await new Promise((r) => setTimeout(r))
    expect(at()).toBe('ab b')
  })

  it('says when an album cannot be loaded', async () => {
    await P().playAlbums(['x', 'gone'])
    P().jump(1)
    P().next()
    await vi.waitFor(() => expect(useUI.getState().toasts).toMatchObject([{ kind: 'error' }]))
    expect(at()).toBe('ab b')
  })
})

describe('what is kept for the next visit', () => {
  const kept = () => JSON.parse(localStorage.getItem('liner.player')!)

  it('is the queue, the place in it, volume and repeat', () => {
    P().playList(songs('abc'), 1)
    P().setVolume(7)
    expect(P().volume).toBe(1)
    P().setVolume(0.5)
    P().cycleRepeat()
    expect(kept()).toMatchObject({ index: 1, volume: 0.5, repeat: 'all' })
    expect(kept().queue.map((s: Song) => s.id)).toEqual(['a', 'b', 'c'])
    P().setVolume(1)
  })

  it('is the part around the current song of a very long queue', () => {
    P().playList(Array.from({ length: 1200 }, (_, i) => song(`s${i}`)), 700)
    const { queue, index } = kept()
    expect([queue.length, queue[index].id, queue[0].id]).toEqual([500, 's700', 's600'])
  })
})

describe('playback', () => {
  it('counts a song as played after half of it, once', () => {
    P().playList([song('a', { duration: 20 }), song('b', { duration: 1000 })])
    listen(9)
    expect(scrobbles()).toHaveLength(0)
    engine.audio.currentTime += 100 // skipping ahead is not listening
    fire('timeupdate')
    expect(scrobbles()).toHaveLength(0)
    listen(5)
    expect(scrobbles()).toEqual([expect.stringMatching(/^\/api\/songs\/a\/scrobble\?submission=true&at=\d+$/)])

    P().next()
    listen(239)
    expect(scrobbles()).toHaveLength(1)
    listen(2) // four minutes are enough of a long one
    expect(scrobbles()).toHaveLength(2)
  })

  it('plays a file the browser cannot decode as FLAC from the same place, then gives up', () => {
    P().playList([song('alac')])
    engine.audio.currentTime = 42
    engine.audio.error = { code: 3 }
    fire('error')
    expect(engine.audio.src).toContain('format=flac')
    engine.audio.currentTime = 0
    fire('loadedmetadata')
    expect(engine.audio.currentTime).toBe(42)
    expect(useUI.getState().toasts).toHaveLength(0)

    fire('error')
    expect(P().playing).toBe(false)
    expect(useUI.getState().toasts).toMatchObject([{ kind: 'error', text: expect.stringContaining('Talac') }])
  })

  it('says when lyrics could not be loaded, and ignores answers for a song left behind', async () => {
    let answerA = (_: Response) => {}
    vi.stubGlobal('fetch', (url: string) => {
      if (url === '/api/songs/a/lyrics') return new Promise<Response>((resolve) => (answerA = resolve))
      if (url === '/api/songs/b/lyrics') return Promise.resolve(new Response('{}', { status: 500 }))
      return fetched(url)
    })
    P().playList(songs('ab'))
    expect(P().lyricsStatus).toBe('loading')
    P().next()
    await vi.waitFor(() => expect(P().lyricsStatus).toBe('error'))
    answerA(new Response('{"found":true,"content":"[00:01.00]la"}'))
    await new Promise((r) => setTimeout(r))
    expect([P().lyricsStatus, P().lyrics]).toEqual(['error', undefined])
  })
})

describe('what is loaded before a song ends', () => {
  const ready = () => {
    engine.audio.prepare.mockClear()
    engine.audio.duration = 200
    engine.audio.currentTime = 190
    fire('timeupdate')
    return engine.audio.prepare.mock.calls.at(-1)?.[0]
  }
  afterEach(() => void (engine.audio.duration = NaN))

  it('is the song that comes next, if one does', () => {
    P().playList(songs('ab'))
    engine.audio.prepare.mockClear()
    engine.audio.duration = 200
    engine.audio.currentTime = 100
    fire('timeupdate')
    expect(engine.audio.prepare).not.toHaveBeenCalled() // too early
    expect(ready()).toBe('/api/stream/b')
    setSleep({ kind: 'song' })
    expect(ready()).toBeNull()
    setSleep({ kind: 'album' })
    expect(ready()).toBe('/api/stream/b')
    setSleep(null)
    P().jump(1)
    expect(ready()).toBeNull()
    P().cycleRepeat()
    expect(ready()).toBe('/api/stream/a')
    P().cycleRepeat() // one: the same element starts again
    expect(ready()).toBeNull()
  })

  it('is as loud as its tags say', () => {
    P().playList([song('a'), song('b', { replayGain: { albumGain: -6, trackGain: -20 } })])
    useLumina.getState().setSetting('replayGain', 'album')
    ready()
    expect(engine.audio.prepare.mock.calls.at(-1)![1]).toBeCloseTo(0.501, 3)
    P().next()
    expect((engine.load.mock.calls.at(-1) as unknown[])[1]).toBeCloseTo(0.501, 3)
    useLumina.getState().setSetting('replayGain', 'off')
    expect(engine.setSongGain).toHaveBeenLastCalledWith(1)
  })
})

describe('the sleep timer', () => {
  it('stops after the song', () => {
    P().playList(songs('ab'))
    P().cycleRepeat()
    setSleep({ kind: 'song' })
    fire('ended')
    expect([now(), P().playing, useSleep.getState().sleep]).toEqual(['a', false, null])
    fire('ended') // only once
    expect(now()).toBe('b')
  })

  it('stops after the album, whatever repeats', () => {
    P().playList(songs('ab'))
    usePlayer.setState({ repeat: 'one', albums: { ids: ['al', 'x'], at: 0 } })
    setSleep({ kind: 'album' })
    fire('ended')
    expect([now(), P().playing]).toEqual(['b', true])
    fire('ended')
    expect([now(), P().playing, useSleep.getState().sleep]).toEqual(['b', false, null])
  })

  it('fades and stops when the time is up', () => {
    vi.useFakeTimers()
    try {
      engine.fadeOut.mockClear()
      P().playList(songs('ab'))
      setSleep({ kind: 'time', minutes: 1, at: Date.now() + 60_000 })
      vi.advanceTimersByTime(49_000)
      expect(engine.fadeOut).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1000)
      expect(engine.fadeOut).toHaveBeenCalledExactlyOnceWith(10)
      vi.advanceTimersByTime(9000)
      expect(P().playing).toBe(true)
      vi.advanceTimersByTime(1000)
      expect([P().playing, useSleep.getState().sleep]).toEqual([false, null])
      expect(engine.endFade).toHaveBeenLastCalledWith(0.5)

      // changed one's mind while it fades
      void engine.play()
      setSleep({ kind: 'time', minutes: 1, at: Date.now() + 5000 })
      setSleep(null)
      expect(engine.endFade).toHaveBeenLastCalledWith(0)
      vi.advanceTimersByTime(60_000)
      expect(P().playing).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
