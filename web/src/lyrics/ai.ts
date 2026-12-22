import { api, ApiError, type LyricsPayload } from '../api/client'
import { LOCALE_LIST, t } from '../i18n'
import type { Lyrics } from './types'
import { lineTag } from './load'
import { englishName, langName, normalizeLang, UNKNOWN_LANG } from './langs'

// Liner's server makes every model call with the key an administrator saved
// (Settings → Server → AI translation); the browser only sends lyric lines.

const validTarget = (tag: string) => normalizeLang(tag) === tag && tag !== UNKNOWN_LANG

/** whether the song's own lyric can be machine-translated at all */
export function canTranslateLyrics(source?: LyricsPayload, lyrics?: Lyrics): lyrics is Lyrics {
  return !!(source?.found && source.content?.trim() && !source.kind && !source.instrumental && !source.borrowedFrom &&
    lyrics?.lines.length && lyrics.lines.every((l) => Number.isFinite(l.start) && l.start >= 0 && l.text.trim()))
}

/** …and into `target`, which AI has not translated it into yet; people's translation does not matter */
export function canTranslate(source: LyricsPayload | undefined, lyrics: Lyrics | undefined, target: string): lyrics is Lyrics {
  return validTarget(target) && !source?.translations?.some((tr) => tr.ai && tr.lang === target) && canTranslateLyrics(source, lyrics)
}

/** the language's name for the model: Chinese prompts name it in Chinese */
export const promptLanguageName = (lang: string) =>
  lang.startsWith('zh') ? LOCALE_LIST.find((l) => l.code === lang)?.label ?? langName(lang, 'zh-CN') : englishName(lang)

const request = (lyrics: Lyrics, lang: string, extra: { reply?: string; promptOnly?: boolean } = {}, signal?: AbortSignal) =>
  api.translateLines({ lines: lyrics.lines.map((l) => l.text), lang, languageName: promptLanguageName(lang), ...extra }, signal)
    .catch((e) => {
      if (e instanceof ApiError && e.code === 'llmMisaligned') throw new Error(t('lyrics.ai.invalid', { count: lyrics.lines.length }))
      if (e instanceof ApiError && e.code === 'llmNotConfigured') throw new Error(t('lyrics.ai.notConfigured'))
      throw e
    })

/** the prompt to send to an AI by hand */
export const translationPrompt = async (lyrics: Lyrics, lang: string) => (await request(lyrics, lang, { promptOnly: true })).prompt ?? ''

/** one translated text per lyric line: from the server's model, or from a reply pasted back */
export async function translateLines(lyrics: Lyrics, lang: string, reply?: string, signal?: AbortSignal): Promise<string[]> {
  const res = await request(lyrics, lang, reply === undefined ? {} : { reply }, signal)
  if (res.lines?.length !== lyrics.lines.length) throw new Error(t('lyrics.ai.invalid', { count: lyrics.lines.length }))
  return res.lines
}

/** a translation saved line for line: each line's own time, so simultaneous voices and plain lyrics keep their place */
export const lineAlignedLRC = (lyrics: Lyrics, texts: readonly string[]) =>
  lyrics.lines.map((l, i) => lineTag(l.start) + (texts[i] ?? '').replace(/\s+/g, ' ').trim()).join('\n')
