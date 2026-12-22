import { SongActions } from './SongActions'
import { useMobile } from '../lib/mobile'
import { motion } from 'motion/react'
import { AudioLines, ListPlus, ListStart, MicVocal, SquarePen } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { AlbumDetail, Song } from '../api/client'
import { useT } from '../i18n'
import { fmtTime } from '../lib/format'
import { springs } from '../lib/motion'
import { usePlayer } from '../store/player'
import { discTag } from '../packaging/liner'
import { Bars } from './QueuePanel'
import { SecondTitle } from './SecondTitle'

export function TrackList({ album, onPlay }: { album: AlbumDetail; onPlay: (s: Song) => void }) {
  const t = useT()
  const mobile = useMobile()
  const currentId = usePlayer((s) => s.queue[s.index]?.id)
  const playing = usePlayer((s) => s.playing)
  const P = usePlayer.getState()
  const navigate = useNavigate()
  let n = 0
  return (
    <div className="tracks">
      {album.discs.map((d) => (
        <div key={d.no} className="disc-block">
          {album.discs.length > 1 && (
            <div className="disc-head">
              <span className="disc-badge">{discTag(album, d)}</span>
              {d.title && <span className="muted">{d.title}</span>}
            </div>
          )}
          {d.extra && <div className="disc-silent faint">{t('packaging.extraDisc.noAudio')}</div>}
          {d.tracks.map((s) => {
            const i = n++
            const cur = s.id === currentId
            return (
              <motion.div
                key={s.id}
                className={'track' + (cur ? ' current' : '')}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...springs.settle, delay: 0.08 + Math.min(i, 18) * 0.016 }}
                onClick={() => (cur ? P.toggle() : onPlay(s))}
              >
                <span className="track-no">{cur ? <Bars playing={playing} /> : s.track || i + 1}</span>
                <span className="track-main">
                  <span className="track-title">{s.title}</span>
                  <SecondTitle song={s} className="track-second" />
                  {s.artist !== album.artist && (
                    <span className="track-artist" title={s.artist}>
                      {s.artist}
                    </span>
                  )}
                </span>
                {s.kind === 'instrumental' ? (
                  <span className="track-acc-badge" title={t('player.songKind.instrumentalTitle')}>
                    {t('player.songKind.instrumental')}
                  </span>
                ) : (
                  (s.kind === 'accompaniment' || s.isAccompaniment) && (
                    <span
                      className="track-acc-badge"
                      title={s.kind ? t('player.songKind.accompanimentTitle') : t('player.trackList.accompanimentTitle')}
                    >
                      {t('player.trackList.accompanimentBadge')}
                    </span>
                  )
                )}
                {s.accompanimentSongId && (
                  <span className="track-lyr" title={t('player.trackList.hasAccompanimentTitle')}>
                    <AudioLines size={13} />
                  </span>
                )}
                {s.hasLyrics && (
                  <span className="track-lyr" title={t('player.trackList.hasLyricsTitle')}>
                    <MicVocal size={13} />
                  </span>
                )}
                {!mobile && <span className="track-acts">
                  <button
                    className="icon-btn sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      P.playNext([s])
                    }}
                    aria-label={t('library.album.playNext')}
                  >
                    <ListStart size={15} />
                  </button>
                  <button
                    className="icon-btn sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      P.enqueue([s])
                    }}
                    aria-label={t('library.album.enqueue')}
                  >
                    <ListPlus size={15} />
                  </button>
                  {album.canEdit && (
                    <button
                      className="icon-btn sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate('/lyrics/' + encodeURIComponent(s.id))
                      }}
                      aria-label={t('lyrics.editor.edit', { title: s.title })}
                      title={t('lyrics.editor.open')}
                    >
                      <SquarePen size={15} />
                    </button>
                  )}
                </span>}
                <span className="track-dur">{fmtTime(s.duration)}</span>
                {mobile && <SongActions song={s} canEdit={album.canEdit} />}
              </motion.div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
