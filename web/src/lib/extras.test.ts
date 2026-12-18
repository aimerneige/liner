import { describe, expect, it } from 'vitest'
import type { BookletPage, Extra } from '../api/client'
import { cardsOf } from './extras'

const pages = [1, 2, 3].map((id) => ({ id, imageUrl: '/' + id }) as BookletPage)

describe('cards of an extra', () => {
  it('pairs pictures as front and back; an odd one has no back', () => {
    expect(cardsOf({ pages }).map((c) => [c.front.id, c.back?.id])).toEqual([[1, 2], [3, undefined]])
  })
  it('makes every picture a card when they are printed on one side', () => {
    expect(cardsOf({ pages, singleSided: true } as Extra).map((c) => [c.front.id, c.back])).toEqual([[1, undefined], [2, undefined], [3, undefined]])
  })
})
