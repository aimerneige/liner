import { motion } from 'motion/react'
import { Play } from 'lucide-react'
import { memo } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, sized, type Album } from '../api/client'
import { useT } from '../i18n'
import { albumCache } from '../lib/cache'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { Cover } from './Cover'
import { Disc } from './Disc'

export async function playAlbum(id: string, opts?: { shuffle?: boolean }) {
  try {
    const d = await api.album(id)
    const songs = d.discs.flatMap((x) => x.tracks)
    usePlayer.getState().playList(songs, 0, opts)
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

function AlbumCardImpl({ album, index = 0 }: { album: Album; index?: number }) {
  const t = useT()
  const navigate = useNavigate()
  const open = () => {
    albumCache.set(album.id, album)
    navigate(`/album/${album.id}`)
  }
  return (
    <motion.div
      className="acard"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index % 60, 24) * 0.022, type: 'spring', stiffness: 260, damping: 26 }}
    >
      <div className="acard-art" onClick={open} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open()}>
        <div className="acard-disc">
          <Disc art={album.discUrl ?? sized(album.coverUrl, 300)} size="100%" />
        </div>
        <div className="acard-cover">
          <Cover src={sized(album.coverUrl, 400)} alt={album.name} fallback={album.name} />
        </div>
        <button
          className="acard-play"
          aria-label={t('library.albumCard.playAlbum', { name: album.name })}
          onClick={(e) => {
            e.stopPropagation()
            void playAlbum(album.id)
          }}
        >
          <Play size={20} fill="currentColor" />
        </button>
      </div>
      <div className="acard-name" onClick={open}>
        {album.name}
      </div>
      <div className="acard-artist">
        {album.artist}
        {album.year ? <span className="faint"> · {album.year}</span> : null}
      </div>
    </motion.div>
  )
}

export const AlbumCard = memo(AlbumCardImpl)
