import { MiniPlayer } from './components/MiniPlayer'
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { Archive, ChartNoAxesColumn, Disc3, FileText, LogOut, Mic2, Search as SearchIcon, Settings, Users } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { onUnauthorized, setOnForbidden } from './api/client'
import { useMobile } from './lib/mobile'
import { MobileNavigation } from './components/MobileNavigation'
import { Avatar } from './components/Avatar'
import { NowPlaying } from './components/NowPlaying'
import { PlayerBar } from './components/PlayerBar'
import { Toasts } from './components/Toasts'
import { ConfirmHost } from './components/ConfirmDialog'
import { useT } from './i18n'
import { startHistory } from './lib/history'
import CabinetPage from './pages/CabinetPage'
import AlbumPage from './pages/AlbumPage'
import AlbumEditPage from './pages/AlbumEditPage'
import ArtistPage from './pages/ArtistPage'
import ArtistsPage from './pages/ArtistsPage'
import LibraryPage from './pages/LibraryPage'
import LoginPage from './pages/LoginPage'
import SearchPage from './pages/SearchPage'
import StatsPage from './pages/StatsPage'
import SettingsPage from './pages/settings/SettingsPage'
import LyricsManagerPage from './pages/lyrics/LyricsManagerPage'
import LyricsEditorPage from './pages/lyrics/LyricsEditorPage'
import { usePlayer } from './store/player'
import { useUI } from './store/ui'

const NAV: readonly {
  to: string
  labelKey: 'common.nav.albums' | 'common.nav.cabinet' | 'common.nav.artists' | 'common.nav.search' | 'common.nav.stats' | 'common.nav.lyrics'
  icon: typeof Disc3
  end?: boolean
  /** for accounts that can write */
  editor?: boolean
}[] = [
  { to: '/', labelKey: 'common.nav.albums', icon: Disc3, end: true },
  { to: '/cabinet', labelKey: 'common.nav.cabinet', icon: Archive },
  { to: '/artists', labelKey: 'common.nav.artists', icon: Users },
  { to: '/search', labelKey: 'common.nav.search', icon: SearchIcon },
  { to: '/stats', labelKey: 'common.nav.stats', icon: ChartNoAxesColumn },
  { to: '/lyrics', labelKey: 'common.nav.lyrics', icon: FileText, editor: true },
]

export default function App() {
  const me = useUI((s) => s.me)
  const checkSession = useUI((s) => s.checkSession)

  useEffect(() => {
    void checkSession()
    // e.g. an administrator made this account read-only: hide what is gone
    setOnForbidden(() => void useUI.getState().refreshMe())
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
      <ConfirmHost />
    </MotionConfig>
  )
}

/** there is no library until an administrator connects Navidrome */
function NotConnected() {
  const t = useT()
  const isAdmin = useUI((s) => s.me?.isAdmin)
  return (
    <div className="empty" style={{ minHeight: '100%', alignContent: 'center', gap: 18 }}>
      {isAdmin ? t('settings.server.notConnected') : t('settings.server.notConnectedReader')}
      {isAdmin && (
        <Link className="btn primary" to="/settings/server">
          {t('settings.server.connect')}
        </Link>
      )}
    </div>
  )
}

function Shell() {
  const me = useUI((s) => s.me)!
  const logout = useUI((s) => s.logout)
  const location = useLocation()
  const mobile = useMobile()
  const npOpen = usePlayer((s) => s.nowPlayingOpen)
  const t = useT()

  // A mobile player gets its own history entry after the case animation.
  // Back returns to the exact underlying route without remounting the list.
  const navigate = useNavigate()
  const previous = useRef({ open: false, marker: false })
  useEffect(() => {
    const marker = !!location.state?.nowPlaying
    const before = previous.current
    previous.current = { open: npOpen, marker }
    if (marker !== before.marker) {
      if (marker !== npOpen) usePlayer.getState().setNowPlaying(marker)
    } else if (npOpen !== before.open) {
      if (npOpen && mobile && !marker) navigate(location, { state: { nowPlaying: true } })
      if (!npOpen && marker) navigate(-1)
    }
  }, [location, mobile, navigate, npOpen])

  // the listening history is sent while logged in
  useEffect(() => startHistory(), [])

  // global keyboard shortcuts (ignored while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, .ui-select, [contenteditable], dialog[open]')) return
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
        {mobile ? <MobileNavigation /> : <nav className="sidebar">
          <div className="brand">
            <span className="brand-disc" /> Liner
          </div>
          {NAV.filter((n) => !n.editor || me.canEdit).map((n) => (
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
          <NavLink to="/settings" className={({ isActive }) => 'nav-link side-settings' + (isActive ? ' active' : '')}>
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
                )}
                <Settings size={18} />
                {t('common.nav.settings')}
              </>
            )}
          </NavLink>
          <div className="side-foot">
            <Link className="side-user" to="/settings/account" title={me.username}>
              <Avatar name={me.username} url={me.avatarUrl} />
              <span>{me.username}</span>
            </Link>
            <button className="icon-btn sm" onClick={() => void logout()} aria-label={t('common.nav.logout')}>
              <LogOut size={16} />
            </button>
          </div>
        </nav>}
        <main key={location.pathname} className="main" id="main-scroll">
          {!me.connected && !location.pathname.startsWith('/settings') ? (
            <NotConnected />
          ) : (
            <Routes location={location}>
              <Route path="/" element={<LibraryPage />} />
              <Route path="/cabinet" element={<CabinetPage />} />
              <Route path="/album/:id" element={<AlbumPage />} />
              <Route path="/album/:id/edit" element={<AlbumEditPage />} />
              <Route path="/artists" element={<ArtistsPage />} />
              <Route path="/artist/:id" element={<ArtistPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/stats" element={<StatsPage />} />
              {me.canEdit && <Route path="/lyrics" element={<LyricsManagerPage />} />}
              {me.canEdit && <Route path="/lyrics/:songId" element={<LyricsEditorPage />} />}
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/:section" element={<SettingsPage />} />
              <Route path="*" element={<div className="empty">{t('common.nav.notFound')}</div>} />
            </Routes>
          )}
        </main>
        {mobile ? <MiniPlayer /> : <PlayerBar />}
      </LayoutGroup>
      {/* .shell is position: fixed, so it is its own stacking context: rendered
          inside it, Now Playing would sit under body-portaled overlays such as
          the 360° inspector whatever its z-index. */}
      {createPortal(<AnimatePresence>{npOpen && <NowPlaying key="np" />}</AnimatePresence>, document.body)}
    </motion.div>
  )
}
