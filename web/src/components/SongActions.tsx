import { AnimatePresence } from 'motion/react'
import { Disc3, Ellipsis, SquarePen } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Song } from '../api/client'
import { useT } from '../i18n'
import { MobileSheet } from './MobileSheet'

/** showAlbum: open the song's album; canEdit: open its lyrics editor. No button when there is neither. */
export function SongActions({ song, showAlbum, canEdit }: { song: Song; showAlbum?: boolean; canEdit?: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const album = showAlbum && song.albumId
  if (!album && !canEdit) return null
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn song-actions" aria-label={t('common.actions.more') + ' · ' + song.title} onClick={() => setOpen(true)}>
        <Ellipsis size={21} />
      </button>
      <AnimatePresence>
      {open && (
        <MobileSheet title={song.title} onClose={close}>
          {album && (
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
