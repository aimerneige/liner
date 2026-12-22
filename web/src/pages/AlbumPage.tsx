import { MobileBack } from '../components/MobileNavigation'
import { MobileSheet } from '../components/MobileSheet'
import { QueueActions } from '../components/SongActions'
import { useMobile } from '../lib/mobile'
import { AnimatePresence, motion } from 'motion/react'
import { Archive, BookOpen, Download, Ellipsis, FileAudio, FileText, FolderSync, Gift, Heart, Pause, ListPlus, ListStart, Pencil, Play, Rotate3d, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, sized, tagsApi, type Album, type AlbumDetail, type Song } from '../api/client'
import { BookletReader } from '../components/BookletReader'
import { ExtrasViewer } from '../components/ExtrasViewer'
import { CaseInspector } from '../components/CaseInspector'
import { ArtistLinks } from '../components/ArtistLinks'
import { Cover } from '../components/Cover'
import { Disc } from '../components/Disc'
import { ReleaseCredits } from '../components/ReleaseCredits'
import { TrackList } from '../components/TrackList'
import { AlbumLyricsDialog } from './lyrics/AlbumLyricsDialog'
import { WritebackDialog } from './WritebackDialog'
import { useI18n } from '../i18n'
import { albumDates } from '../lib/releaseDate'
import { DigitalMark } from '../components/DigitalMark'
import { discTag, recordableLabel } from '../packaging/liner'
import { albumCache } from '../lib/cache'
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/color'
import { shownExtras } from '../lib/extras'
import { fmtLong } from '../lib/format'
import { springs } from '../lib/motion'
import { Pop } from '../components/Pop'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import './album.css'

