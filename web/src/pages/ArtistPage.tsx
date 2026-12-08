import { motion } from 'motion/react'
import { Play, Shuffle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, sized, type Album, type Artist } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { Cover } from '../components/Cover'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'

export default function ArtistPage() {
  const { id = '' } = useParams()
  const [data, setData] = useState<{ artist: Artist; albums: Album[] }>()
  useEffect(() => {
    setData(undefined)
    api
      .artist(id)
      .then(setData)
      .catch((e) => toast((e as Error).message, 'error'))
  }, [id])

  const playAll = async (shuffle: boolean) => {
    if (!data) return
    try {
      const details = await Promise.all(data.albums.map((a) => api.album(a.id)))
      const songs = details.flatMap((d) => d.discs.flatMap((x) => x.tracks))
      usePlayer.getState().playList(songs, 0, { shuffle })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const a = data?.artist
  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="artist-hero">
        <Cover src={a?.imageUrl || sized(a?.coverUrl, 400)} className="artist-hero-pic" fallback={a?.name.slice(0, 1)} />
        <div>
          <div className="page-sub">艺术家</div>
          <h1 className="page-title" style={{ fontSize: 44 }}>
            {a?.name ?? ' '}
          </h1>
          <div className="faint">{a ? `${a.albumCount} 张专辑` : ''}</div>
          <div className="album-actions">
            <button className="btn primary" onClick={() => void playAll(false)} disabled={!data}>
              <Play size={16} fill="currentColor" /> 播放全部
            </button>
            <button className="btn" onClick={() => void playAll(true)} disabled={!data}>
              <Shuffle size={16} /> 随机
            </button>
          </div>
        </div>
      </div>
      <div className="agrid">
        {data?.albums.map((al, i) => (
          <AlbumCard key={al.id} album={al} index={i} />
        ))}
      </div>
    </motion.div>
  )
}
