import { describe, expect, it } from 'vitest'
import { compile, extract, guessFromName, type Compiled } from './pattern'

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

describe('guessFromName', () => {
  it('reads the track and title of untagged files', () => {
    expect(guessFromName('01. インタリオ')).toEqual({ TRACKNUMBER: '1', TITLE: 'インタリオ' })
    expect(guessFromName('04. インタリオ（TV Size Ver.）')).toEqual({ TRACKNUMBER: '4', TITLE: 'インタリオ（TV Size Ver.）' })
    expect(guessFromName('03 - 遠い空')).toEqual({ TRACKNUMBER: '3', TITLE: '遠い空' })
    expect(guessFromName('12 Song')).toEqual({ TRACKNUMBER: '12', TITLE: 'Song' })
    expect(guessFromName('1-02 Song')).toEqual({ DISCNUMBER: '1', TRACKNUMBER: '2', TITLE: 'Song' })
    expect(guessFromName('[05] Song')).toEqual({ TRACKNUMBER: '5', TITLE: 'Song' })
    expect(guessFromName('07_Song')).toEqual({ TRACKNUMBER: '7', TITLE: 'Song' })
  })
  it('keeps names without a track number whole', () => {
    expect(guessFromName('LACA-39393')).toEqual({ TITLE: 'LACA-39393' })
    expect(guessFromName('1999')).toEqual({ TITLE: '1999' })
    expect(guessFromName('2024 Song')).toEqual({ TITLE: '2024 Song' })
    expect(guessFromName('00 Intro')).toEqual({ TITLE: '00 Intro' })
  })
})
