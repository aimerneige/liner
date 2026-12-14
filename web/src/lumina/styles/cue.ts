import { useLayoutEffect, useRef } from 'react'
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

/** Bound a phrase to its clear area without shrinking short lines or changing the user's preference. */
export function useFitPhrase(line: LyricLine | undefined, settings: Settings, heightFraction: number) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const main = box.querySelector<HTMLElement>('.lt')!
    const fit = () => {
      main.style.removeProperty('font-size')
      const limit = box.clientHeight * heightFraction
      if (!limit || main.offsetHeight <= limit) return
      let high = parseFloat(getComputedStyle(main).fontSize)
      let low = Math.min(high, 12)
      // Reflow at a few candidate sizes to allow for word wrapping.
      for (let i = 0; i < 5; i++) {
        const size = (high + low) / 2
        main.style.fontSize = size + 'px'
        if (main.offsetHeight > limit) high = size
        else low = size
      }
      main.style.fontSize = low + 'px'
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      ro.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [line, heightFraction, settings.font, settings.fontScale, settings.weight, settings.pangu])
  return ref
}
