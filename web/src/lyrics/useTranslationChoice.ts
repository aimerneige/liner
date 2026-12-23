import { useI18nStore } from '../i18n'
import { useStore as useLumina } from '../lumina/core/store'
import { usePlayer } from '../store/player'
import { translationKey, translationName, translationOptions, translationPrefOf } from './langs'

/** The playing song's translations as dropdown options, the one shown, and a way to show another. */
export function useTranslationChoice() {
  const list = usePlayer((s) => s.lyricsPayload?.translations) ?? []
  const shown = usePlayer((s) => s.lyricsTranslation)
  const locale = useI18nStore((s) => s.locale)
  const choose = (key: string) => {
    const tr = list.find((x) => translationKey(x) === key)
    // the choice sticks: songs translated into it show it too
    if (tr) useLumina.getState().setSetting('translationPref', translationPrefOf(tr, list))
  }
  return {
    options: translationOptions(list, locale),
    value: shown ? translationKey(shown) : '',
    shown,
    name: shown ? translationName(shown, locale) : '',
    choose,
  }
}
