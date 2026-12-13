import { useState, type CSSProperties } from 'react'

/** Image that fades in once decoded, with a gradient placeholder. */
export function Cover({
  src,
  alt = '',
  className,
  style,
  fallback,
}: {
  src?: string
  alt?: string
  className?: string
  style?: CSSProperties
  fallback?: string
}) {
  const [loaded, setLoaded] = useState(false)
  // the src that failed, so that another one given later is tried again
  const [failed, setFailed] = useState<string>()
  return (
    <div className={'cover ' + (className ?? '')} style={style}>
      {src && src !== failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={loaded ? 'in' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(src)}
        />
      ) : (
        <div className="cover-fallback">{fallback}</div>
      )}
    </div>
  )
}
