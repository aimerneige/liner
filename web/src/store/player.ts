import { create } from 'zustand'
import { api, sized, type AccompanimentPayload, type LyricTranslation, type LyricsPayload, type Song } from '../api/client'
import { engine } from '../audio/engine'
import { plainPlayback } from '../audio/ios'
import { songGain } from '../audio/replaygain'
import { sourceOf } from '../audio/quality'
import { fallbackSource, forgetFallback, rereadSource } from '../audio/source'
import { albumOf, lyricsOf, pictureFrom } from '../lib/downloads'
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/color'
import { countPlay, endPlay, heard, type PlaySource } from '../lib/history'
import { shuffled } from '../lib/format'
import { setSleep, stopsAfter, tickSleep, useSleep } from '../lib/sleep'
import { buildLyrics, lyricOffset } from '../lyrics/load'
import { pickTranslation } from '../lyrics/langs'
import { useStore as useLumina } from '../lumina/core/store'
import type { Lyrics } from '../lyrics/types'
import { t, useI18nStore } from '../i18n'
import { toast } from './ui'

export type Repeat = 'off' | 'all' | 'one'

/**
 * Something on screen that has to get out of the way before Now Playing
 * slides up (the cabinet's pulled-out case flies back to its slot first).
 */
let nowPlayingGate: (() => Promise<void>) | null = null
export function setNowPlayingGate(gate: (() => Promise<void>) | null) {
  nowPlayingGate = gate
  return () => {
    if (nowPlayingGate === gate) nowPlayingGate = null
  }
}
let gating = false
export type LyricsStatus = 'idle' | 'loading' | 'ready' | 'none' | 'error'

interface PlayerState {
  /** what plays: the songs of one album */
  queue: Song[]
  /** the albums played one after another (an artist's), and which of them is the queue */
  albums: { ids: string[]; at: number } | null
  /** original order when shuffle is on */
  unshuffled: Song[] | null
  index: number
  playing: boolean
  duration: number
  repeat: Repeat
  volume: number
  nowPlayingOpen: boolean
  palette: Palette
  lyrics?: Lyrics
  lyricsPayload?: LyricsPayload
  /** which of the payload's translations is on the lyrics' lines */
  lyricsTranslation?: LyricTranslation
  lyricsStatus: LyricsStatus
  /** lyrics shown temporarily (preview of a search candidate), not saved */
  previewing: boolean
  accompaniment?: AccompanimentPayload
  accompanimentStatus: LyricsStatus
  /** where the queue was started from, for the listening history */
  source: PlaySource

  current: () => Song | undefined
  playList: (songs: Song[], start?: number, opts?: { shuffle?: boolean; source?: PlaySource }) => void
  /** Play whole albums one after another; `shuffle` puts the albums, not their songs, in random order. */
  playAlbums: (ids: string[], opts?: { shuffle?: boolean; source?: PlaySource }) => Promise<void>
  /** goes on with what another device played, see lib/remote.ts */
  takeOver: (songs: Song[], index: number, position: number, more: Pick<PlayerState, 'unshuffled' | 'albums' | 'repeat' | 'source'>) => void
  jump: (i: number) => void
  next: (auto?: boolean) => void
  prev: () => void
  /** to the song before, wherever the current one is */
  back: () => void
  toggle: () => void
  seek: (t: number) => void
  setVolume: (v: number) => void
  /** mutes, or goes back to the volume before muting */
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  clear: () => void
  setNowPlaying: (open: boolean) => void
  setLyricsPayload: (p: LyricsPayload | undefined, preview?: boolean) => void
  reloadLyrics: () => Promise<void>
  setAccompanimentPayload: (p: AccompanimentPayload | undefined) => void
  reloadAccompaniment: () => Promise<void>
  /** Update display metadata in place without interrupting playback. */
  syncSongDetails: (songs: Song[]) => void
  patchSong: (id: string, patch: Partial<Song>) => void
}

const PERSIST_KEY = 'liner.player'

/** the nearest volume there is: on iOS, only the device's own or silence */
const settable = (v: number) => (plainPlayback && v > 0 ? 1 : v)

