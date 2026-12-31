import { t as defaultT, type TranslateFn } from '../../i18n'
import type { BuiltinFontId, FontId, StyleId } from './store'
import { customFontLang, customStack, isCustomFont } from './customFonts'
import type { FontLang } from './fontLang'
import type { SongLang } from './songLang'
import { loadFamilies } from './webFonts'

interface FontDef {
  label: string
  stack: string
  /** web fonts, shipped with Liner or downloaded to the server (webFonts.ts) */
  families?: string[]
  /** stylesheets of Liner's own (public/) */
  css?: string[]
  /** the languages the picker files it under */
  langs: FontLang[]
  /**
   * hoyo: HoYoverse constructed scripts, which only have Latin letters. Their
   * stack goes in front of the style's own font, which shows everything else.
   */
  group?: 'hoyo'
}

const HOYO_CSS = '/fonts/hoyo/hoyo.css'
const hoyo = (family: string, label: string): FontDef => ({ label, stack: `"Liner HoYo ${family}"`, css: [HOYO_CSS], langs: [], group: 'hoyo' })

/** where the HoYoverse fonts come from; their licence asks every page that embeds them to link it */
export const HOYO_GLYPHS_URL = 'https://github.com/SpeedyOrc-C/HoYo-Glyphs'


export const FONTS: Record<BuiltinFontId, FontDef> = {
  sans: {
    label: '现代黑体 · Inter / 思源黑体',
    langs: ['zh-Hans', 'latin'],
    stack: `"Inter", "Noto Sans SC", "Noto Sans JP", "PingFang SC", "Hiragino Sans", "Microsoft YaHei", system-ui, sans-serif`,
    families: ['Inter', 'Noto Sans SC', 'Noto Sans JP'],
  },
  serif: {
    label: '优雅衬线 · Cormorant / 思源宋体',
    langs: ['zh-Hans', 'latin'],
    stack: `"Cormorant Garamond", "Noto Serif SC", "Noto Serif JP", "Songti SC", "SimSun", serif`,
    families: ['Cormorant Garamond', 'Noto Serif SC', 'Noto Serif JP'],
  },
  wenkai: {
    label: '霞鹜文楷 · 手写温度',
    langs: ['zh-Hans'],
    stack: `"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", serif`,
    families: ['LXGW WenKai'],
  },
  yuan: {
    label: '圆体 · 霞鹜 975 圆体',
    langs: ['zh-Hans'],
    stack: `"LXGW 975 Yuan SC", "Yuanti SC", "YouYuan", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`,
    families: ['LXGW 975 Yuan SC'],
  },
  maru: {
    label: '日文圆体 · Zen Maru Gothic',
    langs: ['ja'],
    stack: `"Zen Maru Gothic", "M PLUS Rounded 1c", "Noto Sans SC", "Yuanti SC", sans-serif`,
    families: ['Zen Maru Gothic', 'Noto Sans SC'],
  },
  mincho: {
    label: '明朝 · Shippori Mincho',
    langs: ['ja'],
    stack: `"Shippori Mincho", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    families: ['Shippori Mincho', 'Noto Serif SC'],
  },
  display: {
    label: '展示体 · Unbounded / 思源黑体 Black',
    langs: ['latin'],
    stack: `"Unbounded", "Noto Sans SC", "Noto Sans JP", "PingFang SC", "Hiragino Sans", sans-serif`,
    families: ['Unbounded', 'Noto Sans SC', 'Noto Sans JP'],
  },
  mono: {
    label: '赛博等宽 · Orbitron / JetBrains',
    langs: ['latin'],
    stack: `"Orbitron", "JetBrains Mono", "Noto Sans SC", "Noto Sans JP", monospace`,
    families: ['Orbitron', 'JetBrains Mono', 'Noto Sans SC', 'Noto Sans JP'],
  },
  tc: {
    label: '繁體黑體 · 思源黑體 TC',
    langs: ['zh-Hant'],
    stack: `"Noto Sans TC", "Noto Sans JP", "PingFang TC", "Microsoft JhengHei", sans-serif`,
    families: ['Noto Sans TC', 'Noto Sans JP'],
  },
  tcSerif: {
    label: '繁體宋體 · 思源宋體 TC',
    langs: ['zh-Hant'],
    stack: `"Noto Serif TC", "Noto Serif JP", "Songti TC", "PMingLiU", serif`,
    families: ['Noto Serif TC', 'Noto Serif JP'],
  },
  tcYuan: {
    label: '繁體圓體 · 昭源環方',
    langs: ['zh-Hant'],
    stack: `"Chiron GoRound TC", "Yuanti TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`,
    families: ['Chiron GoRound TC'],
  },
  tcKai: {
    label: '繁體楷體 · 霞鶩文楷 TC',
    langs: ['zh-Hant'],
    stack: `"LXGW WenKai TC", "Kaiti TC", "BiauKai", "DFKai-SB", serif`,
    families: ['LXGW WenKai TC'],
  },
  huninn: {
    label: '粉圓 · 圓潤可愛',
    langs: ['zh-Hant'],
    stack: `"Huninn", "Yuanti TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`,
    families: ['Huninn', 'Noto Sans TC'],
  },
  kaku: {
    label: '清爽黑体 · Zen Kaku Gothic',
    langs: ['ja'],
    stack: `"Zen Kaku Gothic New", "Noto Sans SC", "PingFang SC", "Hiragino Sans", sans-serif`,
    families: ['Zen Kaku Gothic New', 'Noto Sans SC'],
  },
  grotesk: {
    label: '几何无衬线 · Space Grotesk',
    langs: ['latin'],
    stack: `"Space Grotesk", "Noto Sans SC", "Noto Sans JP", "PingFang SC", sans-serif`,
    families: ['Space Grotesk', 'Noto Sans SC', 'Noto Sans JP'],
  },
  playfair: {
    label: '杂志衬线 · Playfair Display',
    langs: ['latin'],
    stack: `"Playfair Display", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    families: ['Playfair Display', 'Noto Serif SC', 'Noto Serif JP'],
  },
  kaisei: {
    label: '特太明朝 · Kaisei Tokumin',
    langs: ['ja'],
    stack: `"Kaisei Tokumin", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    families: ['Kaisei Tokumin', 'Noto Serif SC'],
  },
  xiaowei: {
    label: '站酷小薇 · 文艺宋',
    langs: ['zh-Hans'],
    stack: `"ZCOOL XiaoWei", "Shippori Mincho", "Noto Serif SC", "Songti SC", serif`,
    families: ['ZCOOL XiaoWei', 'Shippori Mincho'],
  },
  fangsong: {
    label: '仿宋 · 朱雀仿宋',
    langs: ['zh-Hans'],
    stack: `"Zhuque Fangsong", "STFangsong", "FangSong", "Noto Serif SC", "Songti SC", serif`,
    families: ['Zhuque Fangsong'],
  },
  klee: {
    label: '教科书体 · Klee One / 霞鹜文楷',
    langs: ['ja'],
    stack: `"Klee One", "LXGW WenKai", "Kaiti SC", "KaiTi", serif`,
    families: ['Klee One', 'LXGW WenKai'],
  },
  hand: {
    label: '手写 · Caveat / 霞鹜文楷',
    langs: ['latin'],
    stack: `"Caveat", "LXGW WenKai", "Kaiti SC", "KaiTi", cursive`,
    families: ['Caveat', 'LXGW WenKai'],
  },
  brush: {
    label: '毛笔楷书 · 马善政 / Yuji Syuku',
    langs: ['zh-Hans'],
    stack: `"Ma Shan Zheng", "Yuji Syuku", "Kaiti SC", "KaiTi", serif`,
    families: ['Ma Shan Zheng', 'Yuji Syuku'],
  },
  xingshu: {
    label: '行书 · 志莽行书',
    langs: ['zh-Hans'],
    stack: `"Zhi Mang Xing", "Yuji Syuku", "Kaiti SC", "KaiTi", serif`,
    families: ['Zhi Mang Xing', 'Yuji Syuku'],
  },
  longcang: {
    label: '手写行书 · 龙藏体',
    langs: ['zh-Hans'],
    stack: `"Long Cang", "LXGW WenKai", "Kaiti SC", "KaiTi", cursive`,
    families: ['Long Cang', 'LXGW WenKai'],
  },
  kuaile: {
    label: '站酷快乐体 · 俏皮圆润',
    langs: ['zh-Hans'],
    stack: `"ZCOOL KuaiLe", "Zen Maru Gothic", "Noto Sans SC", sans-serif`,
    families: ['ZCOOL KuaiLe', 'Zen Maru Gothic'],
  },
  marker: {
    label: '马克笔 · 霞鹜漫黑',
    langs: ['zh-Hans', 'zh-Hant'],
    stack: `"LXGW Marker Gothic", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`,
    families: ['LXGW Marker Gothic'],
  },
  rocknroll: {
    label: '摇滚 · RocknRoll One',
    langs: ['ja'],
    stack: `"RocknRoll One", "Noto Sans SC", "Noto Sans JP", sans-serif`,
    families: ['RocknRoll One', 'Noto Sans SC'],
  },
  dela: {
    label: '极粗黑 · Dela Gothic One',
    langs: ['ja'],
    stack: `"Dela Gothic One", "Noto Sans SC", "Noto Sans JP", sans-serif`,
    families: ['Dela Gothic One', 'Noto Sans SC'],
  },
  qingke: {
    label: '站酷庆科黄油体 · 海报',
    langs: ['zh-Hans'],
    stack: `"ZCOOL QingKe HuangYou", "Dela Gothic One", "Noto Sans SC", sans-serif`,
    families: ['ZCOOL QingKe HuangYou', 'Dela Gothic One'],
  },
  // only has a slanted face, which browsers also take for upright text
  smiley: {
    label: '得意黑 · 窄斜标题',
    langs: ['zh-Hans'],
    stack: `"Smiley Sans", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`,
    families: ['Smiley Sans', 'Noto Sans SC'],
  },
  pixel: {
    label: '像素 · DotGothic16',
    langs: ['ja'],
    stack: `"DotGothic16", "Noto Sans SC", "Noto Sans JP", monospace`,
    families: ['DotGothic16', 'Noto Sans SC'],
  },
  fusion: {
    label: '中文像素 · 缝合像素',
    langs: ['zh-Hans'],
    stack: `"Fusion Pixel 12px Proportional SC", "DotGothic16", "Noto Sans SC", monospace`,
    families: ['Fusion Pixel 12px Proportional SC'],
  },
  hoyoTeyvat: hoyo('Teyvat Black', '提瓦特文字 · 原神 · 蒙德'),
  hoyoInazuma: hoyo('Inazuma Brush', '稻妻文字 · 原神'),
  hoyoKhaenriah: hoyo('Khaenriah Sun', '坎瑞亚文字 · 原神'),
  hoyoChasm: hoyo('Khaenriah Sun Chasm', '坎瑞亚文字 · 层岩巨渊变体'),
  hoyoSumeru: hoyo('Sumeru Scribe', '须弥文字 · 原神'),
  hoyoDeshret: hoyo('Deshret Inscription', '赤冠文字 · 原神 · 赤王'),
  hoyoFontaine: hoyo('Font Ainee', '枫丹文字 · 原神'),
  hoyoStarRail: hoyo('Star Rail Neue Sans', '星穹铁道文字 · 黑体'),
  hoyoStarRailSerif: hoyo('Star Rail Neue Serif', '星穹铁道文字 · 衬线'),
  hoyoXianzhou: hoyo('Xianzhou Seal', '罗浮文字 · 星穹铁道 · 仙舟'),
  hoyoZzzSystem: hoyo('ZZZ System', '绝区零系统文字'),
  hoyoZzzA: hoyo('ZZZ A', '绝区零甲文字'),
}

