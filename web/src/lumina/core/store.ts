/**
 * Liner adapter for lumina's store.
 *
 * lumina's own store also owned the track list and audio loading; in Liner the
 * player store does that, so this keeps only what the lumina styles and
 * chrome use: display settings (same shape, defaults and persistence as
 * lumina), the open panel, toasts (forwarded to Liner) and the lyric offset.
 *
 * Offset = the song's shared offset (saved on the server by editors, plus any
 * [offset:] tag) + this listener's personal per-song offset, which lumina's
 * dock buttons and [ ] keys adjust and which stays in this browser.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Lyrics } from './types'
import { STYLE_FONT, type TranslationFont } from './fonts'
import type { SongLangInfo, SongLang } from './songLang'
import type { ReplayGainMode } from '../../audio/replaygain'
import type { Quality } from '../../audio/quality'
import { engine, type KaraokeMode } from './engine'
import { t as defaultT, type TranslateFn } from '../../i18n'
import { useUI } from '../../store/ui'

export type StyleId = 'ktv' | 'apple' | 'spotify' | 'space' | 'cinema' | 'live' | 'livehouse' | 'tide' | 'vinyl' | 'bloom' | 'prism' | 'cd' | 'tape'

export type BuiltinFontId =
  | 'sans'
  | 'serif'
  | 'wenkai'
  | 'yuan'
  | 'maru'
  | 'mincho'
  | 'display'
  | 'mono'
  | 'tc'
  | 'tcSerif'
  | 'tcYuan'
  | 'tcKai'
  | 'huninn'
  | 'kaku'
  | 'grotesk'
  | 'playfair'
  | 'kaisei'
  | 'xiaowei'
  | 'fangsong'
  | 'klee'
  | 'hand'
  | 'brush'
  | 'xingshu'
  | 'longcang'
  | 'kuaile'
  | 'marker'
  | 'rocknroll'
  | 'dela'
  | 'qingke'
  | 'smiley'
  | 'pixel'
  | 'fusion'
  | 'hoyoTeyvat'
  | 'hoyoInazuma'
  | 'hoyoKhaenriah'
  | 'hoyoChasm'
  | 'hoyoSumeru'
  | 'hoyoDeshret'
  | 'hoyoFontaine'
  | 'hoyoStarRail'
  | 'hoyoStarRailSerif'
  | 'hoyoXianzhou'
  | 'hoyoZzzSystem'
  | 'hoyoZzzA'
/** a built-in font, one in the server's font folder (srv:family) or one stored in this browser (local:family) */
export type FontId = 'auto' | BuiltinFontId | `srv:${string}` | `local:${string}`

export type BgMode = 'auto' | 'photo' | 'cover' | 'palette' | 'solid'

/** how the CD deck's counter is lit: LD-80 dot matrix or seven-segment VFD */
export type CDDisplayMode = 'matrix' | 'segment'

/** the CD player's dot-matrix fonts, by their own names */
export const CD_FONTS = { ark: 'Ark Pixel', fusion: 'Fusion Pixel', unifont: 'Unifont' }
export type CDFontId = keyof typeof CD_FONTS

/** what plays in place of lyrics when a song has none */
export const SPECTRUM_MODES = ['bars', 'mirror', 'radial', 'ridges', 'spectrogram'] as const
export type SpectrumMode = typeof SPECTRUM_MODES[number]
export const IDLE_VISUALS = ['auto', 'sea', ...SPECTRUM_MODES, 'off'] as const
export type IdleVisual = typeof IDLE_VISUALS[number]

function restoreVisual(mode: unknown): IdleVisual {
  // Silk, orrery and flower now belong to the theme, so they fall back to auto.
  if (mode === 'wave') return 'sea'
  return IDLE_VISUALS.find((v) => v === mode) ?? 'auto'
}

// The remaining letters are used by Now Playing (booklet, help, transport, etc.).
export const STYLE_KEYS = Array.from('1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ').filter((key) => !'BFHLMPSTY'.includes(key))
export type StyleKeys = Partial<Record<StyleId, string>>

function restoreStyleKeys(saved: unknown): StyleKeys {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return DEFAULT_SETTINGS.styleKeys
  const keys: StyleKeys = {}
  for (const id of Object.keys(STYLE_FONT) as StyleId[]) {
    const key = (saved as StyleKeys)[id]
    if (key && STYLE_KEYS.includes(key) && !Object.values(keys).includes(key)) keys[id] = key
  }
  return keys
}

export interface Settings {
  style: StyleId
  styleKeys: StyleKeys
  font: FontId
  /** the translations' font; 'same' follows the lyrics */
  translationFont: TranslationFont
  fontScale: number
  weight: number
  accent: string | null
  intensity: number
  /** concert crowds and penlights move on the detected beat */
  beatSync: boolean
  bgMode: BgMode
  bgDim: number
  showTranslation: boolean
  /** which translation to show: a language tag, or 'auto' for the interface language */
  translationPref: string
  showRoman: boolean
  showSpectrum: boolean
  pangu: boolean
  latencyComp: boolean
  /** clicking a lyric line seeks to it; off guards against accidental jumps */
  lyricSeek: boolean
  /** personal offsets (ms) by song id */
  offsets: Record<string, number>
  perf: 'high' | 'balanced' | 'eco'
  /** KTV accompaniment source: 'track' uses designated accompaniment file when set, 'algorithm' uses vocal cancellation */
  ktvMode: KaraokeMode
  replayGain: ReplayGainMode
  /** the bit rate songs are streamed at, and whether only on a phone's network */
  streamQuality: Quality
  streamWhen: 'always' | 'cellular'
  /** the bit rate songs are downloaded at */
  downloadQuality: Quality
  idleVisual: IdleVisual
  cdDisplay: CDDisplayMode
  /** the cassette deck plays with the sound of a tape; off plays the music as it is */
  tapeSound: boolean
  cdFont: CDFontId
  /** take characters Ark or Fusion Pixel lacks from Unifont; off shows a replacement mark */
  cdFontFallback: boolean
  /** the font list offers the HoYoverse constructed scripts */
  hoyoFonts: boolean
  /** unused in Liner (the player owns volume); kept so lumina code type-checks */
  volume: number
}

