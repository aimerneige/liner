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
  const [failed, setFailed] = useState(false)
  return (
    <div className={'cover ' + (className ?? '')} style={style}>
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={loaded ? 'in' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="cover-fallback">{fallback}</div>
      )}
    </div>
  )
}
