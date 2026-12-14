import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import type { Album } from '../api/client'
import { creditParts } from '../lib/credit'

/** the album's artist as credited, each artist named in it linking to their page */
export function ArtistLinks({ album }: { album: Album }) {
  const artists = album.artists ?? [{ id: album.artistId, name: album.artist }]
  return creditParts(album.artist, artists).map((p, i) =>
    p.id ? (
      <Link key={i} to={`/artist/${encodeURIComponent(p.id)}`}>
        {p.text}
      </Link>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    ),
  )
}
