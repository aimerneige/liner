import { AnimatePresence, motion } from 'motion/react'
import { BookOpen, FlipHorizontal2, Heart, ListPlus, ListStart, Package, PackageOpen, Pencil, Play, Shuffle, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, sized, type Album, type AlbumDetail, type Song } from '../api/client'
import { AlbumEditor } from '../components/AlbumEditor'
import { BookletReader } from '../components/BookletReader'
import { JewelCase, type CaseView } from '../components/JewelCase'
import { TrackList } from '../components/TrackList'
import { albumCache } from '../lib/cache'
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/color'
import { fmtLong } from '../lib/format'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import './album.css'

export default function AlbumPage() {
  const { id = '' } = useParams()
  const [summary] = useState<Album | undefined>(() => albumCache.get(id))
  const [album, setAlbum] = useState<AlbumDetail>()
  const [error, setError] = useState('')
  const [view, setView] = useState<CaseView>('closed')
  const [entering, setEntering] = useState(true)
  const [discNo, setDiscNo] = useState(1)
  const [booklet, setBooklet] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [autoBusy, setAutoBusy] = useState(false)
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE)
  const [caseH, setCaseH] = useState(300)
  const stageRef = useRef<HTMLDivElement>(null)
  const playingAlbum = usePlayer((s) => s.queue[s.index]?.albumId === id)
  const isPlaying = usePlayer((s) => s.playing)
  const currentDisc = usePlayer((s) => (s.queue[s.index]?.albumId === id ? s.queue[s.index].discNumber : 0))

  const load = async () => {
    try {
      const d = await api.album(id)
      setAlbum(d)
      albumCache.set(id, d)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    setAlbum(undefined)
    setError('')
    void load()
    // land flat (shared cover morph), then tilt, then open the lid
    setEntering(true)
    setView('closed')
    const t1 = setTimeout(() => setEntering(false), 520)
    const t2 = setTimeout(() => setView((v) => (v === 'closed' ? 'open' : v)), 1150)
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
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

  // size the case to the stage column
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width
      setCaseH(Math.max(150, Math.min(360, (w / 2.272) * 0.96, window.innerHeight * 0.42)))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (currentDisc) setDiscNo(currentDisc)
  }, [currentDisc])

  const songs = useMemo(() => album?.discs.flatMap((d) => d.tracks) ?? [], [album])
  const P = usePlayer.getState()

  const playFrom = (s: Song) => P.playList(songs, Math.max(0, songs.indexOf(s)))
  const playDisc = () => {
    const first = songs.findIndex((s) => s.discNumber === discNo)
    if (playingAlbum) P.toggle()
    else P.playList(songs, Math.max(0, first))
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
      toast(`自动匹配完成：新增 ${saved} 首${miss ? `，${miss} 首未找到` : ''}`, saved ? 'success' : 'info')
      await load()
      if (playingAlbum) await P.reloadLyrics()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setAutoBusy(false)
    }
  }

  const disc = album?.discs.find((d) => d.no === discNo)
  const firstPage = album?.booklet[0]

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
        <div className="empty">无法加载专辑：{error}</div>
      ) : (
        <div className="album-layout">
          <section className="album-stage" ref={stageRef}>
            {base && (
              <JewelCase
                height={caseH}
                view={view}
                entering={entering}
                albumId={id}
                cover={cover}
                back={album?.backUrl}
                spine={album?.spineUrl}
                discArt={disc?.artUrl}
                title={base.name}
                artist={base.artist}
                color={base.color}
                ink={base.ink}
                spinning={playingAlbum && isPlaying && currentDisc === discNo}
                onDisc={playDisc}
                onLid={() => setView((v) => (v === 'open' ? 'closed' : 'open'))}
                inside={
                  <button className="liner-inside" onClick={() => setBooklet(0)} aria-label="打开歌词本">
                    {firstPage?.imageUrl ? (
                      <img src={firstPage.imageUrl} alt="" />
                    ) : (
                      <div className="liner-print">
                        <div className="liner-print-title">{base.name}</div>
                        <div className="liner-print-artist">{base.artist}</div>
                        <ol>
                          {songs.slice(0, 14).map((s) => (
                            <li key={s.id}>{s.title}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </button>
                }
              />
            )}
            <div className="case-controls">
              <button className="btn sm ghost" onClick={() => setView(view === 'open' ? 'closed' : 'open')}>
                {view === 'open' ? <Package size={15} /> : <PackageOpen size={15} />}
                {view === 'open' ? '合上' : '打开'}
              </button>
              <button className="btn sm ghost" onClick={() => setView(view === 'back' ? 'closed' : 'back')}>
                <FlipHorizontal2 size={15} /> {view === 'back' ? '正面' : '背面'}
              </button>
              <button className="btn sm ghost" onClick={() => setBooklet(0)} disabled={!album}>
                <BookOpen size={15} /> 歌词本{album?.booklet.length ? ` · ${album.booklet.length}` : ''}
              </button>
            </div>
            {album && album.discs.length > 1 && (
              <div className="disc-pick">
                {album.discs.map((d) => (
                  <button key={d.no} className={d.no === discNo ? 'on' : ''} onClick={() => setDiscNo(d.no)}>
                    DISC {d.no}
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
                {base?.artistId ? <Link to={`/artist/${base.artistId}`}>{base.artist}</Link> : base?.artist}
              </div>
              {album && (
                <div className="album-stats faint">
                  {songs.length} 首 · {fmtLong(album.duration)}
                  {album.discs.length > 1 && ` · ${album.discs.length} 张碟`}
                </div>
              )}
              <div className="album-actions">
                <button className="btn primary" onClick={() => songs.length && P.playList(songs)} disabled={!songs.length}>
                  <Play size={16} fill="currentColor" /> 播放
                </button>
                <button className="btn" onClick={() => songs.length && P.playList(songs, 0, { shuffle: true })} disabled={!songs.length}>
                  <Shuffle size={16} /> 随机
                </button>
                <button className={'icon-btn' + (album?.starred ? ' on' : '')} onClick={() => void toggleStar()} aria-label="收藏">
                  <Heart size={18} fill={album?.starred ? 'currentColor' : 'none'} />
                </button>
                <button className="icon-btn" onClick={() => P.playNext(songs)} disabled={!songs.length} aria-label="下一首播放">
                  <ListStart size={18} />
                </button>
                <button className="icon-btn" onClick={() => P.enqueue(songs)} disabled={!songs.length} aria-label="加入队列">
                  <ListPlus size={18} />
                </button>
                {album?.canEdit && (
                  <>
                    <span className="spacer" />
                    <button className="btn ghost sm" onClick={() => void autoLyrics()} disabled={autoBusy}>
                      {autoBusy ? <span className="spinner" /> : <Sparkles size={15} />} 匹配歌词
                    </button>
                    <button className="btn ghost sm" onClick={() => setEditing(true)}>
                      <Pencil size={15} /> 编辑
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
                <div className="section-title">Liner notes</div>
                <p>{album.notes}</p>
              </motion.div>
            )}
          </section>
        </div>
      )}

      <AnimatePresence>
        {booklet !== null && album && <BookletReader album={album} start={booklet} onClose={() => setBooklet(null)} />}
      </AnimatePresence>
      <AnimatePresence>
        {editing && album && (
          <AlbumEditor
            album={album}
            onClose={() => setEditing(false)}
            onChanged={(d) => {
              setAlbum(d)
              albumCache.set(d.id, d)
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