export const STYLE_FONT: Record<StyleId, BuiltinFontId> = {
  ktv: 'sans',
  apple: 'sans',
  spotify: 'sans',
  space: 'sans',
  cinema: 'serif',
  live: 'sans',
  livehouse: 'serif',
  tide: 'serif',
  vinyl: 'mincho',
  bloom: 'mincho',
  prism: 'sans',
  cd: 'sans',
  tape: 'sans',
}

const loaded = new Set<string>()
function loadCss(hrefs: string[]) {
  for (const href of hrefs) {
    if (loaded.has(href)) continue
    loaded.add(href)
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = href
    document.head.appendChild(l)
  }
}
export function ensureFont(id: BuiltinFontId) {
  loadCss(FONTS[id].css ?? [])
  loadFamilies(FONTS[id].families ?? [])
}

/* ---------------- each style's fonts, by the song's language ---------------- */

type FontClass = 'sans' | 'serif' | 'mincho'
type Cjk = Exclude<SongLang, 'en'>

interface Face {
  family: string
}

const CJK_FACES: Record<FontClass, Record<Cjk, Face>> = {
  sans: {
    'zh-Hans': { family: 'Noto Sans SC' },
    'zh-Hant': { family: 'Noto Sans TC' },
    ja: { family: 'Noto Sans JP' },
    ko: { family: 'Noto Sans KR' },
  },
  serif: {
    'zh-Hans': { family: 'Noto Serif SC' },
    'zh-Hant': { family: 'Noto Serif TC' },
    ja: { family: 'Noto Serif JP' },
    ko: { family: 'Noto Serif KR' },
  },
  mincho: {
    'zh-Hans': { family: 'Noto Serif SC' },
    'zh-Hant': { family: 'Noto Serif TC' },
    ja: { family: 'Shippori Mincho' },
    ko: { family: 'Noto Serif KR' },
  },
}

