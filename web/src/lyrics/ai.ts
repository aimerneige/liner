import { api, ApiError, type LyricsPayload } from '../api/client'
import { LOCALE_LIST, t } from '../i18n'
import type { Lyrics } from './types'
import { lineTag } from './load'
import { englishName, langName, normalizeLang, UNKNOWN_LANG } from './langs'
import { currentLLM } from './models'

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

/** how lines are asked for */
export interface Ask {
  /** a reply pasted back, instead of asking a model */
  reply?: string
  /** the LLM to ask in the background, one of many at once; otherwise the one chosen, and the request waits for it */
  batch?: string
  signal?: AbortSignal
}

const extras = ({ reply, batch }: Ask) => ({
  ...(reply !== undefined && { reply }),
  ...(batch !== undefined && { model: batch, background: true }),
})

const POLL_MS = 1000

/** the answer itself, once a job in the background has it */
async function finished(asked: ReturnType<typeof api.llmJob>, signal?: AbortSignal) {
  let res = await asked
  const { job } = res
  while (job && !res.lines) {
    await new Promise((ok) => setTimeout(ok, POLL_MS))
    signal?.throwIfAborted()
    res = await api.llmJob(job, signal)
  }
  return res
}

const request = (lyrics: Lyrics, lang: string, extra: object = {}, signal?: AbortSignal) =>
  finished(api.translateLines({ lines: lyrics.lines.map((l) => l.text), lang, languageName: promptLanguageName(lang), model: currentLLM(), ...extra }, signal), signal)
    .catch((e) => {
      if (e instanceof ApiError && e.code === 'llmMisaligned') throw new ApiError(e.status, t('lyrics.ai.invalid', { count: lyrics.lines.length }), e.code)
      if (e instanceof ApiError && e.code === 'llmNotConfigured') throw new ApiError(e.status, t('lyrics.ai.notConfigured'), e.code)
      throw e
    })

/** the prompt to send to an AI by hand */
export const translationPrompt = async (lyrics: Lyrics, lang: string) => (await request(lyrics, lang, { promptOnly: true })).prompt ?? ''

/** one translated text per lyric line: from the server's model, or from a reply pasted back */
export async function translateLines(lyrics: Lyrics, lang: string, ask: Ask = {}): Promise<string[]> {
  const res = await request(lyrics, lang, extras(ask), ask.signal)
  if (res.lines?.length !== lyrics.lines.length) throw new Error(t('lyrics.ai.invalid', { count: lyrics.lines.length }))
  return res.lines
}

// a letter of another script than Latin
const FOREIGN = /[^\P{L}\p{Script=Latin}]/u

/** whether romanization would add anything to the lyric; English lyrics need none */
export const canRomanize = (source?: LyricsPayload, lyrics?: Lyrics): lyrics is Lyrics =>
  canTranslateLyrics(source, lyrics) && lyrics.lines.some((l) => FOREIGN.test(l.text))

const requestRomaji = (lyrics: Lyrics, extra: object = {}, signal?: AbortSignal) =>
  finished(api.romanizeLines({ lines: lyrics.lines.map((l) => l.text), model: currentLLM(), ...extra }, signal), signal).catch((e) => {
    if (e instanceof ApiError && e.code === 'llmMisaligned') throw new ApiError(e.status, t('lyrics.romaji.invalid', { count: lyrics.lines.length }), e.code)
    if (e instanceof ApiError && e.code === 'llmNotConfigured') throw new ApiError(e.status, t('lyrics.ai.notConfigured'), e.code)
    throw e
  })

/** the romanization prompt to send to an AI by hand */
export const romajiPrompt = async (lyrics: Lyrics) => (await requestRomaji(lyrics, { promptOnly: true })).prompt ?? ''

/** romanization per lyric line, like translateLines; empty where the line is in Latin letters already */
export async function romanizeLines(lyrics: Lyrics, ask: Ask = {}): Promise<string[]> {
  const { lines } = await requestRomaji(lyrics, extras(ask), ask.signal)
  if (lines?.length !== lyrics.lines.length) throw new Error(t('lyrics.romaji.invalid', { count: lyrics.lines.length }))
  return lines.map((text, i) => (FOREIGN.test(lyrics.lines[i].text) ? text : ''))
}

/** a translation or romanization saved line for line: each line's own time, so simultaneous voices and plain lyrics keep their place */
export const lineAlignedLRC = (lyrics: { lines: readonly { start: number }[] }, texts: readonly string[]) =>
  lyrics.lines.map((l, i) => lineTag(l.start) + (texts[i] ?? '').replace(/\s+/g, ' ').trim()).join('\n')
