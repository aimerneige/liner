import { api, type Song, type SongKind } from '../api/client'
import { t } from '../i18n'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'

export function songKindLabel(kind: SongKind): string {
  return kind === 'accompaniment' ? t('player.songKind.accompaniment') : t('player.songKind.instrumental')
}

/**
 * Mark a song as an accompaniment or instrumental ('' removes the mark),
 * keeping the play queue and the playing song's lyrics in step.
 */
export async function markSongKind(song: Pick<Song, 'id'>, kind: SongKind | ''): Promise<boolean> {
  try {
    await api.setSongKind(song.id, kind)
  } catch (e) {
    toast((e as Error).message, 'error')
    return false
  }
  const P = usePlayer.getState()
  P.patchSong(song.id, { kind: kind || undefined, ...(kind ? { hasLyrics: false } : {}) })
  if (P.current()?.id === song.id) await P.reloadLyrics()
  toast(kind ? t('player.songKind.marked', { kind: songKindLabel(kind) }) : t('player.songKind.unmarked'), 'success')
  return true
}
