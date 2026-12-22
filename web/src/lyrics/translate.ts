import { create } from 'zustand'
import { api, ApiError, type LyricsPayload } from '../api/client'
import { t } from '../i18n'
import { useUI } from '../store/ui'
import { canTranslate, lineAlignedLRC, translateLines } from './ai'
import type { Lyrics } from './types'

// Songs being translated, shared by the lyrics manager and editor.
const useJobs = create<{ pending: Set<string> }>(() => ({ pending: new Set() }))
export const useTranslating = (id?: string) => useJobs((s) => !!id && s.pending.has(id))

/**
 * Translate the song's lyric into `target` with the server's LLM and save it
 * beside its other translations. The server refuses (409) if the lyric changed
 * or AI's translation into the language was saved meanwhile.
 */
export async function translateSong(id: string, source: LyricsPayload, lyrics: Lyrics, target: string, signal?: AbortSignal) {
  if (!useUI.getState().me?.canEdit || !canTranslate(source, lyrics, target) || useJobs.getState().pending.has(id)) return
  useJobs.setState((s) => ({ pending: new Set(s.pending).add(id) }))
  try {
    const texts = await translateLines(lyrics, target, undefined, signal)
    return await api.addAITranslation(id, target, source, lineAlignedLRC(lyrics, texts))
  } catch (e) {
    if (e instanceof ApiError && e.code === 'lyricsChanged') throw new Error(t('lyrics.ai.conflict'))
    throw e
  } finally {
    const pending = new Set(useJobs.getState().pending)
    pending.delete(id)
    useJobs.setState({ pending })
  }
}
