/**
 * The web fonts of the lyrics, shipped with Liner: Fontsource packages (the
 * Google Fonts files) and LXGW WenKai from npm, bundled by Vite. Nothing is
 * fetched from another site. Each family loads when a font first needs it,
 * and its CJK faces come in unicode-range slices, so a browser downloads
 * only the slices of the characters on screen.
 */

// Only the weights the fonts use: every sheet listed here is built into the app.
const sheets = import.meta.glob([
  '/node_modules/@fontsource/inter/{400,500,600,700,800,900}.css',
  '/node_modules/@fontsource/noto-sans-sc/{400,500,700,900}.css',
  '/node_modules/@fontsource/noto-sans-tc/{400,500,700,900}.css',
  '/node_modules/@fontsource/noto-sans-jp/{400,500,700,900}.css',
  '/node_modules/@fontsource/noto-sans-kr/{400,500,700,900}.css',
  '/node_modules/@fontsource/noto-serif-sc/{400,600,900}.css',
  '/node_modules/@fontsource/noto-serif-tc/{400,600,900}.css',
  '/node_modules/@fontsource/noto-serif-jp/{400,600,900}.css',
  '/node_modules/@fontsource/noto-serif-kr/{400,600,900}.css',
  '/node_modules/@fontsource/cormorant-garamond/{400,500,600,700}{,-italic}.css',
  '/node_modules/@fontsource/playfair-display/{400,500,600,700,800,900}{,-italic}.css',
  '/node_modules/@fontsource/zen-maru-gothic/{500,700,900}.css',
  '/node_modules/@fontsource/shippori-mincho/{400,600,800}.css',
  '/node_modules/@fontsource/unbounded/{400,500,600,700,800,900}.css',
  '/node_modules/@fontsource/orbitron/{500,600,700,800,900}.css',
  '/node_modules/@fontsource/jetbrains-mono/{400,700}.css',
  '/node_modules/@fontsource/zen-kaku-gothic-new/{400,500,700,900}.css',
  '/node_modules/@fontsource/space-grotesk/{400,500,600,700}.css',
  '/node_modules/@fontsource/kaisei-tokumin/{400,500,700,800}.css',
  '/node_modules/@fontsource/zcool-xiaowei/400.css',
  '/node_modules/@fontsource/klee-one/{400,600}.css',
  '/node_modules/@fontsource/caveat/{400,500,600,700}.css',
  '/node_modules/@fontsource/ma-shan-zheng/400.css',
  '/node_modules/@fontsource/yuji-syuku/400.css',
  '/node_modules/@fontsource/zhi-mang-xing/400.css',
  '/node_modules/@fontsource/zcool-kuaile/400.css',
  '/node_modules/@fontsource/rocknroll-one/400.css',
  '/node_modules/@fontsource/dela-gothic-one/400.css',
  '/node_modules/@fontsource/zcool-qingke-huangyou/400.css',
  '/node_modules/@fontsource/dotgothic16/400.css',
  '/node_modules/@fontsource/figtree/{400,500,600,700,800,900}.css',
  '/node_modules/@fontsource/outfit/{400,500,600,700,800,900}.css',
  '/node_modules/lxgw-wenkai-webfont/lxgwwenkai-{light,regular,bold}.css',
])

/** the Fontsource package of a family, or the npm package's own sheets */
function sheetsOf(family: string): string[] {
  if (family === 'LXGW WenKai') return Object.keys(sheets).filter((k) => k.includes('/lxgw-wenkai-webfont/'))
  const pkg = family.toLowerCase().replace(/\s+/g, '-')
  const dir = `/node_modules/@fontsource/${pkg}/`
  return Object.keys(sheets).filter((k) => k.startsWith(dir))
}

/** whether Liner ships files for a family */
export const hasWebFont = (family: string) => sheetsOf(family).length > 0

const loading = new Map<string, Promise<unknown>>()

/** load the sheets of families, once each; the browser then fetches only the slices it draws */
export function loadFamilies(families: readonly string[]) {
  for (const family of families) {
    if (loading.has(family)) continue
    const keys = sheetsOf(family)
    loading.set(family, Promise.all(keys.map((k) => sheets[k]().catch(() => {}))))
  }
}