/** the system fonts of each language, for when the web fonts cannot load */
const SYSTEM: Record<FontClass, Record<Cjk, string[]>> = {
  sans: {
    'zh-Hans': ['PingFang SC', 'Microsoft YaHei'],
    'zh-Hant': ['PingFang TC', 'Microsoft JhengHei'],
    ja: ['Hiragino Sans', 'Yu Gothic', 'Meiryo'],
    ko: ['Apple SD Gothic Neo', 'Malgun Gothic'],
  },
  serif: {
    'zh-Hans': ['Songti SC', 'SimSun'],
    'zh-Hant': ['Songti TC', 'PMingLiU'],
    ja: ['Hiragino Mincho ProN', 'Yu Mincho'],
    ko: ['AppleMyungjo', 'Batang'],
  },
  mincho: {
    'zh-Hans': ['Songti SC', 'SimSun'],
    'zh-Hant': ['Songti TC', 'PMingLiU'],
    ja: ['Hiragino Mincho ProN', 'Yu Mincho'],
    ko: ['AppleMyungjo', 'Batang'],
  },
}

const INTER: Face = { family: 'Inter' }
const CORMORANT: Face = { family: 'Cormorant Garamond' }
const PLAYFAIR: Face = { family: 'Playfair Display' }

/** Latin letters among CJK lyrics: the style's usual face */
const CLASS_LATIN: Record<FontClass, Face | null> = { sans: INTER, serif: CORMORANT, mincho: null }

