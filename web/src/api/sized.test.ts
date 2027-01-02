import { describe, expect, it } from 'vitest'
import { originalOf, shelfCopy, sized } from './client'

it('the original of a picture', () => {
  expect(originalOf('/api/assets/3?size=2048')).toBe('/api/assets/3?exact=1')
  expect(originalOf('/api/cover/al-1?size=600')).toBe('/api/cover/al-1')
  expect(originalOf('/api/cover/al-1?v=2&size=600')).toBe('/api/cover/al-1?v=2')
  // and back to the copy shown while it loads
  expect(sized('/api/assets/3?exact=1', 2048)).toBe('/api/assets/3?size=2048')
})

describe('sized', () => {
  it('asks for smaller copies of covers and uploaded pictures', () => {
    expect(sized('/api/cover/al-1', 900)).toBe('/api/cover/al-1?size=900')
    expect(sized('/api/assets/3', 300)).toBe('/api/assets/3?size=300')
    expect(sized('/api/assets/3?rotate=90', 300)).toBe('/api/assets/3?rotate=90&size=300')
  })

  it('shows uploaded pictures as one large copy in large views', () => {
    expect(sized('/api/assets/3', 900)).toBe('/api/assets/3?size=2048')
    expect(sized('/api/assets/3', 2048)).toBe('/api/assets/3?size=2048')
  })

  it('replaces a size', () => {
    expect(sized('/api/assets/3?size=2048', 300)).toBe('/api/assets/3?size=300')
    expect(sized('/api/cover/al-1?size=600', 900)).toBe('/api/cover/al-1?size=900')
  })

  it('leaves other addresses alone', () => {
    expect(sized('data:image/svg+xml,x', 100)).toBe('data:image/svg+xml,x')
    expect(sized(undefined, 100)).toBeUndefined()
  })
})

describe('shelfCopy', () => {
  it('asks for just the spine of an unfolded scan', () => {
    expect(shelfCopy('/api/assets/3', 0.4213, 0.512)).toBe('/api/assets/3?size=512&crop=421-512')
    expect(shelfCopy('/api/assets/3', 0.5, 0.5)).toBe('/api/assets/3?size=512&crop=500-501')
    expect(shelfCopy('/api/assets/3')).toBe('/api/assets/3?size=512')
  })

  it('has none for pictures that are not uploads', () => {
    expect(shelfCopy('data:image/svg+xml,x', 0.4, 0.5)).toBeUndefined()
    expect(shelfCopy(undefined)).toBeUndefined()
  })
})
