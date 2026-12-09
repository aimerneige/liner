import type { ArtworkPalette, ArtworkTheme, DiscFormat } from './types'

export const THEME_LABELS: Record<ArtworkTheme, string> = {
  dusk: '暮色弧线',
  orbit: '星轨圆环',
  arch: '建筑拱门',
  waves: '流动波纹',
  tiles: '几何拼贴',
  sunburst: '放射日光',
  grid: '现代网格',
  stripes: '斜向条纹',
  bloom: '花瓣绽放',
  horizon: '山峦地平线',
  monolith: '极简方碑',
}

export const PALETTE_LABELS: Record<ArtworkPalette, string> = {
  coverLight: '封面浅色',
  coverDark: '封面深色',
  cream: '奶油米白',
  clay: '暖陶土',
  forest: '森林绿',
  ocean: '深海蓝',
  midnight: '夜幕紫',
  mustard: '芥末黄',
  rose: '灰玫瑰',
  sage: '鼠尾草绿',
  charcoal: '炭黑',
}

export const DISC_FORMAT_LABELS: Record<DiscFormat, string> = { cd: 'CD', dvd: 'DVD', bd: '蓝光 (BD)' }
