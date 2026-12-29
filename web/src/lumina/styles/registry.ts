import { lazy, type ComponentType } from 'react'
import { t as defaultT, type TranslateFn } from '../../i18n'
import type { StyleId } from '../core/store'
import type { StyleProps } from './common'
import type { LucideIcon } from 'lucide-react'
import { CassetteTape, Clapperboard, Disc3, Drum, Flower2, GalleryVerticalEnd, Gem, MicVocal, Orbit, Sparkles, Spotlight, Turntable, Waves } from 'lucide-react'

export interface StyleDef {
  id: StyleId
  name: string
  desc: string
  /** flat line glyph, drawn in `color` */
  icon: LucideIcon
  /** the style's accent: the glyph's stroke */
  color: string
  /** the component itself once loaded, else a lazy one; hold on to it while mounted, as it changes */
  comp: () => ComponentType<StyleProps>
  /** start (or reuse) the chunk download; resolves when the style is ready */
  load: () => Promise<unknown>
  /** whether the global UI should use dark-on-light tones */
  light?: boolean
}

type Loader = () => Promise<{ default: ComponentType<StyleProps> }>

/**
 * A memoised loader, so switching and idle prefetch share one request, and the
 * component. A lazy one suspends on its first render even when its chunk is
 * here, and React then keeps the fallback up for 300 ms; a loaded one does not.
 */
function lazyStyle(factory: Loader) {
  let p: ReturnType<Loader> | null = null
  let loaded: ComponentType<StyleProps> | null = null
  const load = () => {
    p ??= factory().then(
      (m) => {
        loaded = m.default
        return m
      },
      (e) => {
        p = null // allow retry
        throw e
      },
    )
    return p
  }
  const deferred = lazy(load)
  return { comp: () => loaded ?? deferred, load }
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
    desc: '大字体 · 逐字渐亮 · 流体封面氛围',
    icon: Sparkles,
    color: '#ff6b8e',
    ...lazyStyle(() => import('./Apple')),
  },
  {
    id: 'ktv',
    name: '经典 KTV',
    desc: '双行交替 · 逐字扫光 · 伴唱字幕',
    icon: MicVocal,
    color: '#4dabf7',
    ...lazyStyle(() => import('./KTV')),
  },
  {
    id: 'spotify',
    name: '卡片',
    desc: '极简卡片 · 醒目字体 · 整行聚焦',
    icon: GalleryVerticalEnd,
    color: '#3ddc97',
    ...lazyStyle(() => import('./Spotify')),
  },
  {
    id: 'space',
    name: '深空',
    desc: '立体悬浮 · 景深透视 · 镜头飞行',
    icon: Orbit,
    color: '#9775fa',
    ...lazyStyle(() => import('./Space')),
  },
  {
    id: 'cinema',
    name: '银幕',
    desc: '宽银幕构图 · 淡入淡出 · 片头字幕',
    icon: Clapperboard,
    color: '#ff8a5c',
    ...lazyStyle(() => import('./Cinema')),
  },
  {
    id: 'live',
    name: '巨蛋',
    desc: '环形看台 · 蓝紫光海 · 延伸舞台',
    icon: Spotlight,
    color: '#748ffc',
    ...lazyStyle(() => import('./Live')),
  },
  {
    id: 'livehouse',
    name: 'Livehouse',
    desc: '小型现场 · 琥珀灯束 · 鼓组与音箱',
    icon: Drum,
    color: '#ffa94d',
    ...lazyStyle(() => import('./Livehouse')),
  },
  {
    id: 'tide',
    name: '月潮',
    desc: '月光海面 · 波纹倒影 · 远岬灯塔',
    icon: Waves,
    color: '#66d9e8',
    ...lazyStyle(() => import('./Tide')),
  },
  {
    id: 'bloom',
    name: '花间',
    desc: '立体纸花 · 蝴蝶引唱 · 花瓣飘落',
    icon: Flower2,
    color: '#ff8787',
    ...lazyStyle(() => import('./Bloom')),
    light: true,
  },
  {
    id: 'prism',
    name: '棱镜',
    desc: '色散晶核 · 环形声场 · 镜面全息台',
    icon: Gem,
    color: '#e599f7',
    ...lazyStyle(() => import('./Prism')),
  },
  {
    id: 'vinyl',
    name: '黑胶',
    desc: '胡桃木唱机 · 拖动唱针 · 纸质歌词页',
    icon: Turntable,
    color: '#d9a46c',
    ...lazyStyle(() => import('./Vinyl')),
  },
  {
    id: 'cd',
    name: 'CD 机',
    desc: '复古 CD 机 · 指针功放 · 单色 VFD 点阵屏',
    icon: Disc3,
    color: '#63e6be',
    ...lazyStyle(() => import('./CD')),
  },
  {
    id: 'tape',
    name: '卡座机',
    desc: '自动翻面卡座 · 转动的磁带盘 · 内页卡歌词',
    icon: CassetteTape,
    color: '#ffd43b',
    ...lazyStyle(() => import('./Tape')),
  },
]

export const styleById = (id: StyleId) => STYLES.find((s) => s.id === id) ?? STYLES[0]

export function styleText(id: StyleId, translate: TranslateFn = defaultT): { name: string; desc: string } {
  return {
    name: translate(`lyrics.lumina.styles.${id}.name`),
    desc: translate(`lyrics.lumina.styles.${id}.desc`),
  }
}
