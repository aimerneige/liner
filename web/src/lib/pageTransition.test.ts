import { beforeAll, describe, expect, it } from 'vitest'
import { directionOf, pageKeyOf, sharedParts } from './pageTransition'

describe('page transitions', () => {
  beforeAll(() => {
    // jsdom has none
    globalThis.CSS ??= {} as typeof CSS
    CSS.escape ??= (s: string) => s
  })

  it('goes deeper, back, or across', () => {
    expect(directionOf('/', '/album/1', 1)).toBe('in')
    expect(directionOf('/album/1', '/album/1/edit', 1)).toBe('in')
    expect(directionOf('/album/1/edit', '/album/1/prints', 1)).toBe('in')
    expect(directionOf('/album/1', '/artist/2', 1)).toBe('in')
    expect(directionOf('/album/1', '/', -1)).toBe('out')
    expect(directionOf('/album/1', '/artist/2', -1)).toBe('out')
    expect(directionOf('/', '/cabinet', 1)).toBe('across')
    expect(directionOf('/cabinet', '/', -1)).toBe('across')
    // the navigation leads out of an album, without a step back
    expect(directionOf('/album/1', '/stats', 1)).toBe('across')
  })

  it('shares a cover between a card and its album, whichever way', () => {
    const names = (a: string, b: string) => sharedParts(a, b).map((p) => p.name)
    expect(names('/', '/album/1')).toEqual(['album-disc', 'album-cover'])
    expect(names('/album/1', '/')).toEqual(['album-disc', 'album-cover'])
    expect(names('/artist/2', '/album/1')).toEqual(['artist-pic', 'album-disc', 'album-cover'])
    expect(names('/album/1', '/album/2')).toEqual([])
    expect(names('/album/1', '/album/1/edit')).toEqual(['album-disc', 'album-cover'])
    expect(names('/', '/cabinet')).toEqual([])
  })

  it('keeps the settings one page on a desktop only', () => {
    expect(pageKeyOf('/settings/server', false)).toBe(pageKeyOf('/settings/users', false))
    expect(pageKeyOf('/settings/server', true)).not.toBe(pageKeyOf('/settings/users', true))
  })
})
