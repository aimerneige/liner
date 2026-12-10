import { motion } from 'motion/react'
import { AudioLines, ListPlus, ListStart, MicVocal } from 'lucide-react'
import type { AlbumDetail, Song } from '../api/client'
import { fmtTime } from '../lib/format'
import { usePlayer } from '../store/player'
import { Bars } from './QueuePanel'

export function TrackList({ album, onPlay }: { album: AlbumDetail; onPlay: (s: Song) => void }) {
  const currentId = usePlayer((s) => s.queue[s.index]?.id)
  const playing = usePlayer((s) => s.playing)
  const P = usePlayer.getState()
  let n = 0
  return (
    <div className="tracks">
      {album.discs.map((d) => (
        <div key={d.no} className="disc-block">
          {album.discs.length > 1 && (
            <div className="disc-head">
              <span className="disc-badge">DISC {d.no}</span>
              {d.title && <span className="muted">{d.title}</span>}
            </div>
          )}
          {d.tracks.map((s) => {
            const i = n++
            const cur = s.id === currentId
            return (
              <motion.div
                key={s.id}
                className={'track' + (cur ? ' current' : '')}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.2 + Math.min(i, 20) * 0.025, type: 'spring', stiffness: 300, damping: 30 }}
                onClick={() => (cur ? P.toggle() : onPlay(s))}
              >
                <span className="track-no">{cur ? <Bars playing={playing} /> : s.track || i + 1}</span>
                <span className="track-main">
                  <span className="track-title">{s.title}</span>
                  {s.artist !== album.artist && <span className="track-artist">{s.artist}</span>}
                </span>
                {s.isAccompaniment && (
                  <span className="track-acc-badge" title="已标记为伴奏音轨">
                    伴奏
                  </span>
                )}
                {s.accompanimentSongId && (
                  <span className="track-lyr" title="已关联伴奏音轨">
                    <AudioLines size={13} />
                  </span>
                )}
                {s.hasLyrics && (
                  <span className="track-lyr" title="已有歌词">
                    <MicVocal size={13} />
                  </span>
                )}
                <span className="track-acts">
                  <button
                    className="icon-btn sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      P.playNext([s])
                    }}
                    aria-label="下一首播放"
                  >
                    <ListStart size={15} />
                  </button>
                  <button
                    className="icon-btn sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      P.enqueue([s])
                    }}
                    aria-label="加入队列"
                  >
                    <ListPlus size={15} />
                  </button>
                </span>
                <span className="track-dur">{fmtTime(s.duration)}</span>
              </motion.div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
