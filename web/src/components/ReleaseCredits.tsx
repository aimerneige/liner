import { useEffect, useMemo, useState } from 'react'
import { api, type AlbumDetail, type Release } from '../api/client'
import { useT } from '../i18n'
import { creditLines } from '../lib/release'
import { releaseFacts } from './ReleaseTools'

/** The catalogue number, label and credits of the release the album was matched to. */
export function ReleaseCredits({ album }: { album: AlbumDetail }) {
  const t = useT()
  const [release, setRelease] = useState<Release | null>(null)
  useEffect(() => {
    setRelease(null)
    if (!album.releaseId) return
    const ctl = new AbortController()
    // extra information: without it the page is complete
    api.release(album.id, ctl.signal).then(setRelease, () => {})
    return () => ctl.abort()
  }, [album.id, album.releaseId])
  const lines = useMemo(() => (release ? creditLines(album, release.songs) : []), [album, release])
  if (!release) return null
  return (
    <div className="album-notes album-credits">
      <div className="section-title">{t('packaging.release.credits')}</div>
      {lines.length > 0 && (
        <dl>
          {lines.map((l) => (
            <div key={l.role}>
              <dt>{t(`packaging.release.roles.${l.role}`)}</dt>
              <dd>
                {l.people.map((p) => (
                  <span key={p.name}>
                    {p.name}
                    {p.tracks && <small className="faint"> {p.tracks}</small>}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="faint">{releaseFacts(release)}
        {release.discogs && <> · <a href={release.discogs} target="_blank" rel="noreferrer">Discogs ↗</a></>}
      </div>
    </div>
  )
}
