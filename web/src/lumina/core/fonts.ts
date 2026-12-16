import { t as defaultT, type TranslateFn } from '../../i18n'
import type { BuiltinFontId, FontId, StyleId } from './store'
import { customFontLang, customStack, isCustomFont } from './customFonts'
import type { FontLang } from './fontLang'
import type { SongLang } from './songLang'

interface FontDef {
  label: string
  stack: string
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

const G = (q: string) => `https://fonts.googleapis.com/css2?${q}&display=swap`
const WENKAI = 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/style.css'

export const FONTS: Record<BuiltinFontId, FontDef> = {
  sans: {
    label: '现代黑体 · Inter / 思源黑体',
    langs: ['zh-Hans', 'latin'],
    stack: `"Inter", "Noto Sans SC", "Noto Sans JP", "PingFang SC", "Hiragino Sans", "Microsoft YaHei", system-ui, sans-serif`,
    css: [G('family=Inter:wght@400..900&family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Sans+JP:wght@400;700;900')],
  },
  serif: {
    label: '优雅衬线 · Cormorant / 思源宋体',
    langs: ['zh-Hans', 'latin'],
    stack: `"Cormorant Garamond", "Noto Serif SC", "Noto Serif JP", "Songti SC", "SimSun", serif`,
    css: [
      G(
        'family=Cormorant+Garamond:ital,wght@0,400..700;1,400..700&family=Noto+Serif+SC:wght@400;600;900&family=Noto+Serif+JP:wght@400;600;900',
      ),
    ],
  },
  wenkai: {
    label: '霞鹜文楷 · 手写温度',
    langs: ['zh-Hans'],
    stack: `"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", serif`,
    css: [WENKAI],
  },
  maru: {
    label: '圆体 · Zen Maru Gothic',
    langs: ['ja'],
    stack: `"Zen Maru Gothic", "M PLUS Rounded 1c", "Noto Sans SC", "Yuanti SC", sans-serif`,
    css: [G('family=Zen+Maru+Gothic:wght@500;700;900&family=Noto+Sans+SC:wght@500;700')],
  },
  mincho: {
    label: '明朝 · Shippori Mincho',
    langs: ['ja'],
    stack: `"Shippori Mincho", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    css: [G('family=Shippori+Mincho:wght@400;600;800&family=Noto+Serif+SC:wght@400;600;900')],
  },
  display: {
    label: '展示体 · Unbounded / 思源黑体 Black',
    langs: ['latin'],
    stack: `"Unbounded", "Noto Sans SC", "Noto Sans JP", "PingFang SC", "Hiragino Sans", sans-serif`,
    css: [G('family=Unbounded:wght@500..900&family=Noto+Sans+SC:wght@700;900&family=Noto+Sans+JP:wght@700;900')],
  },
  mono: {
    label: '赛博等宽 · Orbitron / JetBrains',
    langs: ['latin'],
    stack: `"Orbitron", "JetBrains Mono", "Noto Sans SC", "Noto Sans JP", monospace`,
    css: [
      G(
        'family=Orbitron:wght@500..900&family=JetBrains+Mono:wght@400;700&family=Noto+Sans+SC:wght@500;700;900&family=Noto+Sans+JP:wght@500;700;900',
      ),
    ],
  },
  tc: {
    label: '繁體黑體 · 思源黑體 TC',
    langs: ['zh-Hant'],
    stack: `"Noto Sans TC", "Noto Sans JP", "PingFang TC", "Microsoft JhengHei", sans-serif`,
    css: [G('family=Noto+Sans+TC:wght@400;500;700;900&family=Noto+Sans+JP:wght@400;700;900')],
  },
  kaku: {
    label: '清爽黑体 · Zen Kaku Gothic',
    langs: ['ja'],
    stack: `"Zen Kaku Gothic New", "Noto Sans SC", "PingFang SC", "Hiragino Sans", sans-serif`,
    css: [G('family=Zen+Kaku+Gothic+New:wght@400;500;700;900&family=Noto+Sans+SC:wght@400;500;700;900')],
  },
  grotesk: {
    label: '几何无衬线 · Space Grotesk',
    langs: ['latin'],
    stack: `"Space Grotesk", "Noto Sans SC", "Noto Sans JP", "PingFang SC", sans-serif`,
    css: [G('family=Space+Grotesk:wght@400..700&family=Noto+Sans+SC:wght@400;500;700&family=Noto+Sans+JP:wght@400;700')],
  },
  playfair: {
    label: '杂志衬线 · Playfair Display',
    langs: ['latin'],
    stack: `"Playfair Display", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    css: [
      G('family=Playfair+Display:ital,wght@0,400..900;1,400..900&family=Noto+Serif+SC:wght@400;600;900&family=Noto+Serif+JP:wght@400;600;900'),
    ],
  },
  kaisei: {
    label: '特太明朝 · Kaisei Tokumin',
    langs: ['ja'],
    stack: `"Kaisei Tokumin", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    css: [G('family=Kaisei+Tokumin:wght@400;500;700;800&family=Noto+Serif+SC:wght@400;600;900')],
  },
  xiaowei: {
    label: '站酷小薇 · 文艺宋',
    langs: ['zh-Hans'],
    stack: `"ZCOOL XiaoWei", "Shippori Mincho", "Noto Serif SC", "Songti SC", serif`,
    css: [G('family=ZCOOL+XiaoWei&family=Shippori+Mincho:wght@400;600;800')],
  },
  klee: {
    label: '教科书体 · Klee One / 霞鹜文楷',
    langs: ['ja'],
    stack: `"Klee One", "LXGW WenKai", "Kaiti SC", "KaiTi", serif`,
    css: [G('family=Klee+One:wght@400;600'), WENKAI],
  },
  hand: {
    label: '手写 · Caveat / 霞鹜文楷',
    langs: ['latin'],
    stack: `"Caveat", "LXGW WenKai", "Kaiti SC", "KaiTi", cursive`,
    css: [G('family=Caveat:wght@400..700'), WENKAI],
  },
  brush: {
    label: '毛笔楷书 · 马善政 / Yuji Syuku',
    langs: ['zh-Hans'],
    stack: `"Ma Shan Zheng", "Yuji Syuku", "Kaiti SC", "KaiTi", serif`,
    css: [G('family=Ma+Shan+Zheng&family=Yuji+Syuku')],
  },
  xingshu: {
    label: '行书 · 志莽行书',
    langs: ['zh-Hans'],
    stack: `"Zhi Mang Xing", "Yuji Syuku", "Kaiti SC", "KaiTi", serif`,
    css: [G('family=Zhi+Mang+Xing&family=Yuji+Syuku')],
  },
  kuaile: {
    label: '站酷快乐体 · 俏皮圆润',
    langs: ['zh-Hans'],
    stack: `"ZCOOL KuaiLe", "Zen Maru Gothic", "Noto Sans SC", sans-serif`,
    css: [G('family=ZCOOL+KuaiLe&family=Zen+Maru+Gothic:wght@500;700;900')],
  },
  rocknroll: {
    label: '摇滚 · RocknRoll One',
    langs: ['ja'],
    stack: `"RocknRoll One", "Noto Sans SC", "Noto Sans JP", sans-serif`,
    css: [G('family=RocknRoll+One&family=Noto+Sans+SC:wght@500;700')],
  },
  dela: {
    label: '极粗黑 · Dela Gothic One',
    langs: ['ja'],
    stack: `"Dela Gothic One", "Noto Sans SC", "Noto Sans JP", sans-serif`,
    css: [G('family=Dela+Gothic+One&family=Noto+Sans+SC:wght@900')],
  },
  qingke: {
    label: '站酷庆科黄油体 · 海报',
    langs: ['zh-Hans'],
    stack: `"ZCOOL QingKe HuangYou", "Dela Gothic One", "Noto Sans SC", sans-serif`,
    css: [G('family=ZCOOL+QingKe+HuangYou&family=Dela+Gothic+One')],
  },
  pixel: {
    label: '像素 · DotGothic16',
    langs: ['ja'],
    stack: `"DotGothic16", "Noto Sans SC", "Noto Sans JP", monospace`,
    css: [G('family=DotGothic16&family=Noto+Sans+SC:wght@400;700')],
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
}

const loaded = new Set<string>()
function loadCss(hrefs: string[]) {
  for (const href of hrefs) {
    if (loaded.has(href)) continue
    loaded.add(href)
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = href
    l.crossOrigin = 'anonymous'
    document.head.appendChild(l)
  }
}
export function ensureFont(id: BuiltinFontId) {
  loadCss(FONTS[id].css ?? [])
}

/* ---------------- each style's fonts, by the song's language ---------------- */

type FontClass = 'sans' | 'serif' | 'mincho'
type Cjk = Exclude<SongLang, 'en'>

interface Face {
  family: string
  /** Google Fonts family=… query */
  query: string
}

const CJK_FACES: Record<FontClass, Record<Cjk, Face>> = {
  sans: {
    'zh-Hans': { family: 'Noto Sans SC', query: 'Noto+Sans+SC:wght@400;500;700;900' },
    'zh-Hant': { family: 'Noto Sans TC', query: 'Noto+Sans+TC:wght@400;500;700;900' },
    ja: { family: 'Noto Sans JP', query: 'Noto+Sans+JP:wght@400;500;700;900' },
    ko: { family: 'Noto Sans KR', query: 'Noto+Sans+KR:wght@400;500;700;900' },
  },
  serif: {
    'zh-Hans': { family: 'Noto Serif SC', query: 'Noto+Serif+SC:wght@400;600;900' },
    'zh-Hant': { family: 'Noto Serif TC', query: 'Noto+Serif+TC:wght@400;600;900' },
    ja: { family: 'Noto Serif JP', query: 'Noto+Serif+JP:wght@400;600;900' },
    ko: { family: 'Noto Serif KR', query: 'Noto+Serif+KR:wght@400;600;900' },
  },
  mincho: {
    'zh-Hans': { family: 'Noto Serif SC', query: 'Noto+Serif+SC:wght@400;600;900' },
    'zh-Hant': { family: 'Noto Serif TC', query: 'Noto+Serif+TC:wght@400;600;900' },
    ja: { family: 'Shippori Mincho', query: 'Shippori+Mincho:wght@400;600;800' },
    ko: { family: 'Noto Serif KR', query: 'Noto+Serif+KR:wght@400;600;900' },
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

const INTER: Face = { family: 'Inter', query: 'Inter:wght@400..900' }
const CORMORANT: Face = { family: 'Cormorant Garamond', query: 'Cormorant+Garamond:ital,wght@0,400..700;1,400..700' }
const PLAYFAIR: Face = { family: 'Playfair Display', query: 'Playfair+Display:ital,wght@0,400..900;1,400..900' }

/** Latin letters among CJK lyrics: the style's usual face */
const CLASS_LATIN: Record<FontClass, Face | null> = { sans: INTER, serif: CORMORANT, mincho: null }

/** English songs: a Latin-only face that suits the style */
const STYLE_EN: Record<StyleId, Face> = {
  ktv: INTER,
  apple: INTER,
  spotify: { family: 'Figtree', query: 'Figtree:wght@400..900' },
  space: { family: 'Space Grotesk', query: 'Space+Grotesk:wght@400..700' },
  live: { family: 'Unbounded', query: 'Unbounded:wght@400..900' },
  prism: { family: 'Outfit', query: 'Outfit:wght@400..900' },
  cinema: CORMORANT,
  livehouse: PLAYFAIR,
  tide: CORMORANT,
  vinyl: PLAYFAIR,
  bloom: CORMORANT,
  cd: INTER,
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
  // load the Latin face and the language's own; Google serves CJK in slices, so
  // only the characters in use download
  loadCss([`https://fonts.googleapis.com/css2?family=${[latin, cjk[0]].filter((f): f is Face => !!f).map((f) => f.query).join('&family=')}&display=swap`])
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

/**
 * CSS font-family for translations in their own language. Following the
 * lyrics, a font made for another language gives way to the style's font
 * for the translation's: a Japanese lyric font would draw a Chinese
 * translation with Japanese forms, or lack its characters.
 */
export function resolveTranslationFont(trFont: TranslationFont, lyricFont: FontId, style: StyleId, lang: SongLang | null | undefined) {
  if (trFont !== 'same') return resolveFont(trFont, style, lang)
  if (lang && fontFits(lyricFont, lang) === false) return resolveFont('auto', style, lang)
  return resolveFont(lyricFont, style, lang)
}
