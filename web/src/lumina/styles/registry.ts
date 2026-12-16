import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { t as defaultT, type TranslateFn } from '../../i18n'
import type { StyleId } from '../core/store'
import type { StyleProps } from './common'

export interface StyleDef {
  id: StyleId
  name: string
  en: string
  desc: string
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
    swatch: 'linear-gradient(135deg,#ff5e8a,#7a5cff 60%,#16c6ff)',
    ...lazyStyle(() => import('./Apple')),
  },
  {
    id: 'ktv',
    name: '经典 KTV',
    en: 'Karaoke',
    desc: '双行交替 · 逐字扫光 · 伴唱字幕',
    swatch: 'linear-gradient(135deg,#2aa7ff,#0b1630 55%,#ff4f9a)',
    ...lazyStyle(() => import('./KTV')),
  },
  {
    id: 'spotify',
    name: '卡片',
    en: 'Spotify',
    desc: '极简卡片 · 醒目字体 · 整行聚焦',
    swatch: 'linear-gradient(135deg,#1ed760,#1a1a1a 70%)',
    ...lazyStyle(() => import('./Spotify')),
  },
  {
    id: 'space',
    name: '深空',
    en: '3D Space',
    desc: '立体悬浮 · 景深透视 · 镜头飞行',
    swatch: 'radial-gradient(circle at 30% 30%,#6b8cff,#0a0a2a 60%,#000)',
    ...lazyStyle(() => import('./Space')),
  },
  {
    id: 'cinema',
    name: '银幕',
    en: 'Cinema',
    desc: '宽银幕构图 · 淡入淡出 · 片头字幕',
    swatch: 'linear-gradient(180deg,#000 18%,#3b4a52 50%,#000 82%)',
    ...lazyStyle(() => import('./Cinema')),
  },
  {
    id: 'live',
    name: '巨蛋',
    en: 'Dome',
    desc: '环形看台 · 蓝紫光海 · 延伸舞台',
    swatch: 'radial-gradient(ellipse at 50% 75%, #a8f4ff, #4956e5 24%, #130d38 60%, #030717)',
    ...lazyStyle(() => import('./Live')),
  },
  {
    id: 'livehouse',
    name: 'Livehouse',
    en: 'Livehouse',
    desc: '小型现场 · 琥珀灯束 · 鼓组与音箱',
    swatch: 'radial-gradient(ellipse at 50% 0, #ffe1a0, #ae4320 32%, #480f19 58%, #110910)',
    ...lazyStyle(() => import('./Livehouse')),
  },
  {
    id: 'tide',
    name: '月潮',
    en: 'Moon Tide',
    desc: '月光海面 · 波纹倒影 · 远岬灯塔',
    swatch: 'radial-gradient(circle at 50% 30%,#fffce4 9%,#5197b9 10%,#0c254c 42%,#061020 85%)',
    ...lazyStyle(() => import('./Tide')),
  },
  {
    id: 'vinyl',
    name: '黑胶',
    en: 'Vinyl Retro',
    desc: '胡桃木唱机 · 拖动唱针 · 纸质歌词页',
    swatch: 'radial-gradient(circle at 35% 50%, #bc4926 0 12%, #171615 13% 30%, #393734 34%, #090909 39%, #ada290 40% 41%, transparent 42%), linear-gradient(105deg, #95502b, #472110 64%, #f6ebce 65%)',
    ...lazyStyle(() => import('./Vinyl')),
  },
  {
    id: 'bloom',
    name: '花间',
    en: 'In Bloom',
    desc: '立体纸花 · 蝴蝶引唱 · 花瓣飘落',
    swatch: 'radial-gradient(circle at 22% 75%,#ffc254 7%,#ee6950 8% 22%,transparent 23%),linear-gradient(140deg,#276b61 14%,#fff2d6 16% 65%,#549d86 66%)',
    ...lazyStyle(() => import('./Bloom')),
    light: true,
  },
  {
    id: 'prism',
    name: '棱镜',
    en: 'Prism',
    desc: '色散晶核 · 环形声场 · 镜面全息台',
    swatch:
      'radial-gradient(circle at 50% 32%, #ffffff 4%, #5ef2ff 9%, transparent 28%), linear-gradient(128deg, #070812 22%, #23144a 44%, #ff3e8a 51%, #35e8ff 58%, #091326 76%, #04050a)',
    ...lazyStyle(() => import('./Prism')),
  },
  {
    id: 'cd',
    name: 'CD 机',
    en: 'Hi-Fi Stereo',
    desc: '复古 CD 机 · 指针功放 · 单色 VFD 点阵屏',
    swatch: 'linear-gradient(155deg, #473328 15%, #151917 16% 34%, #82ead7 35% 38%, #141818 39% 49%, #f2bd74 50% 73%, #8d7865 74%)',
    ...lazyStyle(() => import('./CD')),
  },
]

export const styleById = (id: StyleId) => STYLES.find((s) => s.id === id) ?? STYLES[0]

export function styleText(id: StyleId, translate: TranslateFn = defaultT): { name: string; desc: string } {
  return {
    name: translate(`lyrics.lumina.styles.${id}.name`),
    desc: translate(`lyrics.lumina.styles.${id}.desc`),
  }
}
