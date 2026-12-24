import { create } from 'zustand'
import { api, ApiError, type LyricsPayload } from '../api/client'
import { t } from '../i18n'
import { useUI } from '../store/ui'
import { canRomanize, canTranslate, lineAlignedLRC, romanizeLines, translateLines } from './ai'
import type { Lyrics } from './types'

// Songs AI is working on, shared by the lyrics manager and editor.
const useJobs = create<{ pending: Set<string> }>(() => ({ pending: new Set() }))
export const useTranslating = (id?: string) => useJobs((s) => !!id && s.pending.has(id))

/**
 * Translate the song's lyric into `target` with the server's LLM and save it
 * beside its other translations. The server refuses (409) if the lyric changed
 * or AI's translation into the language was saved meanwhile. With `model`, that
 * LLM is asked in the background, as one of many songs at once.
 */
export async function translateSong(id: string, source: LyricsPayload, lyrics: Lyrics, target: string, model?: string) {
  if (!canTranslate(source, lyrics, target)) return
  return job(id, 'lyrics.ai.conflict', async () => {
    const texts = await translateLines(lyrics, target, { batch: model })
    return api.addAITranslation(id, target, source, lineAlignedLRC(lyrics, texts))
  })
}

/** Romanize a lyric that has no romanization yet, and save it the same way. */
export async function romanizeSong(id: string, source: LyricsPayload, lyrics: Lyrics, model?: string) {
  if (lyrics.lines.some((l) => l.romanization) || !canRomanize(source, lyrics)) return
  return job(id, 'lyrics.romaji.conflict', async () =>
    api.addAIRomaji(id, source, lineAlignedLRC(lyrics, await romanizeLines(lyrics, { batch: model }))))
}

type Conflict = 'lyrics.ai.conflict' | 'lyrics.romaji.conflict'

/** what the server refuses because someone else saved meanwhile, in words */
export const explainConflict = <T>(saving: Promise<T>, conflict: Conflict): Promise<T> =>
  saving.catch((e) => {
    throw e instanceof ApiError && e.code === 'lyricsChanged' ? new Error(t(conflict)) : e
  })

/** one job per song at a time, for editors only */
async function job(id: string, conflict: Conflict, work: () => Promise<LyricsPayload>) {
  if (!useUI.getState().me?.canEdit || useJobs.getState().pending.has(id)) return
  useJobs.setState((s) => ({ pending: new Set(s.pending).add(id) }))
  try {
    return await explainConflict(work(), conflict)
  } finally {
    const pending = new Set(useJobs.getState().pending)
    pending.delete(id)
    useJobs.setState({ pending })
  }
}
