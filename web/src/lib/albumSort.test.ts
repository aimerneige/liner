import { beforeEach, describe, expect, it } from 'vitest'
import { savedOrder, savedSort, saveSort } from './albumSort'

describe('album sort', () => {
  beforeEach(() => localStorage.clear())

  it('starts with the newest albums, and names from A', () => {
    expect(savedSort()).toBe('newest')
    expect(savedOrder('newest')).toBe('desc')
    expect(savedOrder('byYear')).toBe('desc')
    expect(savedOrder('byReleaseDate')).toBe('desc')
    expect(savedOrder('alphabeticalByName')).toBe('asc')
  })

  it('remembers a direction for each sort', () => {
    saveSort('alphabeticalByName', 'desc')
    saveSort('newest', 'asc')
    expect(savedSort()).toBe('newest')
    expect(savedOrder('newest')).toBe('asc')
    expect(savedOrder('alphabeticalByName')).toBe('desc')
    expect(savedOrder('recent')).toBe('desc')
  })

  it('ignores what it cannot read', () => {
    localStorage.setItem('liner.sort', 'nonsense')
    localStorage.setItem('liner.sortOrder', '{')
    expect(savedSort()).toBe('newest')
    expect(savedOrder('alphabeticalByName')).toBe('asc')
    localStorage.setItem('liner.sortOrder', 'null')
    expect(savedOrder('alphabeticalByName')).toBe('asc')
  })
})
