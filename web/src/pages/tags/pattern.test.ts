import { describe, expect, it } from 'vitest'
import { compile, extract, type Compiled } from './pattern'

const c = (p: string, g = true) => compile(p, g) as Compiled

describe('filename patterns', () => {
  it('splits a plain name', () => {
    expect(extract('03 - 遠い空_栗プリン & わたあめ', c('%track% - %title%_%artist%'))).toEqual({
      TRACKNUMBER: '3',
      TITLE: '遠い空',
      ARTIST: '栗プリン & わたあめ',
    })
  })
  it('greedy keeps underscores in the title, lazy in the artist', () => {
    const name = '02 - ネトゲ廃人シュプレヒコール_Acoustic Jazz Trio_Remix_のぶなが'
    expect(extract(name, c('%track% - %title%_%artist%'))?.ARTIST).toBe('のぶなが')
    expect(extract(name, c('%track% - %title%_%artist%', false))?.TITLE).toBe('ネトゲ廃人シュプレヒコール')
  })
  it('tolerates a missing space before the separator', () => {
    expect(extract('12- Lollipop Factory_Korean_ENE', c('%track% - %title%_%artist%'))).toEqual({
      TRACKNUMBER: '12',
      TITLE: 'Lollipop Factory_Korean',
      ARTIST: 'ENE',
    })
  })
  it('skips and escapes literals', () => {
    expect(extract('[2022-08-10][ALBUM][酸欠少女][さユり][BVCL-1190]', c('[%skip%][%skip%][%album%][%albumartist%]%skip%'))).toEqual({
      ALBUM: '酸欠少女',
      ALBUMARTIST: 'さユり',
    })
  })
  it('reports bad patterns', () => {
    expect(compile('%nope%')).toHaveProperty('error')
    expect(compile('no fields')).toHaveProperty('error')
  })
})
