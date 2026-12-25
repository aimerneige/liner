import { MobileBack } from '../components/MobileNavigation'
import { useMobile } from '../lib/mobile'
import { Play, Shuffle, Split, Undo2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, sized, type Artist, type ArtistDetail } from '../api/client'
import { AlbumCard } from '../components/AlbumCard'
import { FanartPicker } from '../components/FanartPicker'
import { ArtistImageTools } from '../components/ArtistImageTools'
import { Cover } from '../components/Cover'
import { PhotoManager } from '../components/PhotoManager'
import { SongRows } from '../components/SongRows'
import { SplitArtistDialog } from '../components/SplitArtistDialog'
import { useT } from '../i18n'
import { nameHue } from '../lib/color'
import { usePlayer } from '../store/player'
import { toast, useUI } from '../store/ui'
import { artistCount, cachedArtist, forgetArtists, splitBlocked } from './ArtistsPage'

export default function ArtistPage() {
  const t = useT()
  const mobile = useMobile()
  const { id = '' } = useParams()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [data, setData] = useState<ArtistDetail>()
  const [renaming, setRenaming] = useState(false)
  const [splitting, setSplitting] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    setData(undefined)
    api
      .artist(id)
      .then(setData)
      .catch((e) => toast((e as Error).message, 'error'))
  }, [id])

  // an artist without albums of their own: those their songs are on
  const albumIds = [...new Set(data?.albums.length ? data.albums.map((al) => al.id) : data?.songs.map((s) => s.albumId))]
  const playAll = (shuffle: boolean) => usePlayer.getState().playAlbums(albumIds, { shuffle, source: 'artist' })

  const a = data?.artist ?? cachedArtist(id)
  const { logo, background } = data?.artwork ?? {}
  const refreshArt = async () => {
    forgetArtists()
    setData(await api.artist(id))
  }
  const aliases = a?.aliases ?? []
  const saveNames = async (main: string, names: string[], done?: string) => {
    if (!a) return
    setRenaming(true)
    try {
      const saved = await api.saveArtistNames(a.id, main, names)
      forgetArtists()
      if (done) toast(done, 'success')
      // the page goes by the main name's id
      if (saved.id !== id) navigate(`/artist/${encodeURIComponent(saved.id)}`, { replace: true })
      else setData(await api.artist(id))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setRenaming(false)
    }
  }
  // this artist, or the first of those there are now instead
  const showInstead = async (artists: Artist[]) => {
    forgetArtists()
    const to = artists.find((x) => x.id === id) ?? artists[0]
    if (to && to.id !== id) navigate(`/artist/${encodeURIComponent(to.id)}`, { replace: true })
    else setData(await api.artist(id))
  }
  const restore = async (joint: { id: string; name: string }) => {
    setRenaming(true)
    try {
      await showInstead(await api.splitArtist(joint.id, []))
      toast(t('library.artists.restored', { name: joint.name }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setRenaming(false)
    }
  }
  return (
    <div className="page">
      {mobile && <MobileBack fallback="/artists" />}
      <div className={background ? 'artist-hero with-art' : 'artist-hero'}>
        {background && <img className="artist-backdrop" src={sized(background.url, 1600)} alt="" />}
        <Cover
          src={sized(a?.imageUrl || a?.coverUrl, 400)}
          low={sized(a?.imageUrl || a?.coverUrl, 300)}
          className="artist-hero-pic named"
          style={nameHue(a?.name ?? '')}
          fallback={a && [...a.name][0]}
          data-artist={id}
        />
        <div>
          {logo ? <img className="artist-logo" src={sized(logo.url, 800)} alt="" /> : <div className="page-sub">{t('library.artists.title')}</div>}
          <h1 className="page-title" style={{ fontSize: 44 }}>
            {a?.name ?? ' '}
          </h1>
          {a && aliases.length > 0 && (
            <div className="artist-aliases">
              <span className="faint">{t('library.artists.aliases')}</span>
              {aliases.map((n) =>
                canEdit ? (
                  <span key={n} className="name-chip">
                    <button
                      disabled={renaming}
                      title={t('library.artists.makeMain', { name: n })}
                      aria-label={t('library.artists.makeMain', { name: n })}
                      onClick={() => void saveNames(n, [a.name, ...aliases])}
                    >
                      {n}
                    </button>
                    <button
                      disabled={renaming}
                      title={t('library.artists.splitOff', { name: n })}
                      aria-label={t('library.artists.splitOff', { name: n })}
                      onClick={() =>
                        void saveNames(
                          a.name,
                          aliases.filter((x) => x !== n),
                          t('library.artists.splitDone', { name: n }),
                        )
                      }
                    >
                      <X size={14} />
                    </button>
                  </span>
                ) : (
                  <span key={n} className="name-chip plain">
                    {n}
                  </span>
                ),
              )}
            </div>
          )}
          {canEdit && !!a?.joint?.length && (
            <div className="artist-aliases">
              <span className="faint">{t('library.artists.joint')}</span>
              {a.joint.map((j) => (
                <span key={j.id} className="name-chip">
                  <button
                    disabled={renaming}
                    title={t('library.artists.restore', { name: j.name })}
                    aria-label={t('library.artists.restore', { name: j.name })}
                    onClick={() => void restore(j)}
                  >
                    {j.name}
                    <Undo2 size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="faint">{a ? artistCount(t, a) : ''}</div>
          <div className="album-actions">
            <button className="btn primary" onClick={() => void playAll(false)} disabled={!albumIds.length}>
              <Play size={16} fill="currentColor" /> {t('common.actions.playAll')}
            </button>
            <button className="btn" onClick={() => void playAll(true)} disabled={!albumIds.length}>
              <Shuffle size={16} /> {t('common.actions.shuffle')}
            </button>
            {canEdit && a && data && !splitBlocked(a) && (
              <button className="btn" onClick={() => setSplitting(true)}>
                <Split size={16} /> {t('library.artists.split')}
              </button>
            )}
          </div>
          {canEdit && a && data && <FanartPicker key={a.id} detail={data} onSaved={refreshArt} />}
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
      <SplitArtistDialog
        artist={splitting ? data?.artist : undefined}
        onClose={() => setSplitting(false)}
        onSplit={(artists) => {
          setSplitting(false)
          void showInstead(artists).catch((e) => toast((e as Error).message, 'error'))
        }}
      />
      <div className="agrid">
        {data?.albums.map((al, i) => (
          <AlbumCard key={al.id} album={al} index={i} source="artist" />
        ))}
      </div>
      {!!data?.songs.length && (
        <section className="artist-songs">
          {data.albums.length > 0 && <div className="section-title">{t('library.artists.otherSongs')}</div>}
          <SongRows songs={data.songs} source="artist" />
        </section>
      )}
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
    </div>
  )
}
