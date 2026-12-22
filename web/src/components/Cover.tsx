import { useState, type CSSProperties } from 'react'

/** Pictures loaded before: shown at once when they come up again. */
const seen = new Set<string>()

/** Image that fades in once decoded, with a gradient placeholder. */
export function Cover({
  src,
  alt = '',
  className,
  style,
  fallback,
  low,
  'data-artist': artist,
}: {
  src?: string
  /** a smaller size of the same picture, shown meanwhile if it was loaded before */
  low?: string
  /** whose picture it is, to find it again on the artist's page (lib/pageTransition.ts) */
  'data-artist'?: string
  alt?: string
  className?: string
  style?: CSSProperties
  fallback?: string
}) {
  const [loaded, setLoaded] = useState(() => !!src && seen.has(src))
  // stays under the picture while that fades in
  const [standIn] = useState(() => (!loaded && low && low !== src && seen.has(low) ? low : undefined))
  // the src that failed, so that another one given later is tried again
  const [failed, setFailed] = useState<string>()
  return (
    <div className={'cover ' + (className ?? '')} style={style} data-artist={artist}>
      {standIn && <img src={standIn} alt="" className="in stand-in" decoding="sync" draggable={false} />}
      {src && src !== failed ? (
        <img
          src={src}
          alt={alt}
          loading={loaded ? 'eager' : 'lazy'}
          decoding={loaded ? 'sync' : 'async'}
          draggable={false}
          className={loaded ? 'in' : ''}
          onLoad={() => {
            seen.add(src)
            setLoaded(true)
          }}
          onError={() => setFailed(src)}
        />
      ) : (
        <div className="cover-fallback">{fallback}</div>
      )}
    </div>
  )
}
