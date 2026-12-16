import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PALETTE } from '../core/color'
import { DEFAULT_SETTINGS, IDLE_VISUALS, SPECTRUM_MODES, useStore } from '../core/store'
import { visualTheme } from './visualTheme'

describe('instrumental visuals', () => {
  afterEach(() => {
    useStore.setState({ settings: DEFAULT_SETTINGS })
    useStore.persist.clearStorage()
  })

  it.each([
    ['spectrogram', 'spectrogram'],
    ['bars', 'bars'],
    ['wave', 'sea'],
    ['radial', 'radial'],
    ['off', 'off'],
    ['silk', 'auto'],
    ['flower', 'auto'],
    ['orbit', 'auto'],
    ['unknown', 'auto'],
  ])('restores %s and preserves unrelated settings', async (idleVisual, expected) => {
    const settings = { idleVisual, intensity: .6, style: 'vinyl' }
    localStorage.setItem('lumina-settings', JSON.stringify({ state: { settings }, version: 0 }))
    await useStore.persist.rehydrate()
    expect(useStore.getState().settings).toMatchObject({ ...settings, idleVisual: expected })
  })

  it('only offers the shared effects and theme selection in the picker', () => {
    expect(IDLE_VISUALS).toEqual(['auto', 'sea', ...SPECTRUM_MODES, 'off'])
    for (const name of SPECTRUM_MODES) {
      expect(visualTheme('bloom', name, DEFAULT_PALETTE, null)).toMatchObject({ shape: name, paper: true })
      expect(visualTheme('apple', name, DEFAULT_PALETTE, null).shape).toBe(name)
    }
  })

  it('matches the scene to the theme until the listener chooses a visual', () => {
    expect(visualTheme('space', 'auto', DEFAULT_PALETTE, null).shape).toBe('orbit')
    expect(visualTheme('bloom', 'auto', DEFAULT_PALETTE, null)).toMatchObject({ shape: 'flower', paper: true })
    expect(visualTheme('prism', 'auto', DEFAULT_PALETTE, null).shape).toBeNull()
    expect(visualTheme('apple', 'auto', DEFAULT_PALETTE, null).shape).toBe('silk')
    expect(visualTheme('vinyl', 'sea', DEFAULT_PALETTE, null)).toMatchObject({ shape: 'sea', paper: true })
    expect(visualTheme('apple', 'off', DEFAULT_PALETTE, null).shape).toBeNull()
  })
})
