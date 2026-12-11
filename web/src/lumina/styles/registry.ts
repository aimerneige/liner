import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { t as defaultT, type TranslateFn } from '../../i18n'
import type { StyleId } from '../core/store'
import type { StyleProps } from './common'

export interface StyleDef {
  id: StyleId
  name: string
  en: string
  desc: string
  key: string
  swatch: string
  comp: LazyExoticComponent<ComponentType<StyleProps>>
  /** start (or reuse) the chunk download; resolves when the style is ready */
  load: () => Promise<unknown>
  /** whether the global UI should use dark-on-light tones */
  light?: boolean
}

type Loader = () => Promise<{ default: ComponentType<StyleProps> }>

/** lazy component + a memoised loader, so transitions and idle prefetch share one request */
function lazyStyle(factory: Loader) {
  let p: ReturnType<Loader> | null = null
  const load = () => {
    p ??= factory().catch((e) => {
      p = null // allow retry
      throw e
    })
    return p
  }
  return { comp: lazy(load), load }
}

/** prefetch every style chunk during idle time (sequentially, lowest priority) */
export function prefetchStyles() {
  const idle = (cb: () => void) =>
    'requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 1500)
  let i = 0
  const next = () => {
    if (i >= STYLES.length) return
    const s = STYLES[i++]
    s.load()
      .catch(() => {})
      .finally(() => idle(next))
  }
  idle(next)
}

export const STYLES: StyleDef[] = [
  {
    id: 'apple',
    name: '流光',
    en: 'Apple Music',
    desc: '大字体 · 逐字渐亮 · 流体封面氛围',
    key: '1',
    swatch: 'linear-gradient(135deg,#ff5e8a,#7a5cff 60%,#16c6ff)',
    ...lazyStyle(() => import('./Apple')),
  },
  {
    id: 'ktv',
    name: '经典 KTV',
    en: 'Karaoke',
    desc: '双行交替 · 逐字扫光 · 伴唱字幕',
    key: '2',
    swatch: 'linear-gradient(135deg,#2aa7ff,#0b1630 55%,#ff4f9a)',
    ...lazyStyle(() => import('./KTV')),
  },
  {
    id: 'spotify',
    name: '卡片',
    en: 'Spotify',
    desc: '极简卡片 · 醒目字体 · 整行聚焦',
    key: '3',
    swatch: 'linear-gradient(135deg,#1ed760,#1a1a1a 70%)',
    ...lazyStyle(() => import('./Spotify')),
  },
  {
    id: 'space',
    name: '深空',
    en: '3D Space',
    desc: '立体悬浮 · 景深透视 · 镜头飞行',
    key: '4',
    swatch: 'radial-gradient(circle at 30% 30%,#6b8cff,#0a0a2a 60%,#000)',
    ...lazyStyle(() => import('./Space')),
  },
  {
    id: 'cinema',
    name: '银幕',
    en: 'Cinema',
    desc: '宽银幕构图 · 淡入淡出 · 片头字幕',
    key: '5',
    swatch: 'linear-gradient(180deg,#000 18%,#3b4a52 50%,#000 82%)',
    ...lazyStyle(() => import('./Cinema')),
  },
  {
    id: 'live',
    name: '演唱会',
    en: 'Anime Live',
    desc: '应援荧光棒 · 节奏弹跳 · 动态排版',
    key: '6',
    swatch: 'linear-gradient(135deg,#ff3d7f,#ffcc00 50%,#3dd6ff)',
    ...lazyStyle(() => import('./Live')),
  },
  {
    id: 'neon',
    name: '赛博霓虹',
    en: 'Cyber Neon',
    desc: 'RGB 分离 · 故障艺术 · 电子频谱',
    key: '7',
    swatch: 'linear-gradient(135deg,#00f0ff,#120024 50%,#ff00c8)',
    ...lazyStyle(() => import('./Neon')),
  },
  {
    id: 'vinyl',
    name: '黑胶',
    en: 'Vinyl Retro',
    desc: '唱片旋转 · 唱臂 · 胶片颗粒',
    key: '8',
    swatch: 'radial-gradient(circle,#c9a36b 18%,#111 20%,#222 60%,#5a3b22)',
    ...lazyStyle(() => import('./Vinyl')),
  },
  {
    id: 'zen',
    name: '禅',
    en: 'Zen',
    desc: '竖排墨韵 · 圆相呼吸 · 留白',
    key: '9',
    swatch: 'radial-gradient(circle at 60% 40%,#b33a2b 8%,#f2ede3 9%,#e7e0d2)',
    ...lazyStyle(() => import('./Zen')),
    light: true,
  },
  {
    id: 'lab',
    name: '实验室',
    en: 'Experimental',
    desc: '粒子文字 · 液态变形 · 动态排版',
    key: '0',
    swatch: 'conic-gradient(from 90deg,#ff006a,#ffb800,#00ffa3,#00a2ff,#b400ff,#ff006a)',
    ...lazyStyle(() => import('./Lab')),
  },
]

export const styleById = (id: StyleId) => STYLES.find((s) => s.id === id) ?? STYLES[0]

export function styleText(id: StyleId, translate: TranslateFn = defaultT): { name: string; desc: string } {
  return {
    name: translate(`lyrics.lumina.styles.${id}.name`),
    desc: translate(`lyrics.lumina.styles.${id}.desc`),
  }
}
