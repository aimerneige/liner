import type { BgMode, StyleId } from '../core/store'

/**
 * What each style actually reads from the settings drawer, so the drawer only
 * offers options that change something. Keep in step with the style code:
 * an option a style starts (or stops) reading belongs here too.
 * Translation and romanization are not options: every style shows both.
 */
export interface StyleOptions {
  /** font family (styles with a fixed bitmap font leave it out) */
  font: boolean
  /** font weight */
  weight: boolean
  /** CJK/Latin spacing (canvas-drawn text that skips LineText leaves it out) */
  pangu: boolean
  /** the accent colour tints the lyrics or the scene */
  accent: boolean
  /**
   * 'scale': the intensity slider scales the motion;
   * 'toggle': the style only stops or starts (the stage freezes at 0)
   */
  motion: 'scale' | 'toggle'
  /** concert crowds that can follow the beat */
  beatSync: boolean
  /** background choices that look different, each a group of modes that render alike; the first is the one set */
  bg: BgMode[][]
  /** background dimming */
  bgDim: boolean
  /** audio spectrum (the CD player's meters) */
  spectrum: boolean
}

const base: StyleOptions = {
  font: true,
  weight: true,
  pangu: true,
  accent: true,
  motion: 'scale',
  beatSync: false,
  bg: [],
  bgDim: true,
  spectrum: false,
}

export const STYLE_OPTIONS: Record<StyleId, StyleOptions> = {
  apple: { ...base, accent: false, bg: [['photo', 'auto'], ['cover'], ['palette'], ['solid']], spectrum: true },
  ktv: { ...base, bg: [['photo', 'auto'], ['cover'], ['palette'], ['solid']] },
  spotify: { ...base, motion: 'toggle', bgDim: false, spectrum: true },
  space: { ...base, pangu: false, bgDim: false },
  cinema: { ...base, accent: false, bg: [['photo', 'auto'], ['cover', 'solid'], ['palette']] },
  live: { ...base, beatSync: true },
  livehouse: { ...base, beatSync: true },
  tide: { ...base },
  vinyl: { ...base, accent: false, motion: 'toggle', bgDim: false },
  bloom: { ...base },
  prism: { ...base, bg: [['auto', 'palette', 'photo'], ['cover'], ['solid']], spectrum: true },
  tape: { ...base, accent: false, motion: 'toggle', bgDim: false },
  cd: { ...base, font: false, weight: false, accent: false, motion: 'toggle', bgDim: false, spectrum: true },
}
