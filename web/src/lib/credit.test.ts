import { describe, expect, it } from 'vitest'
import { creditParts } from './credit'

describe('creditParts', () => {
  it('keeps the printed separators', () => {
    expect(creditParts('H△G × Mili', [{ id: '1', name: 'H△G' }, { id: '2', name: 'Mili' }])).toEqual([
      { text: 'H△G', id: '1' },
      { text: ' × ' },
      { text: 'Mili', id: '2' },
    ])
    expect(creditParts('Aimer', [{ id: '1', name: 'Aimer' }])).toEqual([{ text: 'Aimer', id: '1' }])
  })
  it('lists names the credit does not contain', () => {
    expect(creditParts('A & B', [{ id: '1', name: 'A' }, { name: 'Bee' }])).toEqual([
      { text: 'A', id: '1' },
      { text: ' / ' },
      { text: 'Bee', id: undefined },
    ])
  })
})
