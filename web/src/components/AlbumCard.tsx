import { motion } from 'motion/react'
import { Play } from 'lucide-react'
import { memo } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, sized, type Album } from '../api/client'
import { albumCache } from '../lib/cache'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { Cover } from './Cover'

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
        <div className="acard-disc" style={{ backgroundImage: `url(${sized(album.coverUrl, 300)})` }} />
        <motion.div layoutId={`cover-${album.id}`} className="acard-cover" transition={{ type: 'spring', stiffness: 160, damping: 24 }}>
          <Cover src={sized(album.coverUrl, 400)} alt={album.name} fallback={album.name} />
        </motion.div>
        <button
          className="acard-play"
          aria-label={`播放 ${album.name}`}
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
