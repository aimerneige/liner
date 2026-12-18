import { create } from 'zustand'
import { api, sized, streamUrl, type AccompanimentPayload, type LyricTranslation, type LyricsPayload, type Song } from '../api/client'
import { engine } from '../audio/engine'
import { fallbackSource, forgetFallback, playableSource, songSource } from '../audio/source'
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/color'
import { endPlay, heard, type PlaySource } from '../lib/history'
import { shuffled } from '../lib/format'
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
  queue: Song[]
  /** original order when shuffle is on */
  unshuffled: Song[] | null
  index: number
  playing: boolean
  duration: number
  repeat: Repeat
  volume: number
  nowPlayingOpen: boolean
  /**
   * The current song's disc was put back in its case from the CD deck: the
   * song stays loaded, stopped, and the deck is empty until playback resumes.
   */
  ejected: boolean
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
  playNext: (songs: Song[]) => void
  enqueue: (songs: Song[]) => void
  jump: (i: number) => void
  next: (auto?: boolean) => void
  prev: () => void
  toggle: () => void
  seek: (t: number) => void
  setVolume: (v: number) => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  removeAt: (i: number) => void
  clear: () => void
  /** stop at the start and take the disc out of the deck, keeping the queue */
  eject: () => void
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

function persisted(): Partial<PlayerState> {
  try {
    const p = JSON.parse(localStorage.getItem(PERSIST_KEY) ?? '{}')
    return {
      queue: Array.isArray(p.queue) ? p.queue : [],
      index: typeof p.index === 'number' ? p.index : -1,
      volume: typeof p.volume === 'number' ? p.volume : 1,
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
/** songs put in the queue by hand, which the history says came from the queue */
const queued = new WeakSet<Song>()

export const usePlayer = create<PlayerState>((set, get) => {
  const init = persisted()

  /** Load the current queue entry into the audio element. */
  const load = (autoplay: boolean) => {
    endPlay('skipped') // if the last one was not ended otherwise
    const s = get().current()
    if (!s) {
      engine.setAccompaniment(null, 0)
      engine.audio.removeAttribute('src')
      engine.audio.load()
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
      s.accompanimentSongId ? streamUrl(s.accompanimentSongId) : null,
      (s.accompanimentOffsetMs ?? 0) / 1000,
    )
    engine.audio.src = playableSource(songSource(s))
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
  }

  const applyAccompaniment = (p: AccompanimentPayload | undefined) => {
    const active = p?.found && p.accompanimentSongId ? p : undefined
    engine.setAccompaniment(active ? streamUrl(active.accompanimentSongId!) : null, (active?.offsetMs ?? 0) / 1000)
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
      const p = await api.lyrics(s.id, ctrl.signal)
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
    unshuffled: null,
    index: init.index ?? -1,
    playing: false,
    duration: 0,
    repeat: init.repeat ?? 'off',
    volume: init.volume ?? 1,
    nowPlayingOpen: false,
    ejected: false,
    palette: DEFAULT_PALETTE,
    lyricsStatus: 'idle',
    previewing: false,
    accompanimentStatus: 'idle',
    source: 'restored',

    current: () => get().queue[get().index],

    playList(songs, start = 0, opts) {
      if (!songs.length) return
      let queue = songs
      let index = start
      let unshuffled: Song[] | null = null
      if (opts?.shuffle) {
        unshuffled = songs
        const first = opts.shuffle && start === 0 ? songs[Math.floor(Math.random() * songs.length)] : songs[start]
        queue = [first, ...shuffled(songs.filter((s) => s !== first))]
        index = 0
      }
      set({ queue, index, unshuffled, source: opts?.source ?? 'queue' })
      load(true)
    },
    playNext(songs) {
      const { queue, index } = get()
      if (index < 0) return get().playList(songs)
      songs.forEach((s) => queued.add(s))
      set({ queue: [...queue.slice(0, index + 1), ...songs, ...queue.slice(index + 1)] })
      toast(t('player.queue.playedNext', { count: songs.length }))
    },
    enqueue(songs) {
      if (get().index < 0) return get().playList(songs)
      songs.forEach((s) => queued.add(s))
      set({ queue: [...get().queue, ...songs] })
      toast(t('player.queue.enqueued', { count: songs.length }))
    },
    jump(i) {
      if (i < 0 || i >= get().queue.length) return
      set({ index: i })
      load(true)
    },
    next(auto = false) {
      const { queue, index, repeat } = get()
      if (!queue.length) return
      if (auto && repeat === 'one') {
        engine.seek(0)
        void engine.play()
        return
      }
      if (index + 1 < queue.length) set({ index: index + 1 })
      else if (repeat === 'all' || !auto) set({ index: 0 })
      else {
        set({ playing: false })
        return
      }
      load(true)
    },
    prev() {
      if (engine.audio.currentTime > 3) {
        endPlay('skipped') // from the start is another play
        return engine.seek(0)
      }
      const { index, queue } = get()
      if (!queue.length) return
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
      v = Math.max(0, Math.min(1, v))
      engine.setVolume(v)
      set({ volume: v })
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
    removeAt(i) {
      const { queue, index } = get()
      if (i === index) {
        const q = queue.filter((_, j) => j !== i)
        set({ queue: q, index: Math.min(index, q.length - 1) })
        load(get().playing)
        return
      }
      set({ queue: queue.filter((_, j) => j !== i), index: i < index ? index - 1 : index })
    },
    clear() {
      endPlay('stopped')
      engine.pause()
      set({ queue: [], unshuffled: null, index: -1 })
      load(false)
    },
    eject() {
      endPlay('stopped')
      engine.pause()
      engine.seek(0)
      set({ ejected: true })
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
  const alt = fallbackSource(src, a.error)
  if (alt) {
    const resume = !a.paused
    const at = a.currentTime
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
  const s = P.current()
  return { source: s && queued.has(s) ? ('queue' as const) : P.source, shuffle: !!P.unshuffled, repeat: P.repeat }
}
let lastT = 0
a.addEventListener('timeupdate', () => {
  const t = a.currentTime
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
    api.scrobble(s.id, true).catch(() => {})
  }
  // remember position for resume after reload
  if (Math.floor(t) % 5 === 0) localStorage.setItem('liner.pos', String(t))
})

// Restore volume & last position (without autoplay).
engine.setVolume(usePlayer.getState().volume)
resumeAt = Number(localStorage.getItem('liner.pos')) || 0

usePlayer.subscribe((s, prev) => {
  if (s.queue !== prev.queue || s.index !== prev.index || s.volume !== prev.volume || s.repeat !== prev.repeat) {
    const queue = s.queue.length > 500 ? s.queue.slice(Math.max(0, s.index - 100), s.index + 400) : s.queue
    const index = s.queue.length > 500 ? s.index - Math.max(0, s.index - 100) : s.index
    localStorage.setItem(PERSIST_KEY, JSON.stringify({ queue, index, volume: s.volume, repeat: s.repeat }))
  }
  if (s.palette !== prev.palette) {
    document.documentElement.style.setProperty('--accent', s.palette.vibrant)
    document.documentElement.style.setProperty('--accent-dark', s.palette.dark)
  }
  if (s.index !== prev.index) localStorage.setItem('liner.pos', '0')
  // playing again, or another song, puts a disc back in the deck
  if (s.ejected && ((s.playing && !prev.playing) || s.index !== prev.index || s.queue !== prev.queue)) usePlayer.setState({ ejected: false })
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
