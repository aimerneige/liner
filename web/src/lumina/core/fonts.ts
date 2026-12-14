import { t as defaultT, type TranslateFn } from '../../i18n'
import type { FontId, StyleId } from './store'

interface FontDef {
  label: string
  stack: string
  css?: string[]
}

const G = (q: string) => `https://fonts.googleapis.com/css2?${q}&display=swap`

export const FONTS: Record<Exclude<FontId, 'auto'>, FontDef> = {
  sans: {
    label: '现代黑体 · Inter / 思源黑体',
    stack: `"Inter", "Noto Sans SC", "Noto Sans JP", "PingFang SC", "Hiragino Sans", "Microsoft YaHei", system-ui, sans-serif`,
    css: [G('family=Inter:wght@400..900&family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Sans+JP:wght@400;700;900')],
  },
  serif: {
    label: '优雅衬线 · Cormorant / 思源宋体',
    stack: `"Cormorant Garamond", "Noto Serif SC", "Noto Serif JP", "Songti SC", "SimSun", serif`,
    css: [
      G(
        'family=Cormorant+Garamond:ital,wght@0,400..700;1,400..700&family=Noto+Serif+SC:wght@400;600;900&family=Noto+Serif+JP:wght@400;600;900',
      ),
    ],
  },
  wenkai: {
    label: '霞鹜文楷 · 手写温度',
    stack: `"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", serif`,
    css: ['https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/style.css'],
  },
  maru: {
    label: '圆体 · Zen Maru Gothic',
    stack: `"Zen Maru Gothic", "M PLUS Rounded 1c", "Noto Sans SC", "Yuanti SC", sans-serif`,
    css: [G('family=Zen+Maru+Gothic:wght@500;700;900&family=Noto+Sans+SC:wght@500;700')],
  },
  mincho: {
    label: '明朝 · Shippori Mincho',
    stack: `"Shippori Mincho", "Noto Serif SC", "Noto Serif JP", "Songti SC", serif`,
    css: [G('family=Shippori+Mincho:wght@400;600;800&family=Noto+Serif+SC:wght@400;600;900')],
  },
  display: {
    label: '展示体 · Unbounded / 思源黑体 Black',
    stack: `"Unbounded", "Noto Sans SC", "Noto Sans JP", "PingFang SC", "Hiragino Sans", sans-serif`,
    css: [G('family=Unbounded:wght@500..900&family=Noto+Sans+SC:wght@700;900&family=Noto+Sans+JP:wght@700;900')],
  },
  mono: {
    label: '赛博等宽 · Orbitron / JetBrains',
    stack: `"Orbitron", "JetBrains Mono", "Noto Sans SC", "Noto Sans JP", monospace`,
    css: [
      G(
        'family=Orbitron:wght@500..900&family=JetBrains+Mono:wght@400;700&family=Noto+Sans+SC:wght@500;700;900&family=Noto+Sans+JP:wght@500;700;900',
      ),
    ],
  },
}

export const STYLE_FONT: Record<StyleId, Exclude<FontId, 'auto'>> = {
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
export function ensureFont(id: Exclude<FontId, 'auto'>) {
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

export function fontLabel(id: Exclude<FontId, 'auto'>, translate: TranslateFn = defaultT): string {
  return translate(`lyrics.lumina.fonts.${id}`)
}

export function resolveFont(font: FontId, style: StyleId) {
  if (style === 'cd') return 'monospace' // LD-80 loads its own bitmap data.
  const id = font === 'auto' ? STYLE_FONT[style] : font
  ensureFont(id)
  return FONTS[id].stack
}
