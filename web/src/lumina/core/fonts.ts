import { t as defaultT, type TranslateFn } from '../../i18n'
import type { BuiltinFontId, FontId, StyleId } from './store'
import { customStack, isCustomFont } from './customFonts'
import type { FontLang } from './fontLang'

interface FontDef {
  label: string
  stack: string
  css?: string[]
  /** the languages the picker files it under */
  langs: FontLang[]
}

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
export function ensureFont(id: BuiltinFontId) {
  for (const href of FONTS[id].css ?? []) {
    if (loaded.has(href)) continue
    loaded.add(href)
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = href
    l.crossOrigin = 'anonymous'
    document.head.appendChild(l)
  }
}

export function fontLabel(id: BuiltinFontId, translate: TranslateFn = defaultT): string {
  return translate(`lyrics.lumina.fonts.${id}`)
}

export function isBuiltinFont(font: string): font is BuiltinFontId {
  return Object.hasOwn(FONTS, font)
}

/** CSS font-family for the lyrics; a server or browser font falls back to the style's own. */
export function resolveFont(font: FontId, style: StyleId) {
  if (style === 'cd') return 'monospace' // LD-80 loads its own bitmap data.
  const own = STYLE_FONT[style]
  ensureFont(own)
  if (isCustomFont(font)) return customStack(font, FONTS[own].stack)
  if (font === 'auto' || !isBuiltinFont(font)) return FONTS[own].stack
  ensureFont(font)
  return FONTS[font].stack
}
