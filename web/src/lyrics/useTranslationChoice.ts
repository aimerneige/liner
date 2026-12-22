import { useI18nStore } from '../i18n'
import { useStore as useLumina } from '../lumina/core/store'
import { usePlayer } from '../store/player'
import { translationKey, translationName, translationPrefOf } from './langs'

/** The playing song's translations, the one shown, and a way to show the next. */
export function useTranslationChoice() {
  const list = usePlayer((s) => s.lyricsPayload?.translations)
  const shown = usePlayer((s) => s.lyricsTranslation)
  const locale = useI18nStore((s) => s.locale)
  const next = () => {
    if (!list?.length) return
    const i = list.findIndex((tr) => shown && translationKey(tr) === translationKey(shown))
    const { setSetting } = useLumina.getState()
    // the choice sticks: songs translated into it show it too
    setSetting('translationPref', translationPrefOf(list[(i + 1) % list.length], list))
    setSetting('showTranslation', true)
  }
  return { list: list ?? [], shown, name: shown ? translationName(shown, locale) : '', next }
}
