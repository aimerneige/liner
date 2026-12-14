import { describe, expect, it } from 'vitest'
import { sized } from './client'

describe('sized', () => {
  it('asks for smaller copies of covers and uploaded pictures', () => {
    expect(sized('/api/cover/al-1', 900)).toBe('/api/cover/al-1?size=900')
    expect(sized('/api/assets/3', 300)).toBe('/api/assets/3?size=300')
    expect(sized('/api/assets/3?rotate=90', 300)).toBe('/api/assets/3?rotate=90&size=300')
  })

  it('keeps uploaded pictures in full resolution for large views', () => {
    expect(sized('/api/assets/3', 900)).toBe('/api/assets/3')
  })

  it('leaves other addresses alone', () => {
    expect(sized('data:image/svg+xml,x', 100)).toBe('data:image/svg+xml,x')
    expect(sized(undefined, 100)).toBeUndefined()
  })
})
