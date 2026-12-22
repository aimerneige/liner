import { motion } from 'motion/react'
import { Play } from 'lucide-react'
import { memo } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, sized, type Album } from '../api/client'
import { recordableLabel } from '../packaging/liner'
import { useT } from '../i18n'
import { albumCache } from '../lib/cache'
import type { PlaySource } from '../lib/history'
import { springs } from '../lib/motion'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { Cover } from './Cover'
import { DigitalMark } from './DigitalMark'
import { Disc } from './Disc'

export async function playAlbum(id: string, opts?: { shuffle?: boolean; source?: PlaySource }) {
  try {
    const d = await api.album(id)
    const songs = d.discs.flatMap((x) => x.tracks)
    usePlayer.getState().playList(songs, 0, opts)
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

function AlbumCardImpl({
  album,
  index = 0,
  source = 'library',
  settled = false,
}: {
  album: Album
  index?: number
  source?: PlaySource
  /** was here before, e.g. on coming back to the page: no entrance */
  settled?: boolean
}) {
  const t = useT()
  const navigate = useNavigate()
  const open = () => {
    albumCache.set(album.id, album)
    navigate(`/album/${album.id}`)
  }
  return (
    <motion.div
      className="acard"
      data-album={album.id}
      initial={settled ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springs.settle, delay: Math.min(index % 60, 20) * 0.016 }}
    >
      <div className="acard-art" onClick={open} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open()}>
        <div className="acard-disc">
          <Disc art={recordableLabel(album, 1) ?? sized(album.discUrl, 300) ?? sized(album.coverUrl, 300)} size="100%" />
        </div>
        <div className="acard-cover">
          <Cover src={sized(album.coverUrl, 400)} alt={album.name} fallback={album.name} />
        </div>
        <button
          className="acard-play"
          aria-label={t('library.albumCard.playAlbum', { name: album.name })}
          onClick={(e) => {
            e.stopPropagation()
            void playAlbum(album.id, { source })
          }}
        >
          <Play size={20} fill="currentColor" />
        </button>
      </div>
      <div className="acard-name" onClick={open}>
        {album.name}
      </div>
      <div className="acard-artist">
        {album.digital && <DigitalMark icon />}
        {album.artist}
        {album.year ? <span className="faint"> · {album.year}</span> : null}
      </div>
    </motion.div>
  )
}

export const AlbumCard = memo(AlbumCardImpl)
