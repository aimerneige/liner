import { useEffect } from 'react'
import { create } from 'zustand'
import { api, ApiError, type LyricsPayload } from '../api/client'
import { t, useI18nStore } from '../i18n'
import { useStore as useLumina } from '../lumina/core/store'
import { usePlayer } from '../store/player'
import { toast, useUI } from '../store/ui'
import { canTranslate, readConfig, requestTranslation, translationResult, type TranslationConfig } from './ai'
import type { Lyrics } from './types'

// Shared by playback and the editor, including if the drawer closes mid-request.
const useJobs = create<{ pending: Set<string> }>(() => ({ pending: new Set() }))
export const useTranslating = (id?: string) => useJobs((s) => !!id && s.pending.has(id))
const attempted = new WeakSet<LyricsPayload>()

/** Translate the song's lyric into `target` (by API, or from a pasted reply) and save it beside its other translations. */
export async function translateSong(id: string, source: LyricsPayload, lyrics: Lyrics, target: string, input: TranslationConfig | string) {
  const user = useUI.getState().me
  if (!user?.canEdit || !canTranslate(source, lyrics, target) || useJobs.getState().pending.has(id)) return
  attempted.add(source)
  useJobs.setState((s) => ({ pending: new Set(s.pending).add(id) }))
  try {
    const translation = typeof input === 'string'
      ? translationResult(lyrics, input)
      : await requestTranslation({ ...input, target }, lyrics, AbortSignal.timeout(120000))
    const me = useUI.getState().me
    if (!me?.canEdit || me.username !== user.username) return
    return await api.addAITranslation(id, target, source, translation)
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) throw new Error(t('lyrics.ai.conflict'))
    throw e
  } finally {
    const pending = new Set(useJobs.getState().pending)
    pending.delete(id)
    useJobs.setState({ pending })
  }
}

/** Only an actual play can start a paid request. Wait out quick skips, and
 * never retry a failed request on pause/resume or while editing lyrics. */
export function useAutoTranslation() {
  const username = useUI((s) => s.me?.canEdit ? s.me.username : undefined)
  const id = usePlayer((s) => s.playing && !s.previewing ? s.queue[s.index]?.id : undefined)
  const source = usePlayer((s) => s.lyricsPayload)
  const editing = useLumina((s) => s.panel === 'lyrics')
  useEffect(() => {
    if (!username || !id || !source || editing || attempted.has(source)) return
    const timer = window.setTimeout(() => {
      const player = usePlayer.getState()
      const song = player.current()
      if (!player.playing || player.previewing || song?.id !== id || player.lyricsPayload !== source || attempted.has(source)) return
      if (useUI.getState().me?.username !== username || useLumina.getState().panel === 'lyrics') return
      const config = readConfig(username, useI18nStore.getState().locale)
      if (!config.auto || !canTranslate(source, player.lyrics, config.target)) return
      void translateSong(id, source, player.lyrics, config.target, config).then((saved) => {
        if (!saved) return
        const current = usePlayer.getState()
        if (current.current()?.id === id && !current.previewing && current.lyricsPayload?.content === source.content) {
          current.setLyricsPayload(saved)
        }
        current.patchSong(id, { hasLyrics: true })
      }).catch((e: Error) => toast(`${song.title} · ${e.message}`, 'error'))
    }, 2500)
    return () => clearTimeout(timer)
  }, [username, id, source, editing])
}
