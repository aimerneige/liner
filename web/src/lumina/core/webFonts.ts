/**
 * The web fonts of the lyrics. The Latin ones ship with Liner. Those for
 * Chinese, Japanese and Korean are many times the size of everything else, so
 * an administrator downloads them to the server (internal/webfonts); until
 * then the system's fonts, later in each stack, show the lyrics.
 *
 * Each family loads when a font first needs it, and the CJK ones come in
 * unicode-range slices, so a browser fetches only the slices of the
 * characters on screen.
 */
import { create } from 'zustand'
import { api, type WebFont, type WebFontStatus } from '../../api/client'

// Only the weights the fonts use: every sheet listed here is built into the app.
const sheets = import.meta.glob([
  '/node_modules/@fontsource/inter/{400,500,600,700,800,900}.css',
  '/node_modules/@fontsource/cormorant-garamond/{400,500,600,700}{,-italic}.css',
  '/node_modules/@fontsource/playfair-display/{400,500,600,700,800,900}{,-italic}.css',
  '/node_modules/@fontsource/unbounded/{400,500,600,700,800,900}.css',
  '/node_modules/@fontsource/orbitron/{500,600,700,800,900}.css',
  '/node_modules/@fontsource/jetbrains-mono/{400,700}.css',
  '/node_modules/@fontsource/space-grotesk/{400,500,600,700}.css',
  '/node_modules/@fontsource/caveat/{400,500,600,700}.css',
  '/node_modules/@fontsource/figtree/{400,500,600,700,800,900}.css',
  '/node_modules/@fontsource/outfit/{400,500,600,700,800,900}.css',
])

function sheetsOf(family: string): string[] {
  const dir = `/node_modules/@fontsource/${family.toLowerCase().replace(/\s+/g, '-')}/`
  return Object.keys(sheets).filter((k) => k.startsWith(dir))
}

/** whether Liner ships files for a family */
export const isShipped = (family: string) => sheetsOf(family).length > 0

/** what the server can download and has; null until it answered */
export const useWebFonts = create<{ status: WebFontStatus | null }>(() => ({ status: null }))

const wanted = new Set<string>()
const shipped = new Set<string>()
/** stylesheets of downloaded fonts in the page, by family */
const links = new Map<string, HTMLLinkElement[]>()

/** load the sheets of families, once each; the browser then fetches only the slices it draws */
export function loadFamilies(families: readonly string[]) {
  for (const family of families) {
    if (wanted.has(family) || shipped.has(family)) continue
    const keys = sheetsOf(family)
    if (keys.length) {
      shipped.add(family)
      for (const k of keys) void sheets[k]().catch(() => {})
    } else {
      wanted.add(family)
      if (useWebFonts.getState().status) link()
      else void refreshWebFonts()
    }
  }
}

/** match the page's stylesheets to what is wanted and on the server */
function link() {
  for (const font of useWebFonts.getState().status?.fonts ?? []) {
    const have = links.get(font.family)
    if (have && !font.sheets.length) {
      for (const l of have) l.remove()
      links.delete(font.family)
    } else if (!have && font.sheets.length && wanted.has(font.family)) {
      links.set(
        font.family,
        font.sheets.map((href) => {
          const l = document.createElement('link')
          l.rel = 'stylesheet'
          l.href = href
          document.head.appendChild(l)
          return l
        }),
      )
    }
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
let asking: Promise<void> | undefined

function take(status: WebFontStatus) {
  useWebFonts.setState({ status })
  link()
  clearTimeout(timer)
  if (status.job?.running) timer = setTimeout(() => void refreshWebFonts(), 1000)
}

/** ask the server again; repeats by itself while it downloads */
export function refreshWebFonts(): Promise<void> {
  asking ??= api
    .webFonts()
    .then(take, () => {
      // the system's fonts do meanwhile
      clearTimeout(timer)
      timer = setTimeout(() => void refreshWebFonts(), 30_000)
    })
    .finally(() => (asking = undefined))
  return asking
}

/** have the server download fonts (administrators only) */
export const downloadWebFonts = (fonts: readonly WebFont[]) => api.downloadWebFonts(fonts.map((f) => f.id)).then(take)
export const stopWebFonts = () => api.stopWebFonts().then(take)
export const removeWebFont = (id: string) => api.removeWebFont(id).then(take)

/** those of the families that the server could download but has not */
export function missingFonts(status: WebFontStatus | null, families: readonly string[]): WebFont[] {
  return status?.fonts.filter((f) => !f.sheets.length && families.includes(f.family)) ?? []
}
