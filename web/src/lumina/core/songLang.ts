/**
 * The language a song is sung in, which picks its lyric fonts: Chinese,
 * Japanese and Korean share characters but draw them differently, and
 * English lyrics can have Latin-only display fonts.
 *
 * A hand-set language (the song's, else its album's, saved on the server)
 * wins. Otherwise the lyrics decide, then the titles of the song and its
 * album, the country of its ISRC and its genre.
 */
export const SONG_LANGS = ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'en'] as const
export type SongLang = (typeof SONG_LANGS)[number]

export const isSongLang = (v: unknown): v is SongLang => typeof v === 'string' && (SONG_LANGS as readonly string[]).includes(v)

/** where a song's language came from */
export type LangSource = 'song' | 'album' | 'lyrics' | 'titles' | 'isrc' | 'genre'

export interface SongLangInfo {
  lang: SongLang
  source: LangSource
}

// Characters whose simplified and traditional forms differ, in pairs; a
// common sample is enough to tell a text's form.
const PAIRS =
  '们們这這说說时時会會来來对對为為过過还還没沒让讓从從现現发發后後开開关關见見爱愛梦夢风風华華长長车車东東门門问問间間听聽声聲无無记記远遠边邊动動样樣点點头頭给給当當' +
  '个個么麼里裡吗嗎们們飞飛离離忆憶泪淚恋戀纪紀录錄觉覺语語词詞话話请請谁誰读讀认認让讓经經终終约約线線练練红紅绿綠转轉轻輕较較几幾岁歲乐樂实實写寫军軍' +
  '气氣灯燈烧燒热熱应應忧憂怀懷总總恶惡惊驚愿願颜顏领領顺順须須顾顧鸟鳥马馬鱼魚龙龍国國图圖园園围圍场場处處备備复複杂雜难難双雙变變广廣庆慶'
const HANS = new Set<string>()
const HANT = new Set<string>()
for (let i = 0; i + 1 < PAIRS.length; i += 2) {
  HANS.add(PAIRS[i])
  HANT.add(PAIRS[i + 1])
}

const KANA = /[぀-ゟ゠-ヿㇰ-ㇿ]/u
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/u
const HAN = /\p{Script=Han}/u
const LATIN = /[A-Za-zÀ-ɏ]/u

interface Counts {
  kana: number
  hangul: number
  han: number
  latin: number
  hans: number
  hant: number
}

function count(text: string): Counts {
  const c: Counts = { kana: 0, hangul: 0, han: 0, latin: 0, hans: 0, hant: 0 }
  for (const ch of text) {
    if (KANA.test(ch)) c.kana++
    else if (HANGUL.test(ch)) c.hangul++
    else if (HAN.test(ch)) {
      c.han++
      if (HANS.has(ch)) c.hans++
      if (HANT.has(ch)) c.hant++
    } else if (LATIN.test(ch)) c.latin++
  }
  return c
}

/** 'zh' is Chinese of a form the text does not show */
type TextLang = SongLang | 'zh' | null

function fromCounts(c: Counts, minLatin: number): TextLang {
  // Japanese mixes kana into its kanji; a stray の in Chinese does not count
  if (c.kana > 0 && c.kana * 10 >= c.han) return 'ja'
  if (c.hangul > 0 && c.hangul >= c.han) return 'ko'
  if (c.han > 0) return c.hant > c.hans ? 'zh-Hant' : c.hans > c.hant ? 'zh-Hans' : 'zh'
  if (c.latin >= minLatin) return 'en'
  return null
}

/** the language of a text, such as a translation; Chinese of no clear form is simplified */
export function textLanguage(text: string): SongLang | null {
  const l = fromCounts(count(text), 3)
  return l === 'zh' ? 'zh-Hans' : l
}

const ISRC_COUNTRY: Record<string, SongLang> = { JP: 'ja', KR: 'ko', TW: 'zh-Hant', HK: 'zh-Hant', MO: 'zh-Hant', CN: 'zh-Hans' }

function fromIsrc(isrc: string[] | undefined): SongLang | null {
  for (const code of isrc ?? []) {
    const l = ISRC_COUNTRY[code.trim().slice(0, 2).toUpperCase()]
    if (l) return l
  }
  return null
}

function fromGenre(genre: string): TextLang {
  const g = genre.toLowerCase()
  if (/anime|j-?pop|j-?rock|vocaloid|enka|city ?pop|アニメ|ボカロ|邦楽|演歌|动漫|動漫|日语|日語/.test(g)) return 'ja'
  if (/k-?pop|k-?rock|korean|韩|韓/.test(g)) return 'ko'
  if (/canto|粤|粵|廣東/.test(g)) return 'zh-Hant'
  if (/c-?pop|mando|chinese|华语|華語|国语|國語|中文/.test(g)) return 'zh'
  return null
}

export interface SongLangInput {
  /** hand-set on the server, and whether the song's own or its album's */
  language?: string
  languageSource?: string
  /** lines of the main lyric, without translations */
  lyrics?: string[]
  title?: string
  album?: string
  artist?: string
  /** titles of the album's other songs */
  albumTitles?: string[]
  genre?: string
  isrc?: string[]
}

export function songLanguage(i: SongLangInput): SongLangInfo | null {
  if (isSongLang(i.language)) return { lang: i.language, source: i.languageSource === 'album' ? 'album' : 'song' }

  // Chinese whose form shows nowhere: a Taiwanese or Hong Kong release is traditional
  const zh = (l: TextLang, source: LangSource): SongLangInfo | null => {
    if (l !== 'zh') return l ? { lang: l, source } : null
    const region = fromIsrc(i.isrc)
    return { lang: region === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans', source }
  }

  const lyrics = (i.lyrics ?? []).join('\n')
  const lc = count(lyrics)
  if (lc.kana + lc.hangul + lc.han + lc.latin >= 10) return zh(fromCounts(lc, 10), 'lyrics')

  // Titles say Japanese or Korean when they have kana or hangul. Kanji alone
  // do not tell Japanese from Chinese, so the ISRC and genre come first.
  const titles = count([i.title, i.album, i.artist, ...(i.albumTitles ?? [])].filter(Boolean).join('\n'))
  const byTitles = fromCounts(titles, 3)
  if (byTitles === 'ja' || byTitles === 'ko') return { lang: byTitles, source: 'titles' }
  const byIsrc = fromIsrc(i.isrc)
  if (byIsrc) return { lang: byIsrc, source: 'isrc' }
  const byGenre = i.genre ? fromGenre(i.genre) : null
  if (byGenre === 'zh' && (byTitles === 'zh-Hans' || byTitles === 'zh-Hant')) return { lang: byTitles, source: 'titles' }
  if (byGenre) return zh(byGenre, 'genre')
  return zh(byTitles, 'titles')
}

/** the HTML lang of a song language */
export const htmlLang = (l: SongLang | null | undefined) => l ?? undefined
