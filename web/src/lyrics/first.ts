import { create } from 'zustand'
import type { LyricsSource } from '../api/client'
import type { TranslateFn } from '../i18n'
import { useUI } from '../store/ui'

type First = LyricsSource | ''

// The lyric source chosen to go first while searching by hand. Like the choice
// of an LLM, it lasts until the page is reloaded or the setting changes.
const usePicked = create<{ picked?: First; setting?: First }>(() => ({}))

const setting = (): First => useUI.getState().me?.lyricsFirst ?? ''

export const pickLyricsFirst = (picked: First) => usePicked.setState({ picked, setting: setting() })

/** the source to put first in a search by hand: the one chosen, else the setting's */
export function useLyricsFirst(): First {
  const saved = useUI((s) => s.me?.lyricsFirst ?? '')
  const s = usePicked()
  return s.picked !== undefined && s.setting === saved ? s.picked : saved
}

/** the choice as the API takes it */
export const firstParam = (first: First) => first || 'score'

export const lyricsFirstOptions = (t: TranslateFn): { value: First; label: string }[] => [
  { value: '', label: t('settings.server.lyricsFirstScore') },
  { value: 'netease', label: t('settings.server.lyricsFirstOne', { source: t('lyrics.panel.providerNetease') }) },
  { value: 'lrclib', label: t('settings.server.lyricsFirstOne', { source: 'LRCLIB' }) },
]
