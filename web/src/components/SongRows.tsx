import { Link } from 'react-router-dom'
import { sized, type Song } from '../api/client'
import { fmtTime } from '../lib/format'
import { useMobile } from '../lib/mobile'
import { playAlbum } from './AlbumCard'
import { Cover } from './Cover'
import { SongActions } from './SongActions'

/** Songs of several albums; a click plays the song's album from there. */
export function SongRows({ songs, source }: { songs: Song[]; source: 'search' | 'artist' }) {
  const mobile = useMobile()
  return (
    <div className="song-rows">
      {songs.map((s) => (
        <div key={s.id} className="song-row" onClick={() => void playAlbum(s.albumId, { from: s, source })}>
          <Cover src={sized(s.coverUrl, 80)} className="song-row-cover" />
          <div className="song-row-main">
            <div className="song-row-title">{s.title}</div>
            <div className="faint song-row-sub">
              {s.artist} ·{' '}
              {mobile ? (
                s.album
              ) : (
                <Link to={`/album/${s.albumId}`} onClick={(e) => e.stopPropagation()}>
                  {s.album}
                </Link>
              )}
            </div>
          </div>
          <span className="faint">{fmtTime(s.duration)}</span>
          {mobile && <SongActions song={s} showAlbum />}
        </div>
      ))}
    </div>
  )
}
