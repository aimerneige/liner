import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { Archive, Disc3, LogOut, Mic2, Search as SearchIcon, Users } from 'lucide-react'
import { useEffect } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { onUnauthorized } from './api/client'
import { LanguageSwitcher } from './components/LanguageSwitcher'
import { NowPlaying } from './components/NowPlaying'
import { PlayerBar } from './components/PlayerBar'
import { Toasts } from './components/Toasts'
import { useT } from './i18n'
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

const NAV: readonly {
  to: string
  labelKey: 'common.nav.albums' | 'common.nav.cabinet' | 'common.nav.artists' | 'common.nav.search'
  icon: typeof Disc3
  end?: boolean
}[] = [
  { to: '/', labelKey: 'common.nav.albums', icon: Disc3, end: true },
  { to: '/cabinet', labelKey: 'common.nav.cabinet', icon: Archive },
  { to: '/artists', labelKey: 'common.nav.artists', icon: Users },
  { to: '/search', labelKey: 'common.nav.search', icon: SearchIcon },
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
  const t = useT()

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
                  {t(n.labelKey)}
                </>
              )}
            </NavLink>
          ))}
          <button className="nav-link" onClick={() => usePlayer.getState().setNowPlaying(true)}>
            <Mic2 size={18} />
            {t('common.nav.nowPlaying')}
          </button>
          <div className="side-lang">
            <LanguageSwitcher />
          </div>
          <div className="side-foot">
            <span className="avatar">{me.username.slice(0, 1)}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.username}</span>
            <button className="icon-btn sm" onClick={() => void logout()} aria-label={t('common.nav.logout')}>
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
            <Route path="*" element={<div className="empty">{t('common.nav.notFound')}</div>} />
          </Routes>
        </main>
        <PlayerBar />
      </LayoutGroup>
      <AnimatePresence>{npOpen && <NowPlaying key="np" />}</AnimatePresence>
    </motion.div>
  )
}
