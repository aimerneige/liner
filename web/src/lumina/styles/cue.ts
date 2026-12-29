import { useLayoutEffect, useRef } from 'react'
import { observeLyricFit } from '../core/fit'
import { useLyricState } from '../core/hooks'
import type { Settings } from '../core/store'
import type { LyricLine, Lyrics } from '../core/types'

// Hold the upcoming line through the end of the interlude. The interlude
// flag itself clears 600ms before the vocal starts.
export function useCue(lyrics?: Lyrics) {
  const { index, gap } = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const waiting = index < 0 || (gap && !!lines[index + 1])
  const at = waiting ? index + 1 : index
  return { waiting, at, line: lines[at], prev: lines[at - 1], next: lines[at + 1] }
}

/** The parent is a fixed area of the scene, the phrase its auto-height content. */
export function useFitPhrase<T extends HTMLElement = HTMLDivElement>(line: LyricLine | undefined, settings: Settings, fraction = 1) {
  const ref = useRef<T>(null)
  const { font, translationFont, fontScale, weight, pangu, showRoman, showTranslation } = settings
  useLayoutEffect(() => {
    if (ref.current) return observeLyricFit(ref.current, fraction)
  }, [line, fraction, font, translationFont, fontScale, weight, pangu, showRoman, showTranslation])
  return ref
}