/** English songs: a Latin-only face that suits the style */
const STYLE_EN: Record<StyleId, Face> = {
  ktv: INTER,
  apple: INTER,
  spotify: { family: 'Figtree' },
  space: { family: 'Space Grotesk' },
  live: { family: 'Unbounded' },
  prism: { family: 'Outfit' },
  cinema: CORMORANT,
  livehouse: PLAYFAIR,
  tide: CORMORANT,
  vinyl: PLAYFAIR,
  bloom: CORMORANT,
  cd: INTER,
  tape: INTER,
}

const CJK_ORDER: Cjk[] = ['zh-Hans', 'zh-Hant', 'ja', 'ko']

function styleClass(style: StyleId): FontClass {
  const own = STYLE_FONT[style]
  return own === 'mincho' ? 'mincho' : own === 'serif' ? 'serif' : 'sans'
}

const quote = (f: string) => `"${f}"`

/**
 * The style's own font for a language: its CJK face first, so shared
 * characters take that language's forms, then the others for whatever else
 * the lyrics hold. An unknown language keeps the style's font as it was.
 */
export function styleStack(style: StyleId, lang: SongLang | null | undefined): string {
  if (!lang) {
    ensureFont(STYLE_FONT[style])
    return FONTS[STYLE_FONT[style]].stack
  }
  const cls = styleClass(style)
  const latin = lang === 'en' ? STYLE_EN[style] : CLASS_LATIN[cls]
  const first: Cjk = lang === 'en' ? 'zh-Hans' : lang
  const cjk = [first, ...CJK_ORDER.filter((l) => l !== first)].map((l) => CJK_FACES[cls][l])
  const faces = [...(latin ? [latin] : []), ...cjk]
  // the Latin face and the language's own; CJK comes in slices, so only the
  // characters in use download
  loadFamilies([latin, cjk[0]].filter((f): f is Face => !!f).map((f) => f.family))
  const generic = cls === 'sans' ? 'sans-serif' : 'serif'
  return [...new Set(faces.map((f) => f.family))].map(quote).concat(SYSTEM[cls][first].map(quote), [generic]).join(', ')
}