export const DEFAULT_SETTINGS: Settings = {
  style: 'apple',
  styleKeys: { apple: '1', ktv: '2', spotify: '3' },
  font: 'auto',
  translationFont: 'same',
  fontScale: 1,
  weight: 0,
  accent: null,
  intensity: 1,
  beatSync: true,
  bgMode: 'auto',
  bgDim: 0.35,
  showTranslation: true,
  translationPref: 'auto',
  showRoman: true,
  showSpectrum: true,
  pangu: true,
  latencyComp: true,
  lyricSeek: true,
  offsets: {},
  perf: 'high',
  ktvMode: 'track',
  replayGain: 'off',
  streamQuality: 'original',
  streamWhen: 'cellular',
  downloadQuality: 'original',
  idleVisual: 'auto',
  cdDisplay: 'matrix',
  tapeSound: true,
  cdFont: 'ark',
  cdFontFallback: true,
  hoyoFonts: true,
  volume: 0.9,
}

// Older browsers saved settings without a version. Normalise on every hydration.
type SavedSettings = Partial<Omit<Settings, 'style'>> & { style?: StyleId | 'neon' | 'zen' | 'lab' | 'station'; labMode?: string }

function restoreSettings(saved: unknown): Settings {
  const { style, labMode: _removed, ...rest } = (saved as { settings?: SavedSettings })?.settings ?? {}
  const selected =
    style === 'neon' ? 'tide' : style === 'zen' ? 'bloom' : style === 'lab' || style === 'station' ? 'prism' : style
  return {
    ...DEFAULT_SETTINGS,
    ...rest,
    idleVisual: restoreVisual(rest.idleVisual),
    styleKeys: restoreStyleKeys(rest.styleKeys),
    cdFont: rest.cdFont && Object.hasOwn(CD_FONTS, rest.cdFont) ? rest.cdFont : DEFAULT_SETTINGS.cdFont,
    style: selected && Object.hasOwn(STYLE_FONT, selected) ? selected : DEFAULT_SETTINGS.style,
  }
}

export type Panel = null | 'settings' | 'queue' | 'lyrics' | 'help' | 'styles'

interface State {
  panel: Panel
  settings: Settings
  /** song the offsets apply to, and its shared (server + tag) offset in seconds */
  currentKey: string | null
  baseOffset: number
  /** the playing song's language and its translation's, which pick their fonts */
  songLang: SongLangInfo | null
  translationLang: SongLang | null
  set: (p: Partial<Pick<State, 'panel' | 'settings' | 'songLang' | 'translationLang'>>) => void
  selectStyle: (style: StyleId) => void
  setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void
  toast: (text: string) => void
  /** set the personal offset of a song, by default the current one */
  setOffset: (ms: number, songId?: string) => void
  /** called by the player whenever the song or its lyrics change */
  setTrackOffset: (key: string | null, baseSeconds: number) => void
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      panel: null,
      settings: DEFAULT_SETTINGS,
      currentKey: null,
      baseOffset: 0,
      songLang: null,
      translationLang: null,
      set: (p) => set(p),
      selectStyle: (style) => set((s) => ({ settings: { ...s.settings, style }, panel: null })),
      setSetting: (k, v) => set((s) => ({ settings: { ...s.settings, [k]: v } })),
      toast: (text) => useUI.getState().toast(text),
      setOffset: (ms, songId) => {
        const key = songId ?? get().currentKey
        if (!key) return
        set((s) => {
          const offsets = { ...s.settings.offsets }
          if (Math.round(ms) === 0) delete offsets[key]
          else offsets[key] = Math.round(ms)
          return { settings: { ...s.settings, offsets } }
        })
      },
      setTrackOffset: (key, baseSeconds) => set({ currentKey: key, baseOffset: baseSeconds }),
    }),
    {
      name: 'lumina-settings',
      partialize: (s) => ({ settings: s.settings }) as Partial<State>,
      merge: (persisted, current) => ({
        ...current,
        settings: restoreSettings(persisted),
      }),
    },
  ),
)

export function formatLabel(l: Lyrics, translate: TranslateFn = defaultT) {
  const f = {
    lrc: 'LRC',
    elrc: translate('lyrics.format.elrc'),
    ttml: 'TTML',
    srt: 'SRT',
    vtt: 'WebVTT',
    text: translate('lyrics.format.text'),
  }[l.format]
  return `${f} · ${l.hasWordTiming ? translate('lyrics.format.word') : translate('lyrics.format.line')}${l.hasTranslation ? ` · ${translate('lyrics.format.bilingual')}` : ''}`
}

/** this listener's personal offset (ms) for the current song */
export function currentOffsetMs() {
  const s = useStore.getState()
  return s.currentKey ? (s.settings.offsets[s.currentKey] ?? 0) : 0
}

export function applyOffset() {
  const s = useStore.getState()
  engine.offset = s.baseOffset + currentOffsetMs() / 1000
  engine.compensateLatency = s.settings.latencyComp
  engine.setKaraokeMode(s.settings.ktvMode)
}

useStore.subscribe((s, prev) => {
  if (s.settings !== prev.settings || s.baseOffset !== prev.baseOffset || s.currentKey !== prev.currentKey)
    applyOffset()
})
applyOffset()
