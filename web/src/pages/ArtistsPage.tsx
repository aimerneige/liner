import { motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, sized, type Artist } from '../api/client'
import { Cover } from '../components/Cover'
import { toast } from '../store/ui'

let cached: Artist[] | null = null

export default function ArtistsPage() {
  const [artists, setArtists] = useState<Artist[] | null>(cached)
  const [filter, setFilter] = useState('')
  useEffect(() => {
    api
      .artists()
      .then((r) => {
        cached = r.artists
        setArtists(r.artists)
      })
      .catch((e) => toast((e as Error).message, 'error'))
  }, [])
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return (artists ?? []).filter((a) => !f || a.name.toLowerCase().includes(f))
  }, [artists, filter])

  return (
    <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="page-head">
        <h1 className="page-title">艺术家</h1>
        <span className="spacer" />
        <input className="input" style={{ width: 220 }} placeholder="筛选…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="artist-grid">
        {shown.map((a, i) => (
          <motion.div
            key={a.id}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: Math.min(i, 30) * 0.015, type: 'spring', stiffness: 300, damping: 26 }}
          >
            <Link to={`/artist/${a.id}`} className="artist-card">
              <Cover src={a.imageUrl || sized(a.coverUrl, 300)} className="artist-pic" fallback={a.name.slice(0, 1)} />
              <div className="artist-name">{a.name}</div>
              <div className="faint" style={{ fontSize: 12.5 }}>
                {a.albumCount} 张专辑
              </div>
            </Link>
          </motion.div>
        ))}
      </div>
      {artists && !shown.length && <div className="empty">没有匹配的艺术家</div>}
    </motion.div>
  )
}
