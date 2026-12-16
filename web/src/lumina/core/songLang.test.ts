import { describe, expect, it } from 'vitest'
import { songLanguage, textLanguage } from './songLang'

describe('song language', () => {
  it('takes a hand-set language first', () => {
    expect(songLanguage({ language: 'ko', languageSource: 'album', lyrics: ['夜の街に光が落ちる'] })).toEqual({ lang: 'ko', source: 'album' })
    expect(songLanguage({ language: 'zh-Hant', languageSource: 'song' })).toEqual({ lang: 'zh-Hant', source: 'song' })
    expect(songLanguage({ language: 'fr', title: 'さくら' })).toEqual({ lang: 'ja', source: 'titles' })
  })

  it('reads the lyrics: kanji-only lines of a Japanese song stay Japanese', () => {
    const ja = ['夜の街に光が落ちる', '東京の空', '静かな風が頬を撫でた']
    expect(songLanguage({ lyrics: ja })).toEqual({ lang: 'ja', source: 'lyrics' })
    expect(songLanguage({ lyrics: ['我们走过这条街', '时间会说话'] })).toEqual({ lang: 'zh-Hans', source: 'lyrics' })
    expect(songLanguage({ lyrics: ['我們走過這條街', '時間會說話'] })).toEqual({ lang: 'zh-Hant', source: 'lyrics' })
    expect(songLanguage({ lyrics: ['사랑해요 그대를', '오늘 밤'] })).toEqual({ lang: 'ko', source: 'lyrics' })
    expect(songLanguage({ lyrics: ["I don't want to miss a thing"] })).toEqual({ lang: 'en', source: 'lyrics' })
    // a stray の in Chinese lyrics is no Japanese
    expect(songLanguage({ lyrics: ['我の世界里有你和他还有很多人', '我们一起走'] })?.lang).toBe('zh-Hans')
  })

  it('tells the Chinese form by the release when the characters do not', () => {
    expect(songLanguage({ lyrics: ['天上月亮星星一起看大地人生'], isrc: ['TWA123456789'] })).toEqual({ lang: 'zh-Hant', source: 'lyrics' })
    expect(songLanguage({ lyrics: ['天上月亮星星一起看大地人生'] })?.lang).toBe('zh-Hans')
  })

  it('goes by titles, ISRC and genre without lyrics', () => {
    // kana in another song of the album
    expect(songLanguage({ title: 'Lemon', artist: '米津玄師', albumTitles: ['Lemon', 'クランベリーと パンケーキ'] })).toEqual({ lang: 'ja', source: 'titles' })
    // kanji only: the Japanese release decides, not the 師
    expect(songLanguage({ title: 'Lemon', artist: '米津玄師', isrc: ['JPU901800130'] })).toEqual({ lang: 'ja', source: 'isrc' })
    expect(songLanguage({ title: 'Lemon', artist: '米津玄師', genre: 'J-Pop' })).toEqual({ lang: 'ja', source: 'genre' })
    expect(songLanguage({ title: 'Shine', genre: 'Cantopop' })).toEqual({ lang: 'zh-Hant', source: 'genre' })
    expect(songLanguage({ title: '后来', genre: 'Mandopop' })).toEqual({ lang: 'zh-Hans', source: 'titles' })
    expect(songLanguage({ title: '後來', artist: '劉若英', genre: 'C-Pop' })).toEqual({ lang: 'zh-Hant', source: 'titles' })
    expect(songLanguage({ title: 'Yesterday', artist: 'The Beatles' })).toEqual({ lang: 'en', source: 'titles' })
    expect(songLanguage({ title: '01' })).toBeNull()
  })

  it('reads a translation', () => {
    expect(textLanguage('光落在夜晚的街道')).toBe('zh-Hans')
    expect(textLanguage('光落在夜晚的街道上，時間會說話')).toBe('zh-Hant')
    expect(textLanguage('The light falls')).toBe('en')
    expect(textLanguage('…')).toBeNull()
  })
})
