import { motion } from 'motion/react'
import { memo, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { sized, type Album } from '../api/client'
import { albumCache, getSpineColor, setSpineColor } from '../lib/cache'
import { extractPalette, mix } from '../lib/color'
import { hashColor } from '../lib/format'
import { usePlayer } from '../store/player'

/** Lazily derive a spine colour from the cover the first time it scrolls into view. */
function useSpineColor(album: Album, ref: React.RefObject<HTMLElement | null>) {
  const [c, setC] = useState<[string, string] | undefined>(() =>
    album.color ? [album.color, album.ink || '#f5f3ee'] : getSpineColor(album.id),
  )
  useEffect(() => {
    if (c || !album.coverUrl || !ref.current) return
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      try {
        const p = await extractPalette(sized(album.coverUrl, 64)!)
        const bg = mix(p.dominant, '#000000', 0.12)
        const pair: [string, string] = [bg, p.isDark ? mix(p.light, '#ffffff', 0.4) : '#15131a']
        setSpineColor(album.id, pair)
        setC(pair)
      } catch {
        /* keep hash colour */
      }
    })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [album, c, ref])
  return c
}

const Spine = memo(function Spine({ album, index }: { album: Album; index: number }) {
  const ref = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  const colors = useSpineColor(album, ref)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const [pulled, setPulled] = useState(false)
  const bg = colors?.[0] ?? hashColor(album.id)
  const ink = colors?.[1] ?? '#f5f3ee'
  // vary thickness slightly by track count: singles are slim, box sets thick
  const w = 26 + Math.min(10, Math.max(0, album.songCount - 8) * 0.6)
  return (
    <motion.button
      ref={ref}
      className={'spine' + (nowAlbum === album.id ? ' playing' : '')}
      style={{ '--sbg': bg, '--sink': ink, width: w } as CSSProperties}
      initial={{ opacity: 0, y: 30 }}
      animate={pulled ? { y: -60, z: 80, rotateX: -8, opacity: 0 } : { opacity: 1, y: 0 }}
      transition={pulled ? { duration: 0.32, ease: [0.4, 0, 0.2, 1] } : { delay: Math.min(index, 40) * 0.012, type: 'spring', stiffness: 260, damping: 24 }}
      onClick={() => {
        albumCache.set(album.id, album)
        setPulled(true)
        setTimeout(() => navigate(`/album/${album.id}`), 260)
      }}
      title={`${album.artist} — ${album.name}`}
    >
      {album.spineUrl ? (
        <img src={album.spineUrl} alt="" />
      ) : (
        <span className="spine-text">
          <b>{album.name}</b>
          <i>{album.artist}</i>
        </span>
      )}
      <span className="spine-gloss" />
    </motion.button>
  )
})

export function Shelf({ albums }: { albums: Album[] }) {
  return (
    <div className="shelf">
      <div className="shelf-row">
        {albums.map((a, i) => (
          <Spine key={a.id} album={a} index={i} />
        ))}
      </div>
    </div>
  )
}
