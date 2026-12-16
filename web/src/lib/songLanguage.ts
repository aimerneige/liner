import { api, type Song } from '../api/client'
import { t } from '../i18n'
import type { SongLang } from '../lumina/core/songLang'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'

/**
 * Mark the language a song is sung in ('' goes back to the album's or the
 * detected one), keeping the play queue in step.
 */
export async function markSongLanguage(song: Pick<Song, 'id'>, lang: SongLang | ''): Promise<boolean> {
  try {
    await api.setSongLanguage(song.id, lang)
  } catch (e) {
    toast((e as Error).message, 'error')
    return false
  }
  usePlayer.getState().patchSong(song.id, lang ? { language: lang, languageSource: 'song' } : { language: undefined, languageSource: undefined })
  toast(
    lang ? t('lyrics.lumina.settings.songLangSaved', { lang: t(`lyrics.lumina.settings.songLangName.${lang}`) }) : t('lyrics.lumina.settings.songLangCleared'),
    'success',
  )
  return true
}
