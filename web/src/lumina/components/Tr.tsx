// A translation line: its own language and font (--font-tr), which may
// differ from the lyrics'.
import type { ReactNode } from 'react'
import { useStore, type Settings } from '../core/store'
import { resolveFont, resolveTranslationFont } from '../core/fonts'
import { useCustomFonts } from '../core/customFonts'

export function Tr({ as: Tag = 'div', className, children }: { as?: 'div' | 'span'; className?: string; children: ReactNode }) {
  const lang = useStore((s) => s.translationLang)
  return (
    <Tag className={'lyr-tr' + (className ? ' ' + className : '')} lang={lang ?? undefined}>
      {children}
    </Tag>
  )
}

/** the lyric and translation fonts for the playing song's languages, for styles that draw on a canvas */
export function useLyricFonts(settings: Settings) {
  const songLang = useStore((s) => s.songLang?.lang)
  const trLang = useStore((s) => s.translationLang)
  useCustomFonts((s) => s.server && s.local) // a custom font's language decides the translation's
  return {
    font: resolveFont(settings.font, settings.style, songLang),
    trFont: resolveTranslationFont(settings.translationFont, settings.font, settings.style, trLang ?? songLang),
    trLang,
  }
}

/** draw in a language: a canvas otherwise takes its element's, the lyrics' */
export function withLang(ctx: CanvasRenderingContext2D, lang: string | null | undefined, draw: () => void) {
  const c = ctx as CanvasRenderingContext2D & { lang?: string }
  if (!lang || !('lang' in c)) return draw()
  const was = c.lang
  c.lang = lang
  try {
    draw()
  } finally {
    c.lang = was
  }
}