/** the font families styleStack puts first for a language, for labels */
export function styleFaceNames(style: StyleId, lang: SongLang | null | undefined): string[] {
  if (!lang) return []
  const cls = styleClass(style)
  if (lang === 'en') return [STYLE_EN[style].family]
  const latin = CLASS_LATIN[cls]
  return [CJK_FACES[cls][lang].family, ...(latin ? [latin.family] : [])]
}

const CJK_LANG = new Map(Object.values(CJK_FACES).flatMap((faces) => CJK_ORDER.map((l) => [faces[l].family, l] as const)))

/** the web fonts a choice takes to show lyrics in a language as intended */
export function fontFamilies(font: TranslationFont, style: StyleId, lang: SongLang | null | undefined): string[] {
  if (font === 'auto' && lang) return styleFaceNames(style, lang)
  const id = font === 'auto' ? STYLE_FONT[style] : font
  if (!isBuiltinFont(id)) return []
  // of the fonts that only fill in, those of other languages do not matter
  return (FONTS[id].families ?? []).filter((f, i) => i === 0 || !CJK_LANG.has(f) || CJK_LANG.get(f) === lang)
}

export function fontLabel(id: BuiltinFontId, translate: TranslateFn = defaultT): string {
  return translate(`lyrics.lumina.fonts.${id}`)
}

export function isBuiltinFont(font: string): font is BuiltinFontId {
  return Object.hasOwn(FONTS, font)
}

export const isHoyoFont = (font: string): font is BuiltinFontId => isBuiltinFont(font) && FONTS[font].group === 'hoyo'

/** the CSS font-family of a built-in font; a HoYoverse one falls back to the given stack */
export function builtinStack(id: BuiltinFontId, fallback: string) {
  return FONTS[id].group === 'hoyo' ? `${FONTS[id].stack}, ${fallback}` : FONTS[id].stack
}

/**
 * CSS font-family for lyrics in a language: the style's own font for it, or
 * the chosen one in front of that.
 */
export function resolveFont(font: FontId, style: StyleId, lang?: SongLang | null) {
  if (style === 'cd') return 'monospace' // LD-80 loads its own bitmap data.
  const own = styleStack(style, lang)
  if (isCustomFont(font)) return customStack(font, own)
  if (font === 'auto' || !isBuiltinFont(font)) return own
  ensureFont(font)
  return builtinStack(font, own)
}

/** the translation font: 'same' follows the lyrics */
export type TranslationFont = FontId | 'same'

const fontLangOf = (l: SongLang): FontLang => (l === 'en' ? 'latin' : l)

/** whether a font is made for a language; unknown when it cannot say */
export function fontFits(font: FontId, lang: SongLang): boolean | undefined {
  if (font === 'auto') return true
  if (isBuiltinFont(font)) return FONTS[font].langs.includes(fontLangOf(lang))
  if (isCustomFont(font)) {
    const l = customFontLang(font)
    return l === undefined ? undefined : l === fontLangOf(lang)
  }
  return undefined
}

/** the font that 'same' comes to */
export function translationFontId(trFont: TranslationFont, lyricFont: FontId, lang: SongLang | null | undefined): FontId {
  if (trFont !== 'same') return trFont
  return lang && fontFits(lyricFont, lang) === false ? 'auto' : lyricFont
}

/**
 * CSS font-family for translations in their own language. Following the
 * lyrics, a font made for another language gives way to the style's font
 * for the translation's: a Japanese lyric font would draw a Chinese
 * translation with Japanese forms, or lack its characters.
 */
export function resolveTranslationFont(trFont: TranslationFont, lyricFont: FontId, style: StyleId, lang: SongLang | null | undefined) {
  return resolveFont(translationFontId(trFont, lyricFont, lang), style, lang)
}
