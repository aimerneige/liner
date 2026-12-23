import { engine } from '../audio/engine'
import type { LyricLine } from '../lyrics/types'
import { usePlayer } from '../store/player'

/** From the page that plays to the desktop lyrics' window, which only shows. */
export type LyricsMessage =
  | { type: 'song'; song: { title: string; artist: string } | null; lines: LyricLine[]; none: boolean; accent: string }
  /** the lyrics' time at `at` (Date.now()) */
  | { type: 'clock'; time: number; at: number; rate: number; playing: boolean }
  /** from the window: it has opened */
  | { type: 'hello' }

export const LYRICS_CHANNEL = 'liner.desktop-lyrics'

export function startLyricsFeed() {
  const channel = new BroadcastChannel(LYRICS_CHANNEL)
  const post = (m: LyricsMessage) => channel.postMessage(m)
  // nobody listens until the window says hello
  let wanted = false
  const song = () => {
    if (!wanted) return
    const P = usePlayer.getState()
    const s = P.current()
    post({
      type: 'song',
      song: s ? { title: s.title, artist: s.artist } : null,
      lines: P.lyrics?.format === 'text' ? [] : (P.lyrics?.lines ?? []),
      none: P.lyricsStatus === 'none' || P.lyricsStatus === 'error' || P.lyrics?.format === 'text',
      accent: P.palette.vibrant,
    })
  }
  const clock = () => {
    if (wanted) post({ type: 'clock', time: engine.lyricTime, at: Date.now(), rate: engine.audio.playbackRate, playing: !engine.audio.paused })
  }
  channel.addEventListener('message', (e: MessageEvent<LyricsMessage>) => {
    if (e.data.type !== 'hello') return
    wanted = true
    song()
    clock()
  })
  usePlayer.subscribe((s, prev) => {
    if (s.lyrics !== prev.lyrics || s.lyricsStatus !== prev.lyricsStatus || s.palette !== prev.palette || s.queue !== prev.queue || s.index !== prev.index) song()
  })
  for (const e of ['play', 'playing', 'pause', 'seeked', 'ratechange', 'timeupdate', 'loadedmetadata']) engine.audio.addEventListener(e, clock)
}
