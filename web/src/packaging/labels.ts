import type { ArtworkPalette, ArtworkTheme, CaseType, DiscFormat, TrayStyle } from './types'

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

export const CASE_TYPE_LABELS: Record<CaseType, { name: string; desc: string }> = {
  jewel: { name: '标准宝丽盒', desc: '142×125 mm · 经典透明盒 (默认 10.4 mm)' },
  slim: { name: '薄型单曲盒', desc: '142×125 mm · Slim / Maxi 单曲盒 (默认 5.2 mm)' },
  fatbox: { name: '多碟厚宝丽盒', desc: '142×125 mm · Fatbox 双腔多碟盒 (默认 24.0 mm)' },
  digipak: { name: 'Digipak 纸盒', desc: '140×125 mm · 折叠卡纸外封 + 内嵌托盘 (默认 8.0 mm)' },
  sleeve: { name: '纸套 / Mini-LP', desc: '125×125 mm · 方形卡纸封套复刻 (默认 4.0 mm)' },
}

export const TRAY_STYLE_LABELS: Record<TrayStyle, string> = {
  auto: '自动（有盒内图时透明）',
  clear: '全透明亚克力托盘',
  dark: '经典深灰坑纹托盘',
  white: '乳白实心托盘',
  colored: '专辑主题色托盘',
}
