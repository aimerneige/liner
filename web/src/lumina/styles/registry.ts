import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { t as defaultT, type TranslateFn } from '../../i18n'
import type { StyleId } from '../core/store'
import type { StyleProps } from './common'
import appleLogo from './logos/apple.svg'
import ktvLogo from './logos/ktv.svg'
import spotifyLogo from './logos/spotify.svg'
import spaceLogo from './logos/space.svg'
import cinemaLogo from './logos/cinema.svg'
import liveLogo from './logos/live.svg'
import livehouseLogo from './logos/livehouse.svg'
import tideLogo from './logos/tide.svg'
import vinylLogo from './logos/vinyl.svg'
import bloomLogo from './logos/bloom.svg'
import prismLogo from './logos/prism.svg'
import cdLogo from './logos/cd.svg'

export interface StyleDef {
  id: StyleId
  name: string
  en: string
  desc: string
  logo: string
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
    logo: appleLogo,
    curtain: 'linear-gradient(145deg, #e14570, #8021bc 52%, #2039a3)',
    ...lazyStyle(() => import('./Apple')),
  },
  {
    id: 'ktv',
    name: '经典 KTV',
    en: 'Karaoke',
    desc: '双行交替 · 逐字扫光 · 伴唱字幕',
    logo: ktvLogo,
    curtain: 'linear-gradient(135deg, #0461b4, #1c164f 52%, #bb165e)',
    ...lazyStyle(() => import('./KTV')),
  },
  {
    id: 'spotify',
    name: '卡片',
    en: 'Spotify',
    desc: '极简卡片 · 醒目字体 · 整行聚焦',
    logo: spotifyLogo,
    curtain: 'radial-gradient(ellipse at top, #13895c, #083c38 60%, #061c26)',
    ...lazyStyle(() => import('./Spotify')),
  },
  {
    id: 'space',
    name: '深空',
    en: '3D Space',
    desc: '立体悬浮 · 景深透视 · 镜头飞行',
    logo: spaceLogo,
    curtain: 'radial-gradient(ellipse at 25% 85%, #5149bd, #17194b 51%, #060826)',
    ...lazyStyle(() => import('./Space')),
  },
  {
    id: 'cinema',
    name: '银幕',
    en: 'Cinema',
    desc: '宽银幕构图 · 淡入淡出 · 片头字幕',
    logo: cinemaLogo,
    curtain: 'linear-gradient(#091320, #713041 43%, #a74636 60%, #0d2032 85%)',
    ...lazyStyle(() => import('./Cinema')),
  },
  {
    id: 'live',
    name: '巨蛋',
    en: 'Dome',
    desc: '环形看台 · 蓝紫光海 · 延伸舞台',
    logo: liveLogo,
    curtain: 'radial-gradient(ellipse at 50% 85%, #2356d2, #37228d 36%, #080a30 85%)',
    ...lazyStyle(() => import('./Live')),
  },
  {
    id: 'livehouse',
    name: 'Livehouse',
    en: 'Livehouse',
    desc: '小型现场 · 琥珀灯束 · 鼓组与音箱',
    logo: livehouseLogo,
    curtain: 'radial-gradient(ellipse at 50% 0, #ea8122, #972519 42%, #330b1c 85%)',
    ...lazyStyle(() => import('./Livehouse')),
  },
  {
    id: 'tide',
    name: '月潮',
    en: 'Moon Tide',
    desc: '月光海面 · 波纹倒影 · 远岬灯塔',
    logo: tideLogo,
    curtain: 'radial-gradient(ellipse at 58% 25%, #307fae, #12416c 41%, #091731 85%)',
    ...lazyStyle(() => import('./Tide')),
  },
  {
    id: 'vinyl',
    name: '黑胶',
    en: 'Vinyl Retro',
    desc: '胡桃木唱机 · 拖动唱针 · 纸质歌词页',
    logo: vinylLogo,
    curtain: 'linear-gradient(135deg, #ac5a32, #50241c 50%, #120f17)',
    ...lazyStyle(() => import('./Vinyl')),
  },
  {
    id: 'bloom',
    name: '花间',
    en: 'In Bloom',
    desc: '立体纸花 · 蝴蝶引唱 · 花瓣飘落',
    logo: bloomLogo,
    curtain: 'linear-gradient(145deg, #ffc794, #fff4da 46%, #add6ac)',
    ...lazyStyle(() => import('./Bloom')),
    light: true,
  },
  {
    id: 'prism',
    name: '棱镜',
    en: 'Prism',
    desc: '色散晶核 · 环形声场 · 镜面全息台',
    logo: prismLogo,
    curtain: 'linear-gradient(128deg, #130932, #692387 43%, #2d3086 60%, #006b8d)',
    ...lazyStyle(() => import('./Prism')),
  },
  {
    id: 'cd',
    name: 'CD 机',
    en: 'Hi-Fi Stereo',
    desc: '复古 CD 机 · 指针功放 · 单色 VFD 点阵屏',
    logo: cdLogo,
    curtain: 'linear-gradient(155deg, #84533c, #322a2d 45%, #10474c)',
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
