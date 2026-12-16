import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PALETTE } from '../core/color'
import { DEFAULT_SETTINGS, useStore } from '../core/store'
import { visualTheme } from './visualTheme'

describe('instrumental visuals', () => {
  afterEach(() => {
    useStore.setState({ settings: DEFAULT_SETTINGS })
    useStore.persist.clearStorage()
  })

  it.each([
    ['spectrogram', 'auto'],
    ['bars', 'sea'],
    ['wave', 'sea'],
    ['radial', 'orbit'],
    ['off', 'off'],
    ['silk', 'silk'],
    ['unknown', 'auto'],
  ])('restores %s and preserves unrelated settings', async (idleVisual, expected) => {
    const settings = { idleVisual, intensity: .6, style: 'vinyl' }
    localStorage.setItem('lumina-settings', JSON.stringify({ state: { settings }, version: 0 }))
    await useStore.persist.rehydrate()
    expect(useStore.getState().settings).toMatchObject({ ...settings, idleVisual: expected })
  })

  it('matches the scene to the theme until the listener chooses a visual', () => {
    expect(visualTheme('space', 'auto', DEFAULT_PALETTE, null).shape).toBe('orbit')
    expect(visualTheme('bloom', 'auto', DEFAULT_PALETTE, null)).toMatchObject({ shape: 'flower', paper: true })
    expect(visualTheme('prism', 'auto', DEFAULT_PALETTE, null).shape).toBeNull()
    expect(visualTheme('vinyl', 'silk', DEFAULT_PALETTE, null)).toMatchObject({ shape: 'silk', paper: true })
    expect(visualTheme('apple', 'off', DEFAULT_PALETTE, null).shape).toBeNull()
  })
})
