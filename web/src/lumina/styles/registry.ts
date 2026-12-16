import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { t as defaultT, type TranslateFn } from '../../i18n'
import type { StyleId } from '../core/store'
import type { StyleProps } from './common'
import type { LucideIcon } from 'lucide-react'
import { Clapperboard, Disc3, Drum, Flower2, GalleryVerticalEnd, Gem, MicVocal, Orbit, Sparkles, Spotlight, Turntable, Waves } from 'lucide-react'

export interface StyleDef {
  id: StyleId
  name: string
  en: string
  desc: string
  /** flat line glyph, drawn in `color` */
  icon: LucideIcon
  /** the style's accent: the glyph's stroke */
  color: string
  /** solid backdrop of the transition curtain */
  curtain: string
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
    icon: Sparkles,
    color: '#ff6b8e',
    curtain: '#6e1f52',
    ...lazyStyle(() => import('./Apple')),
  },
  {
    id: 'ktv',
    name: '经典 KTV',
    en: 'Karaoke',
    desc: '双行交替 · 逐字扫光 · 伴唱字幕',
    icon: MicVocal,
    color: '#4dabf7',
    curtain: '#1c164f',
    ...lazyStyle(() => import('./KTV')),
  },
  {
    id: 'spotify',
    name: '卡片',
    en: 'Spotify',
    desc: '极简卡片 · 醒目字体 · 整行聚焦',
    icon: GalleryVerticalEnd,
    color: '#3ddc97',
    curtain: '#083c38',
    ...lazyStyle(() => import('./Spotify')),
  },
  {
    id: 'space',
    name: '深空',
    en: '3D Space',
    desc: '立体悬浮 · 景深透视 · 镜头飞行',
    icon: Orbit,
    color: '#9775fa',
    curtain: '#17194b',
    ...lazyStyle(() => import('./Space')),
  },
  {
    id: 'cinema',
    name: '银幕',
    en: 'Cinema',
    desc: '宽银幕构图 · 淡入淡出 · 片头字幕',
    icon: Clapperboard,
    color: '#ff8a5c',
    curtain: '#5e2836',
    ...lazyStyle(() => import('./Cinema')),
  },
  {
    id: 'live',
    name: '巨蛋',
    en: 'Dome',
    desc: '环形看台 · 蓝紫光海 · 延伸舞台',
    icon: Spotlight,
    color: '#748ffc',
    curtain: '#2b1f78',
    ...lazyStyle(() => import('./Live')),
  },
  {
    id: 'livehouse',
    name: 'Livehouse',
    en: 'Livehouse',
    desc: '小型现场 · 琥珀灯束 · 鼓组与音箱',
    icon: Drum,
    color: '#ffa94d',
    curtain: '#7a2016',
    ...lazyStyle(() => import('./Livehouse')),
  },
  {
    id: 'tide',
    name: '月潮',
    en: 'Moon Tide',
    desc: '月光海面 · 波纹倒影 · 远岬灯塔',
    icon: Waves,
    color: '#66d9e8',
    curtain: '#12416c',
    ...lazyStyle(() => import('./Tide')),
  },
  {
    id: 'vinyl',
    name: '黑胶',
    en: 'Vinyl Retro',
    desc: '胡桃木唱机 · 拖动唱针 · 纸质歌词页',
    icon: Turntable,
    color: '#d9a46c',
    curtain: '#50241c',
    ...lazyStyle(() => import('./Vinyl')),
  },
  {
    id: 'bloom',
    name: '花间',
    en: 'In Bloom',
    desc: '立体纸花 · 蝴蝶引唱 · 花瓣飘落',
    icon: Flower2,
    color: '#ff8787',
    curtain: '#fff1d6',
    ...lazyStyle(() => import('./Bloom')),
    light: true,
  },
  {
    id: 'prism',
    name: '棱镜',
    en: 'Prism',
    desc: '色散晶核 · 环形声场 · 镜面全息台',
    icon: Gem,
    color: '#e599f7',
    curtain: '#4a1d6e',
    ...lazyStyle(() => import('./Prism')),
  },
  {
    id: 'cd',
    name: 'CD 机',
    en: 'Hi-Fi Stereo',
    desc: '复古 CD 机 · 指针功放 · 单色 VFD 点阵屏',
    icon: Disc3,
    color: '#63e6be',
    curtain: '#2a2729',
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