function persisted(): Partial<PlayerState> {
  try {
    const p = JSON.parse(localStorage.getItem(PERSIST_KEY) ?? '{}')
    const all: Song[] = Array.isArray(p.queue) ? p.queue : []
    // older versions kept songs of several albums
    const cur = all[p.index]
    const queue = cur ? all.filter((s) => s.albumId === cur.albumId) : []
    return {
      queue,
      index: cur ? queue.indexOf(cur) : -1,
      albums: Array.isArray(p.albums?.ids) && p.albums.ids[p.albums.at] ? p.albums : null,
      volume: typeof p.volume === 'number' ? settable(p.volume) : 1,
      repeat: p.repeat ?? 'off',
    }
  } catch {
    return {}
  }
}

const paletteCache = new Map<string, Palette>()
let lyricAbort: AbortController | null = null
let accAbort: AbortController | null = null
let scrobbled = false
let listened = 0
let resumeAt = 0

/** Counts what was asked to play, so that an album arriving late does not replace a later choice. */
let turn = 0
export function takeTurn() {
  const mine = ++turn
  return () => mine === turn
}

/** the album after this one, fetched while the last song plays so that there is no gap */
let ahead: { id: string; songs: Promise<Song[]>; list?: Song[] } | null = null
function albumSongs(id: string) {
  if (ahead?.id === id) return ahead.songs
  const songs = albumOf(id).then((d) => d.discs.flatMap((x) => x.tracks))
  const entry: NonNullable<typeof ahead> = { id, songs }
  ahead = entry
  songs.then(
    (list) => void (entry.list = list),
    () => {
      if (ahead === entry) ahead = null
    },
  )
  return songs
}

/** how loud to play a song; iOS cannot */
const gainOf = (s: Song | undefined) => (plainPlayback ? 1 : songGain(s, useLumina.getState().settings.replayGain))

/** seconds before the end of a song at which the next is loaded */
const LOAD_AHEAD = 20

/** The song that next(true) will go to, as far as that is known. */
function upcoming(): Song | undefined {
  const { queue, index, repeat, albums, unshuffled } = usePlayer.getState()
  const last = index === queue.length - 1
  if (stopsAfter(last)) return
  if (!last) return repeat === 'one' && !pastRepeat() ? undefined : queue[index + 1]
  if (repeat === 'one') return
  const following = albums && (albums.at + 1 < albums.ids.length || repeat === 'all') && albums.ids[(albums.at + 1) % albums.ids.length]
  // shuffled, the song it starts with is picked then
  if (following) return ahead?.id === following && !unshuffled ? ahead.list?.[0] : undefined
  return repeat === 'all' ? queue[0] : undefined
}

/** to stop after the album, it has to be played on */
const pastRepeat = () => useSleep.getState().sleep?.kind === 'album'

/** the volume before muting */
let unmuted = 1

