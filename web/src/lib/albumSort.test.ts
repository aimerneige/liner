import { beforeEach, describe, expect, it } from 'vitest'
import { savedOrder, savedSort, saveSort } from './albumSort'

describe('album sort', () => {
  beforeEach(() => localStorage.clear())

  it('starts with the newest albums, and names from A', () => {
    expect(savedSort()).toBe('newest')
    expect(savedOrder('newest')).toBe('desc')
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

  it('turns sorting by year into sorting by release date', () => {
    localStorage.setItem('liner.sort', 'byYear')
    localStorage.setItem('liner.sortOrder', '{"byYear":"asc","newest":"asc"}')
    expect(savedSort()).toBe('byReleaseDate')
    expect(savedOrder('byReleaseDate')).toBe('asc')
    expect(savedOrder('newest')).toBe('asc')
    // only once: a later choice stays
    saveSort('byReleaseDate', 'desc')
    expect(savedSort()).toBe('byReleaseDate')
    expect(savedOrder('byReleaseDate')).toBe('desc')
  })
})
