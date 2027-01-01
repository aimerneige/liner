import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../api/client'
import { useUI } from '../store/ui'
import { endPlay, flush, heard, openLook, recordLook } from './history'

const song = (id: string): Song =>
  ({ id, title: 'T' + id, album: 'Al', albumId: 'al', artist: 'A', track: 1, discNumber: 1, duration: 200, coverUrl: '', starred: false, hasLyrics: false }) as Song

const ctx = () => ({ source: 'cabinet' as const, shuffle: false, repeat: 'off' })
const outbox = () => JSON.parse(localStorage.getItem('liner.history.outbox') ?? '{"plays":[],"looks":[]}')

describe('listening history', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    useUI.setState({ me: { username: 'ann', isAdmin: false, canEdit: false, netease: false, connected: true, version: '1.0.0' } })
  })
  afterEach(() => {
    endPlay('stopped')
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('records a play when it ends, with how long it was heard', () => {
    heard(song('s1'), 0.5, ctx, false)
    heard(song('s1'), 0.75, ctx, true)
    expect(outbox().plays).toHaveLength(0)
    heard(song('s2'), 0.25, ctx, false) // another song ends the first
    const [p] = outbox().plays
    expect(p).toMatchObject({ songId: 's1', user: 'ann', endReason: 'skipped', source: 'cabinet', karaoke: true })
    expect(p.listened).toBeCloseTo(1.25)
  })

  it('keeps nothing of a play under a second', () => {
    heard(song('s1'), 0.4, ctx, false)
    endPlay('finished')
    expect(outbox().plays).toHaveLength(0)
  })

  it('sends only the logged-in account, and drops what the server took', async () => {
    heard(song('s1'), 1.5, ctx, false)
    endPlay('finished')
    useUI.setState({ me: { username: 'bob', isAdmin: false, canEdit: false, netease: false, connected: true, version: '1.0.0' } })
    recordLook({ id: 'al', name: 'Al', artist: 'A' }, 'pull', 'cabinet')
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await flush()
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.plays).toHaveLength(0)
    expect(body.looks).toMatchObject([{ albumId: 'al', kind: 'pull', from: 'cabinet' }])
    expect(body.looks[0].user).toBeUndefined()
    expect(outbox().looks).toHaveLength(0)
    expect(outbox().plays).toHaveLength(1) // ann's, for when she is back
  })

  it('keeps events when the server is away', async () => {
    recordLook({ id: 'al', name: 'Al', artist: 'A' }, 'open', 'inspector')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 502 })))
    await flush()
    expect(outbox().looks).toHaveLength(1)
  })

  it('times a lasting look and counts its pages', () => {
    const look = openLook({ id: 'al', name: 'Al', artist: 'A' }, 'booklet', 'album')
    look.turned()
    look.turned()
    vi.advanceTimersByTime(12_000)
    look.close()
    look.close()
    const looks = outbox().looks
    expect(looks).toHaveLength(1)
    expect(looks[0]).toMatchObject({ kind: 'booklet', pages: 2, seconds: 12 })
  })
})