export const usePlayer = create<PlayerState>((set, get) => {
  const init = persisted()

  /** Load the current queue entry into the audio element. */
  const load = (autoplay: boolean) => {
    endPlay('skipped') // if the last one was not ended otherwise
    const s = get().current()
    if (!s) {
      engine.setAccompaniment(null, 0)
      engine.load(null)
      set({
        playing: false,
        lyrics: undefined,
        lyricsPayload: undefined,
        lyricsTranslation: undefined,
        lyricsStatus: 'idle',
        accompaniment: undefined,
        accompanimentStatus: 'idle',
      })
      return
    }
    engine.setAccompaniment(
      s.accompanimentSongId ? sourceOf({ id: s.accompanimentSongId }) : null,
      (s.accompanimentOffsetMs ?? 0) / 1000,
    )
    engine.load(sourceOf(s), gainOf(s))
    set({ duration: s.duration })
    scrobbled = false
    listened = 0
    if (autoplay) {
      void engine.play()
      api.scrobble(s.id, false).catch(() => {})
    }
    loadLyrics(s)
    loadAccompaniment(s)
    loadPalette(s)
    updateMediaSession(s)
    const { albums, index, queue } = get()
    if (albums && index === queue.length - 1) void albumSongs(albums.ids[(albums.at + 1) % albums.ids.length]).catch(() => {})
  }

  const start = (songs: Song[], at: number, shuffle: boolean, more: Partial<PlayerState>) => {
    let queue = songs
    let index = at
    let unshuffled: Song[] | null = null
    if (shuffle) {
      unshuffled = songs
      const first = at === 0 ? songs[Math.floor(Math.random() * songs.length)] : songs[at]
      queue = [first, ...shuffled(songs.filter((s) => s !== first))]
      index = 0
    }
    set({ queue, index, unshuffled, ...more })
    load(true)
  }

  /** Go to one of the albums played in a row, or past those with nothing to play. */
  const startAlbum = async (ids: string[], at: number, step: 1 | -1, wrap: boolean, more?: Partial<PlayerState>) => {
    const current = takeTurn()
    try {
      for (let i = 0; i < ids.length; i++) {
        if (!wrap && at + i >= ids.length) return
        const n = (((at + i * step) % ids.length) + ids.length) % ids.length
        const songs = await albumSongs(ids[n])
        if (!current()) return
        ahead = null // the next time it may have changed
        if (!songs.length) continue
        const shuffle = !more && !!get().unshuffled
        return start(songs, step < 0 && !shuffle ? songs.length - 1 : 0, shuffle, { ...more, albums: { ids, at: n } })
      }
    } catch (e) {
      if (current()) toast((e as Error).message, 'error')
    }
  }

  const applyAccompaniment = (p: AccompanimentPayload | undefined) => {
    const active = p?.found && p.accompanimentSongId ? p : undefined
    engine.setAccompaniment(active ? sourceOf({ id: active.accompanimentSongId! }) : null, (active?.offsetMs ?? 0) / 1000)
    set({ accompaniment: p, accompanimentStatus: active ? 'ready' : 'none' })
  }

  const loadAccompaniment = async (s: Song) => {
    accAbort?.abort()
    const ctrl = new AbortController()
    accAbort = ctrl
    set({ accompaniment: undefined, accompanimentStatus: 'loading' })
    try {
      const p = await api.accompaniment(s.id, ctrl.signal)
      if (ctrl.signal.aborted) return
      applyAccompaniment(p)
      get().patchSong(s.id, {
        accompanimentSongId: p.found ? p.accompanimentSongId : undefined,
        accompanimentOffsetMs: p.found ? p.offsetMs : undefined,
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      set({ accompanimentStatus: 'error' })
    }
  }

  const loadLyrics = async (s: Song) => {
    lyricAbort?.abort()
    const ctrl = new AbortController()
    lyricAbort = ctrl
    set({ lyrics: undefined, lyricsPayload: undefined, lyricsTranslation: undefined, lyricsStatus: 'loading', previewing: false })
    useLumina.getState().setTrackOffset(s.id, 0)
    try {
      const p = await lyricsOf(s.id, ctrl.signal)
      if (ctrl.signal.aborted) return
      applyLyrics(p, false)
      // the server knows the song's mark; queue entries may be stale
      if ((p.kind ?? undefined) !== s.kind) get().patchSong(s.id, { kind: p.kind })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      set({ lyricsStatus: 'error' })
    }
  }

  const applyLyrics = (p: LyricsPayload | undefined, preview: boolean) => {
    const tr = pickTranslation(p?.translations, useLumina.getState().settings.translationPref, useI18nStore.getState().locale)
    const ly = buildLyrics(p, get().duration, tr)
    useLumina.getState().setTrackOffset(get().current()?.id ?? null, lyricOffset(p, ly))
    set({ lyricsPayload: p, lyricsTranslation: tr, lyrics: ly, lyricsStatus: ly ? 'ready' : 'none', previewing: preview })
  }
  // another translation language (chosen, or the interface's) redraws the lines
  const reapply = () => {
    const { lyricsPayload: p, lyricsStatus, previewing } = get()
    if (!p?.translations?.length || lyricsStatus !== 'ready') return
    const tr = pickTranslation(p.translations, useLumina.getState().settings.translationPref, useI18nStore.getState().locale)
    if (tr !== get().lyricsTranslation) applyLyrics(p, previewing)
  }
  useLumina.subscribe((s, prev) => s.settings.translationPref !== prev.settings.translationPref && reapply())
  useI18nStore.subscribe((s, prev) => s.locale !== prev.locale && reapply())

  const loadPalette = async (s: Song) => {
    const url = sized(s.coverUrl, 200)
    if (!url) return set({ palette: DEFAULT_PALETTE })
    const hit = paletteCache.get(url)
    if (hit) return set({ palette: hit })
    try {
      const p = await extractPalette(url)
      paletteCache.set(url, p)
      if (get().current()?.id === s.id) set({ palette: p })
    } catch {
      set({ palette: DEFAULT_PALETTE })
    }
  }

  return {
    queue: init.queue ?? [],
    albums: init.albums ?? null,
    unshuffled: null,
    index: init.index ?? -1,
    playing: false,
    duration: 0,
    repeat: init.repeat ?? 'off',
    volume: init.volume ?? 1,
    nowPlayingOpen: false,
    palette: DEFAULT_PALETTE,
    lyricsStatus: 'idle',
    previewing: false,
    accompanimentStatus: 'idle',
    source: 'restored',

    current: () => get().queue[get().index],

    playList(songs, at = 0, opts) {
      if (!songs.length) return
      takeTurn()
      start(songs, at, !!opts?.shuffle, { source: opts?.source ?? 'album', albums: null })
    },
    async playAlbums(ids, opts) {
      if (ids.length) await startAlbum(opts?.shuffle ? shuffled(ids) : ids, 0, 1, false, { source: opts?.source ?? 'album' })
    },
    takeOver(songs, index, position, more) {
      takeTurn()
      start(songs, index, false, more)
      const { src } = engine.audio
      if (position > 0) engine.audio.addEventListener('loadedmetadata', () => engine.audio.src === src && engine.seek(position), { once: true })
    },
    jump(i) {
      if (i < 0 || i >= get().queue.length) return
      takeTurn()
      set({ index: i })
      load(true)
    },
    next(auto = false) {
      const { queue, index, repeat, albums } = get()
      if (!queue.length) return
      if (auto && stopsAfter(index === queue.length - 1)) {
        setSleep(null)
        set({ playing: false })
        return
      }
      if (auto && repeat === 'one' && !pastRepeat()) {
        engine.seek(0)
        void engine.play()
        return
      }
      if (index + 1 < queue.length) set({ index: index + 1 })
      else if (albums && (albums.at + 1 < albums.ids.length || repeat === 'all' || !auto)) return void startAlbum(albums.ids, albums.at + 1, 1, !auto || repeat === 'all')
      else if (repeat === 'all' || !auto) set({ index: 0 })
      else {
        set({ playing: false })
        return
      }
      takeTurn()
      load(true)
    },
    prev() {
      if (engine.audio.currentTime > 3) {
        endPlay('skipped') // from the start is another play
        return engine.seek(0)
      }
      get().back()
    },
    back() {
      const { index, queue, albums } = get()
      if (!queue.length) return
      if (index === 0 && albums) return void startAlbum(albums.ids, albums.at - 1, -1, true)
      takeTurn()
      set({ index: index > 0 ? index - 1 : queue.length - 1 })
      load(true)
    },
    toggle() {
      const s = get().current()
      if (!s) return
      if (!engine.audio.src) {
        load(true)
        if (resumeAt > 0) {
          const t = resumeAt
          engine.audio.addEventListener('loadedmetadata', () => engine.seek(t), { once: true })
          resumeAt = 0
        }
        return
      }
      engine.toggle()
    },
    seek: (t) => engine.seek(t),
    setVolume(v) {
      v = settable(Math.max(0, Math.min(1, v)))
      engine.setVolume(v)
      set({ volume: v })
    },
    toggleMute() {
      const { volume, setVolume } = get()
      if (volume > 0) unmuted = volume
      setVolume(volume > 0 ? 0 : unmuted)
    },
    toggleShuffle() {
      const { queue, index, unshuffled } = get()
      const cur = queue[index]
      if (unshuffled) {
        // Metadata edits can replace the same song in each list with different objects.
        let i = unshuffled.indexOf(cur)
        if (i < 0 && cur) i = unshuffled.findIndex((song) => song.id === cur.id)
        set({ queue: unshuffled, unshuffled: null, index: Math.max(0, i) })
      } else {
        if (!cur) return
        const rest = shuffled(queue.filter((_, i) => i !== index))
        set({ unshuffled: queue, queue: [cur, ...rest], index: 0 })
      }
    },
    cycleRepeat() {
      const order: Repeat[] = ['off', 'all', 'one']
      set({ repeat: order[(order.indexOf(get().repeat) + 1) % 3] })
    },
    clear() {
      takeTurn()
      endPlay('stopped')
      setSleep(null)
      engine.pause()
      set({ queue: [], albums: null, unshuffled: null, index: -1 })
      load(false)
    },
    setNowPlaying(open) {
      const gate = nowPlayingGate
      if (!open || !gate) return set({ nowPlayingOpen: open })
      if (gating) return
      gating = true
      void gate()
        .catch(() => {})
        .finally(() => {
          gating = false
          set({ nowPlayingOpen: true })
        })
    },
    setLyricsPayload: (p, preview = false) => applyLyrics(p, preview),
    async reloadLyrics() {
      const s = get().current()
      if (s) await loadLyrics(s)
    },
    setAccompanimentPayload(p) {
      applyAccompaniment(p)
      const s = get().current()
      if (s) {
        get().patchSong(s.id, {
          accompanimentSongId: p?.found ? p.accompanimentSongId : undefined,
          accompanimentOffsetMs: p?.found ? p.offsetMs : undefined,
        })
      }
    },
    async reloadAccompaniment() {
      const s = get().current()
      if (s) await loadAccompaniment(s)
    },
    syncSongDetails(songs) {
      const byId = new Map(songs.map((s) => [s.id, s]))
      const sync = (s: Song) => {
        const fresh = byId.get(s.id)
        if (!fresh || (s.title === fresh.title && s.originalTitle === fresh.originalTitle && s.titleLang === fresh.titleLang && JSON.stringify(s.titles) === JSON.stringify(fresh.titles) && s.coverUrl === fresh.coverUrl)) return s
        return { ...s, title: fresh.title, originalTitle: fresh.originalTitle, titles: fresh.titles, titleLang: fresh.titleLang, coverUrl: fresh.coverUrl }
      }
      const { queue, index, unshuffled, accompaniment } = get()
      const next = queue.map(sync)
      if (next.some((s, i) => s !== queue[i])) {
        set({ queue: next, unshuffled: unshuffled?.map(sync) ?? null })
        if (next[index] && next[index] !== queue[index]) updateMediaSession(next[index])
      }
      if (!accompaniment) return
      const { accompaniment: acc, vocalLink } = accompaniment
      const nextAcc = acc && sync(acc)
      const vocal = vocalLink?.vocal && sync(vocalLink.vocal)
      if (nextAcc !== acc || vocal !== vocalLink?.vocal) {
        set({ accompaniment: { ...accompaniment, accompaniment: nextAcc, vocalLink: vocalLink && { ...vocalLink, vocal } } })
      }
    },
    patchSong(id, patch) {
      const fix = (q: Song[]) => q.map((s) => (s.id === id ? { ...s, ...patch } : s))
      set({ queue: fix(get().queue), unshuffled: get().unshuffled && fix(get().unshuffled!) })
    },
  }
})

/* ---- wire audio element events ---------------------------------------- */

const a = engine.audio
a.addEventListener('play', () => usePlayer.setState({ playing: true }))
a.addEventListener('pause', () => usePlayer.setState({ playing: false }))
a.addEventListener('durationchange', () => {
  if (isFinite(a.duration) && a.duration > 0) usePlayer.setState({ duration: a.duration })
})
a.addEventListener('ended', () => {
  endPlay('finished')
  usePlayer.getState().next(true)
})
a.addEventListener('error', () => {
  const src = a.getAttribute('src')
  if (!src) return
  // The browser cannot decode this file (e.g. ALAC): play it as FLAC instead.
  const at = a.currentTime
  const alt = fallbackSource(src, a.error) ?? rereadSource(src, a.error, at)
  if (alt) {
    const resume = !a.paused
    a.src = alt
    if (at > 0) a.addEventListener('loadedmetadata', () => engine.seek(at), { once: true })
    if (resume) void engine.play()
    return
  }
  forgetFallback(src)
  endPlay('error')
  const s = usePlayer.getState().current()
  toast(t('player.queue.playError', { title: s?.title ?? '' }), 'error')
  usePlayer.setState({ playing: false })
})
const playContext = () => {
  const P = usePlayer.getState()
  return { source: P.source, shuffle: !!P.unshuffled, repeat: P.repeat }
}
useLumina.subscribe((s, prev) => {
  if (s.settings.replayGain !== prev.settings.replayGain) engine.setSongGain(gainOf(usePlayer.getState().current()))
})
let lastT = 0
a.addEventListener('timeupdate', () => {
  const t = a.currentTime
  tickSleep()
  if (a.duration - t < LOAD_AHEAD) {
    const s = upcoming()
    engine.audio.prepare(s ? sourceOf(s) : null, gainOf(s))
  }
  const d = t - lastT
  lastT = t
  const s = usePlayer.getState().current()
  if (d > 0 && d < 2) {
    listened += d
    if (s && !a.paused) heard(s, d, playContext, engine.karaoke)
  }
  if (!s || scrobbled) return
  const need = Math.min(240, (s.duration || a.duration || 0) / 2)
  if (need > 0 && listened >= need) {
    scrobbled = true
    countPlay(s.id)
  }
  // remember position for resume after reload
  if (Math.floor(t) % 5 === 0) localStorage.setItem('liner.pos', String(t))
})

// Restore volume & last position (without autoplay).
engine.setVolume(usePlayer.getState().volume)
resumeAt = Number(localStorage.getItem('liner.pos')) || 0

usePlayer.subscribe((s, prev) => {
  if (s.queue !== prev.queue || s.index !== prev.index || s.albums !== prev.albums || s.volume !== prev.volume || s.repeat !== prev.repeat) {
    const queue = s.queue.length > 500 ? s.queue.slice(Math.max(0, s.index - 100), s.index + 400) : s.queue
    const index = s.queue.length > 500 ? s.index - Math.max(0, s.index - 100) : s.index
    // a picture shown from this browser has another address next time
    const saved = queue.map((s) => (s.coverUrl?.startsWith('blob:') ? { ...s, coverUrl: pictureFrom(s.coverUrl) } : s))
    localStorage.setItem(PERSIST_KEY, JSON.stringify({ queue: saved, index, albums: s.albums, volume: s.volume, repeat: s.repeat }))
  }
  if (s.palette !== prev.palette) {
    document.documentElement.style.setProperty('--accent', s.palette.vibrant)
    document.documentElement.style.setProperty('--accent-dark', s.palette.dark)
  }
  if (s.index !== prev.index || s.queue[s.index]?.id !== prev.queue[prev.index]?.id) localStorage.setItem('liner.pos', '0')
})

/* ---- OS media controls ------------------------------------------------- */

function updateMediaSession(s: Song) {
  if (!('mediaSession' in navigator)) return
  const art = sized(s.coverUrl, 512)
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s.title,
    artist: s.artist,
    album: s.album,
    artwork: art ? [{ src: new URL(art, location.href).href, sizes: '512x512' }] : [],
  })
}
if ('mediaSession' in navigator) {
  const P = () => usePlayer.getState()
  const ms = navigator.mediaSession
  ms.setActionHandler('play', () => P().toggle())
  ms.setActionHandler('pause', () => engine.pause())
  ms.setActionHandler('nexttrack', () => P().next())
  ms.setActionHandler('previoustrack', () => P().prev())
  ms.setActionHandler('seekto', (d) => d.seekTime !== undefined && engine.seek(d.seekTime))
}
