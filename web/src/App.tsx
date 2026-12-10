import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { Archive, Disc3, LogOut, Mic2, Search as SearchIcon, Users } from 'lucide-react'
import { useEffect } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { onUnauthorized } from './api/client'
import { NowPlaying } from './components/NowPlaying'
import { PlayerBar } from './components/PlayerBar'
import { Toasts } from './components/Toasts'
import CabinetPage from './pages/CabinetPage'
import AlbumPage from './pages/AlbumPage'
import AlbumEditPage from './pages/AlbumEditPage'
import ArtistPage from './pages/ArtistPage'
import ArtistsPage from './pages/ArtistsPage'
import LibraryPage from './pages/LibraryPage'
import LoginPage from './pages/LoginPage'
import SearchPage from './pages/SearchPage'
import { usePlayer } from './store/player'
import { useUI } from './store/ui'

const NAV = [
  { to: '/', label: '专辑', icon: Disc3, end: true },
  { to: '/cabinet', label: '唱片柜', icon: Archive },
  { to: '/artists', label: '艺术家', icon: Users },
  { to: '/search', label: '搜索', icon: SearchIcon },
]

export default function App() {
  const me = useUI((s) => s.me)
  const checkSession = useUI((s) => s.checkSession)

  useEffect(() => {
    void checkSession()
    return onUnauthorized(() => useUI.getState().setMe(null))
  }, [checkSession])

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {me === undefined ? (
          <motion.div key="boot" className="boot" exit={{ opacity: 0 }}>
            <div className="brand-disc" style={{ width: 42, height: 42, margin: '45vh auto' }} />
          </motion.div>
        ) : me === null ? (
          <LoginPage key="login" />
        ) : (
          <Shell key="shell" />
        )}
      </AnimatePresence>
      <Toasts />
    </MotionConfig>
  )
}

function Shell() {
  const me = useUI((s) => s.me)!
  const logout = useUI((s) => s.logout)
  const location = useLocation()
  const npOpen = usePlayer((s) => s.nowPlayingOpen)

  // global keyboard shortcuts (ignored while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable], dialog[open]')) return
      const P = usePlayer.getState()
      if (e.code === 'Space') {
        e.preventDefault()
        P.toggle()
      } else if (e.key === 'MediaTrackNext' || (e.key === 'ArrowRight' && e.shiftKey)) P.next()
      else if (e.key === 'MediaTrackPrevious' || (e.key === 'ArrowLeft' && e.shiftKey)) P.prev()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <motion.div className="shell" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
      <div className="shell-bg" />
      <LayoutGroup>
        <nav className="sidebar">
          <div className="brand">
            <span className="brand-disc" /> Liner
          </div>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
                  )}
                  <n.icon size={18} />
                  {n.label}
                </>
              )}
            </NavLink>
          ))}
          <button className="nav-link" onClick={() => usePlayer.getState().setNowPlaying(true)}>
            <Mic2 size={18} />
            正在播放
          </button>
          <div className="side-foot">
            <span className="avatar">{me.username.slice(0, 1)}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.username}</span>
            <button className="icon-btn sm" onClick={() => void logout()} aria-label="退出登录">
              <LogOut size={16} />
            </button>
          </div>
        </nav>
        <main className="main" id="main-scroll">
          <Routes location={location}>
            <Route path="/" element={<LibraryPage />} />
            <Route path="/cabinet" element={<CabinetPage />} />
            <Route path="/album/:id" element={<AlbumPage />} />
            <Route path="/album/:id/edit" element={<AlbumEditPage />} />
            <Route path="/artists" element={<ArtistsPage />} />
            <Route path="/artist/:id" element={<ArtistPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="*" element={<div className="empty">页面不存在</div>} />
          </Routes>
        </main>
        <PlayerBar />
      </LayoutGroup>
      <AnimatePresence>{npOpen && <NowPlaying key="np" />}</AnimatePresence>
    </motion.div>
  )
}
