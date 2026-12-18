import { MobileBack } from '../components/MobileNavigation'
import { useMobile } from '../lib/mobile'
import { motion } from 'motion/react'
import { Play, Shuffle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, sized, type Album, type Artist, type Photo } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { ArtistImageTools } from '../components/ArtistImageTools'
import { Cover } from '../components/Cover'
import { PhotoManager } from '../components/PhotoManager'
import { useT } from '../i18n'
import { usePlayer } from '../store/player'
import { toast, useUI } from '../store/ui'
import { forgetArtists } from './ArtistsPage'

export default function ArtistPage() {
  const t = useT()
  const mobile = useMobile()
  const { id = '' } = useParams()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [data, setData] = useState<{ artist: Artist; albums: Album[]; photos: Photo[] }>()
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
      usePlayer.getState().playList(songs, 0, { shuffle, source: 'artist' })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const a = data?.artist
  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {mobile && <MobileBack fallback="/artists" />}
      <div className="artist-hero">
        <Cover src={sized(a?.imageUrl || a?.coverUrl, 400)} className="artist-hero-pic" fallback={a?.name.slice(0, 1)} />
        <div>
          <div className="page-sub">{t('library.artists.title')}</div>
          <h1 className="page-title" style={{ fontSize: 44 }}>
            {a?.name ?? ' '}
          </h1>
          <div className="faint">{a ? t('library.artists.albumCount', { count: a.albumCount }) : ''}</div>
          <div className="album-actions">
            <button className="btn primary" onClick={() => void playAll(false)} disabled={!data}>
              <Play size={16} fill="currentColor" /> {t('common.actions.playAll')}
            </button>
            <button className="btn" onClick={() => void playAll(true)} disabled={!data}>
              <Shuffle size={16} /> {t('common.actions.shuffle')}
            </button>
          </div>
          {canEdit && a && (
            <ArtistImageTools
              artist={a}
              albums={data?.albums}
              onChanged={(img) => {
                forgetArtists()
                // an image removed: Navidrome's picture (if any) shows again after a reload
                if (!img) return void api.artist(id).then(setData)
                setData((d) => d && { ...d, artist: { ...d.artist, imageUrl: img.imageUrl, imageSource: img.imageSource } })
              }}
            />
          )}
        </div>
      </div>
      <div className="agrid">
        {data?.albums.map((al, i) => (
          <AlbumCard key={al.id} album={al} index={i} source="artist" />
        ))}
      </div>
      {canEdit && a && data && (
        <section className="artist-photos">
          <h2>{t('library.photos.artistTitle')}</h2>
          <PhotoManager
            owner="artists"
            id={a.id}
            photos={data.photos ?? []}
            hint={t('library.photos.artistHint')}
            onChanged={(photos) => setData((d) => d && { ...d, photos })}
          />
        </section>
      )}
    </motion.div>
  )
}
