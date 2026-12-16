import { AnimatePresence, motion } from 'motion/react'
import { Archive, BookOpen, Heart, ListPlus, ListStart, Pencil, Play, Rotate3d, Shuffle, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, sized, type Album, type AlbumDetail, type Song } from '../api/client'
import { BookletReader } from '../components/BookletReader'
import { CaseInspector } from '../components/CaseInspector'
import { ArtistLinks } from '../components/ArtistLinks'
import { Cover } from '../components/Cover'
import { Disc } from '../components/Disc'
import { TrackList } from '../components/TrackList'
import { useT } from '../i18n'
import { discTag } from '../packaging/liner'
import { albumCache } from '../lib/cache'
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/color'
import { fmtLong } from '../lib/format'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import './album.css'

export default function AlbumPage() {
  const t = useT()
  const { id = '' } = useParams()
  const [summary] = useState<Album | undefined>(() => albumCache.get(id))
  const [album, setAlbum] = useState<AlbumDetail>()
  const [error, setError] = useState('')
  const [discNo, setDiscNo] = useState(1)
  const [booklet, setBooklet] = useState<number | null>(null)
  const [inspect, setInspect] = useState(false)
  const [autoBusy, setAutoBusy] = useState(false)
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE)
  const navigate = useNavigate()
  const playingAlbum = usePlayer((s) => s.queue[s.index]?.albumId === id)
  const isPlaying = usePlayer((s) => s.playing)
  const currentDisc = usePlayer((s) => (s.queue[s.index]?.albumId === id ? s.queue[s.index].discNumber : 0))

  const load = async () => {
    try {
      const d = await api.album(id)
      setAlbum(d)
      albumCache.set(id, d)
      usePlayer.getState().syncSongDetails(d.discs.flatMap((disc) => disc.tracks))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    setAlbum(undefined)
    setError('')
    void load()
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const base = album ?? summary
  const cover = sized(base?.coverUrl, 900)

  useEffect(() => {
    if (!base?.coverUrl) return
    extractPalette(sized(base.coverUrl, 200)!)
      .then(setPalette)
      .catch(() => {})
  }, [base?.coverUrl])

  useEffect(() => {
    if (currentDisc) setDiscNo(currentDisc)
  }, [currentDisc])

  const songs = useMemo(() => album?.discs.flatMap((d) => d.tracks) ?? [], [album])
  const P = usePlayer.getState()

  const playFrom = (s: Song) => P.playList(songs, Math.max(0, songs.indexOf(s)), { source: 'album' })
  const playDisc = () => {
    const first = songs.findIndex((s) => s.discNumber === discNo)
    if (playingAlbum) P.toggle()
    else P.playList(songs, Math.max(0, first), { source: 'album' })
  }

  const toggleStar = async () => {
    if (!album) return
    try {
      await api.star(album.id, !album.starred)
      setAlbum({ ...album, starred: !album.starred })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const autoLyrics = async () => {
    if (!album) return
    setAutoBusy(true)
    try {
      const r = await api.autoAlbumLyrics(album.id)
      const saved = r.results.filter((x) => x.status === 'saved').length
      const miss = r.results.filter((x) => x.status === 'nomatch' || x.status === 'error').length
      toast(
        miss
          ? t('library.album.autoLyricsDoneWithMiss', { saved, miss })
          : t('library.album.autoLyricsDone', { saved }),
        saved ? 'success' : 'info',
      )
      await load()
      if (playingAlbum) await P.reloadLyrics()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setAutoBusy(false)
    }
  }

  // the disc that slides out of the sleeve: its uploaded label, else the cover
  const discArt =
    album?.discs.find((d) => d.no === discNo)?.artUrl ?? (album ? album.discs[0]?.artUrl : summary?.discUrl) ?? sized(base?.coverUrl, 500)

  return (
    <motion.div
      className="page album-page"
      style={{ '--al-a': palette.vibrant, '--al-b': palette.dominant } as React.CSSProperties}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <div className="album-tint" />
      {error ? (
        <div className="empty">{t('library.album.loadError', { error })}</div>
      ) : (
        <div className="album-layout">
          <section className="album-stage">
            {base && (
              <div className={'acard-art album-sleeve' + (playingAlbum && isPlaying ? ' playing' : '')}>
                <div className="acard-disc">
                  <Disc art={discArt} size="100%" onClick={songs.length ? playDisc : undefined} label={t('library.album.playDisc')} />
                </div>
                <div className="acard-cover">
                  <Cover src={cover} alt={base.name} fallback={base.name} />
                </div>
              </div>
            )}
            <div className="case-controls">
              <button className="btn sm ghost" onClick={() => setInspect(true)} disabled={!base}>
                <Rotate3d size={15} /> {t('library.album.inspect360')}
              </button>
              <button className="btn sm ghost" onClick={() => navigate(`/cabinet?open=${encodeURIComponent(id)}`)}>
                <Archive size={15} /> {t('library.album.viewInCabinet')}
              </button>
              <button className="btn sm ghost" onClick={() => setBooklet(0)} disabled={!album}>
                <BookOpen size={15} /> {t('library.album.booklet')}
                {album?.booklet.length ? ` · ${album.booklet.length}` : ''}
              </button>
            </div>
            {album && album.discs.length > 1 && (
              <div className="disc-pick">
                {album.discs.map((d) => (
                  <button key={d.no} className={d.no === discNo ? 'on' : ''} onClick={() => setDiscNo(d.no)}>
                    {discTag(album, d)}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="album-info">
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, type: 'spring', stiffness: 200, damping: 24 }}>
              <div className="album-kicker">
                {base?.genre && <span>{base.genre}</span>}
                {base?.year ? <span>{base.year}</span> : null}
              </div>
              <h1 className="album-title">{base?.name ?? ' '}</h1>
              <div className="album-artist">
                {base && <ArtistLinks album={base} />}
              </div>
              {album && (
                <div className="album-stats faint">
                  {t('library.album.stats', { songs: songs.length, duration: fmtLong(album.duration) })}
                  {album.discs.length > 1 && ` · ${t('library.album.discCount', { count: album.discs.length })}`}
                </div>
              )}
              <div className="album-actions">
                <button className="btn primary" onClick={() => songs.length && P.playList(songs, 0, { source: 'album' })} disabled={!songs.length}>
                  <Play size={16} fill="currentColor" /> {t('common.actions.play')}
                </button>
                <button className="btn" onClick={() => songs.length && P.playList(songs, 0, { shuffle: true, source: 'album' })} disabled={!songs.length}>
                  <Shuffle size={16} /> {t('common.actions.shuffle')}
                </button>
                {album?.canEdit && (
                  <button className={'icon-btn' + (album.starred ? ' on' : '')} onClick={() => void toggleStar()} aria-label={t('library.album.star')}>
                    <Heart size={18} fill={album.starred ? 'currentColor' : 'none'} />
                  </button>
                )}
                <button className="icon-btn" onClick={() => P.playNext(songs)} disabled={!songs.length} aria-label={t('library.album.playNext')}>
                  <ListStart size={18} />
                </button>
                <button className="icon-btn" onClick={() => P.enqueue(songs)} disabled={!songs.length} aria-label={t('library.album.enqueue')}>
                  <ListPlus size={18} />
                </button>
                {album?.canEdit && (
                  <>
                    <span className="spacer" />
                    <button className="btn ghost sm" onClick={() => void autoLyrics()} disabled={autoBusy}>
                      {autoBusy ? <span className="spinner" /> : <Sparkles size={15} />} {t('library.album.matchLyrics')}
                    </button>
                    <button className="btn ghost sm" onClick={() => navigate(`/album/${encodeURIComponent(id)}/edit`)}>
                      <Pencil size={15} /> {t('common.actions.edit')}
                    </button>
                  </>
                )}
              </div>
            </motion.div>

            {album ? (
              <TrackList album={album} onPlay={playFrom} />
            ) : (
              <div className="tracks">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="skel" style={{ height: 44, margin: '6px 0' }} />
                ))}
              </div>
            )}
            {album?.notes && (
              <motion.div className="album-notes" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="section-title">{t('library.album.linerNotes')}</div>
                <p>{album.notes}</p>
              </motion.div>
            )}
          </section>
        </div>
      )}

      <AnimatePresence>
        {booklet !== null && album && <BookletReader album={album} start={booklet} lookFrom="album" onClose={() => setBooklet(null)} />}
        {inspect && base && <CaseInspector album={album ?? base} initialDiscNo={discNo} lookFrom="album" onClose={() => setInspect(false)} />}
      </AnimatePresence>
    </motion.div>
  )
}
