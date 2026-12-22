import { AnimatePresence } from 'motion/react'
import { Disc3, Ellipsis, ListPlus, ListStart, SquarePen } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Song } from '../api/client'
import { useT } from '../i18n'
import { usePlayer } from '../store/player'
import { MobileSheet } from './MobileSheet'

export function QueueActions({ songs, onClose }: { songs: Song[]; onClose: () => void }) {
  const t = useT()
  const P = usePlayer.getState()
  return (
    <>
      <button
        className="sheet-action"
        disabled={!songs.length}
        onClick={() => {
          P.playNext(songs)
          onClose()
        }}
      >
        <ListStart />
        {t('library.album.playNext')}
      </button>
      <button
        className="sheet-action"
        disabled={!songs.length}
        onClick={() => {
          P.enqueue(songs)
          onClose()
        }}
      >
        <ListPlus />
        {t('library.album.enqueue')}
      </button>
    </>
  )
}

/** canEdit: also open the song's lyrics editor */
export function SongActions({ song, showAlbum, canEdit }: { song: Song; showAlbum?: boolean; canEdit?: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn song-actions" aria-label={t('common.actions.more') + ' · ' + song.title} onClick={() => setOpen(true)}>
        <Ellipsis size={21} />
      </button>
      <AnimatePresence>
      {open && (
        <MobileSheet title={song.title} onClose={close}>
          <QueueActions songs={[song]} onClose={close} />
          {showAlbum && song.albumId && (
            <Link className="sheet-action" to={`/album/${song.albumId}`}>
              <Disc3 />
              {song.album}
            </Link>
          )}
          {canEdit && (
            <Link className="sheet-action" to={'/lyrics/' + encodeURIComponent(song.id)}>
              <SquarePen />
              {t('lyrics.editor.open')}
            </Link>
          )}
        </MobileSheet>
      )}
      </AnimatePresence>
    </span>
  )
}
