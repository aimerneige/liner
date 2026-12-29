import { expect, it } from 'vitest'
import type { LyricLine } from '../lyrics/types'
import { shownLines } from './lyricsFeed'

it('sends the desktop lyrics only what the player shows', () => {
  const line = { text: '夜', romanization: 'yoru', translation: 'night' } as LyricLine
  const show = (showRoman: boolean, showTranslation: boolean) => shownLines([line], { showRoman, showTranslation })[0]
  expect(show(true, true)).toEqual(line)
  expect(show(false, true)).toMatchObject({ romanization: undefined, translation: 'night' })
  expect(show(true, false)).toMatchObject({ romanization: 'yoru', translation: undefined })
  expect(line.translation).toBe('night')
})