export default function AlbumPage() {
  const { t, locale } = useI18n()
  const mobile = useMobile()
  const [more, setMore] = useState(false)
  const close = () => setMore(false)
  const { id = '' } = useParams()
  const [summary] = useState<Album | undefined>(() => albumCache.get(id))
  const [album, setAlbum] = useState<AlbumDetail>()
  const [error, setError] = useState('')
  const [discNo, setDiscNo] = useState(1)
  const [booklet, setBooklet] = useState<number | null>(null)
  const [extrasOpen, setExtrasOpen] = useState(false)
  const [inspect, setInspect] = useState(false)
  const [lyricsOpen, setLyricsOpen] = useState(false)
  const [writeback, setWriteback] = useState(false)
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
  const extras = shownExtras(album)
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

  // the tag editor, in the folder that holds the album's files
  const openFiles = async () => {
    setMore(false)
    try {
      const { folder } = await tagsApi.albumFolder(id)
      navigate('/tags' + (folder ? '?p=' + encodeURIComponent(folder) : ''), { state: { back: `/album/${encodeURIComponent(id)}` } })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  // Keep the label on the sliding disc consistent with the one in the case.
  const discArt =
    (base && recordableLabel(base, discNo)) ??
    sized(album ? album.discs.find((d) => d.no === discNo)?.artUrl : summary?.discUrl, 800) ??
    sized(album?.discs[0]?.artUrl, 800) ?? sized(base?.coverUrl, 500)

  return (
    <div className="page album-page" style={{ '--al-a': palette.vibrant, '--al-b': palette.dominant } as React.CSSProperties}>
      <div className="album-tint" />
      {mobile && (
        <div className="album-top">
          <MobileBack />
          <span className="spacer" />
          <button className="icon-btn" aria-label={t('library.album.inspect360')} disabled={!base} onClick={() => setInspect(true)}>
            <Rotate3d size={21} />
          </button>
          <button className="icon-btn" aria-label={t('library.album.booklet')} disabled={!album} onClick={() => setBooklet(0)}>
            <BookOpen size={20} />
          </button>
          {extras.length > 0 && (
            <button className="icon-btn" aria-label={t('packaging.extras.title')} onClick={() => setExtrasOpen(true)}>
              <Gift size={20} />
            </button>
          )}
          <button className="icon-btn" aria-label={t('common.actions.more')} disabled={!album} onClick={() => setMore(true)}>
            <Ellipsis />
          </button>
          <AnimatePresence>
          {more && album && (
            <MobileSheet title={album.name} onClose={close}>
              <QueueActions songs={songs} onClose={close} />
              <button className="sheet-action" onClick={() => navigate(`/cabinet?open=${encodeURIComponent(id)}`)}>
                <Archive />
                {t('library.album.viewInCabinet')}
              </button>
              {album.canEdit && (
                <>
                  <button
                    className="sheet-action"
                    onClick={() => {
                      close()
                      setLyricsOpen(true)
                    }}
                  >
                    <FileText />
                    {t('lyrics.album.title')}
                  </button>
                  <button className="sheet-action" onClick={() => navigate(`/album/${encodeURIComponent(id)}/edit`)}>
                    <Pencil />
                    {t('common.actions.edit')}
                  </button>
                </>
              )}
              {album.canEdit && (
                <a className="sheet-action" href={api.albumExportUrl(id)} download onClick={() => setMore(false)}>
                  <Download />
                  {t('library.album.export')}
                </a>
              )}
              {album.canEditFiles && (
                <>
                  <button className="sheet-action" onClick={() => void openFiles()}>
                    <FileAudio />
                    {t('library.album.musicFiles')}
                  </button>
                  <button
                    className="sheet-action"
                    onClick={() => {
                      setMore(false)
                      setWriteback(true)
                    }}
                  >
                    <FolderSync />
                    {t('library.album.writeback')}
                  </button>
                </>
              )}
            </MobileSheet>
          )}
          </AnimatePresence>
        </div>
      )}
      {error ? (
        <div className="empty">{t('library.album.loadError', { error })}</div>
      ) : (
        <div className="album-layout">
          <section className="album-stage">
            {base && (
              <div className={'acard-art album-sleeve' + (playingAlbum && isPlaying ? ' playing' : '')} data-album={id}>
                <div className="acard-disc">
                  {/* the next disc: this one goes back into the sleeve first */}
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={discNo}
                      className="album-disc"
                      initial={{ x: '-34%' }}
                      animate={{ x: 0, transition: springs.settle }}
                      exit={{ x: '-34%', transition: { duration: 0.16, ease: 'easeIn' } }}
                    >
                      <Disc art={discArt} size="100%" onClick={songs.length ? playDisc : undefined} label={t('library.album.playDisc')} />
                    </motion.div>
                  </AnimatePresence>
                </div>
                <div className="acard-cover">
                  <Cover src={cover} low={sized(base.coverUrl, 400)} alt={base.name} fallback={base.name} />
                </div>
              </div>
            )}
            {!mobile && (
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
                {extras.length > 0 && (
                  <button className="btn sm ghost" onClick={() => setExtrasOpen(true)}>
                    <Gift size={15} /> {t('packaging.extras.title')} · {extras.length}
                  </button>
                )}
              </div>
            )}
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
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...springs.settle, delay: 0.06 }}
            >
              <div className="album-kicker">
                {base?.genre && <span>{base.genre}</span>}
                {!!(base?.year || base?.releaseDate) && <span>{albumDates(base, locale, (date) => t('library.released', { date }))}</span>}
                {base?.digital && <DigitalMark />}
              </div>
              <h1 className="album-title">{base?.name ?? ' '}</h1>
              <div className="album-artist">{base && <ArtistLinks album={base} />}</div>
              {album && (
                <div className="album-stats faint">
                  {t('library.album.stats', { songs: songs.length, duration: fmtLong(album.duration) })}
                  {album.discs.length > 1 && ` · ${t('library.album.discCount', { count: album.discs.length })}`}
                </div>
              )}
              <div className="album-actions">
                {mobile && playingAlbum ? (
                  <button className="btn primary" onClick={P.toggle}>
                    {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
                    {t(isPlaying ? 'common.actions.pause' : 'common.actions.play')}
                  </button>
                ) : (
                  <button
                    className="btn primary"
                    onClick={() => songs.length && P.playList(songs, 0, { source: 'album' })}
                    disabled={!songs.length}
                  >
                    <Play size={16} fill="currentColor" /> {t('common.actions.play')}
                  </button>
                )}
                <button
                  className="btn"
                  onClick={() => songs.length && P.playList(songs, 0, { shuffle: true, source: 'album' })}
                  disabled={!songs.length}
                >
                  <Shuffle size={16} /> {t('common.actions.shuffle')}
                </button>
                {album?.canEdit && (
                  <button
                    className={'icon-btn' + (album.starred ? ' on' : '')}
                    onClick={() => void toggleStar()}
                    aria-label={t('library.album.star')}
                  >
                    <Pop on={album.starred}>
                      <Heart size={18} fill={album.starred ? 'currentColor' : 'none'} />
                    </Pop>
                  </button>
                )}
                {!mobile && (
                  <>
                    <button
                      className="icon-btn"
                      onClick={() => P.playNext(songs)}
                      disabled={!songs.length}
                      aria-label={t('library.album.playNext')}
                    >
                      <ListStart size={18} />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => P.enqueue(songs)}
                      disabled={!songs.length}
                      aria-label={t('library.album.enqueue')}
                    >
                      <ListPlus size={18} />
                    </button>
                    {album?.canEdit && (
                      <span className="album-tools">
                        <button className="btn ghost sm" onClick={() => setLyricsOpen(true)}>
                          <FileText size={15} /> {t('lyrics.album.button')}
                        </button>
                        <button className="btn ghost sm" onClick={() => navigate(`/album/${encodeURIComponent(id)}/edit`)}>
                          <Pencil size={15} /> {t('common.actions.edit')}
                        </button>
                        <a className="icon-btn" href={api.albumExportUrl(id)} download aria-label={t('library.album.export')} title={t('library.album.exportHint')}>
                          <Download size={18} />
                        </a>
                        {album.canEditFiles && (
                          <>
                            <button
                              className="icon-btn"
                              onClick={() => void openFiles()}
                              aria-label={t('library.album.musicFiles')}
                              title={t('library.album.musicFiles')}
                            >
                              <FileAudio size={18} />
                            </button>
                            <button
                              className="icon-btn"
                              onClick={() => setWriteback(true)}
                              aria-label={t('library.album.writeback')}
                              title={t('library.album.writebackHint')}
                            >
                              <FolderSync size={18} />
                            </button>
                          </>
                        )}
                      </span>
                    )}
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
            {album?.releaseId && <ReleaseCredits album={album} />}
          </section>
        </div>
      )}

      <AnimatePresence>
        {booklet !== null && album && <BookletReader album={album} start={booklet} lookFrom="album" onClose={() => setBooklet(null)} />}
        {extrasOpen && album && <ExtrasViewer album={album} onClose={() => setExtrasOpen(false)} />}
        {lyricsOpen && album && (
          <AlbumLyricsDialog albumId={album.id} title={album.name} onClose={() => setLyricsOpen(false)} onChanged={() => void load()} />
        )}
        {writeback && album && (
          <WritebackDialog albumId={album.id} title={album.name} onClose={() => setWriteback(false)} onDone={() => void load()} />
        )}
        {inspect && base && <CaseInspector album={album ?? base} initialDiscNo={discNo} lookFrom="album" onClose={() => setInspect(false)} />}
      </AnimatePresence>
    </div>
  )
}
