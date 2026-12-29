import { MiniPlayer } from './components/MiniPlayer'
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { Archive, ArrowDownToLine, ChartNoAxesColumn, Disc3, LogOut, Mic2, RotateCw, Settings, Users } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { onUnauthorized, setOnForbidden } from './api/client'
import { useMobile } from './lib/mobile'
import { MobileNavigation } from './components/MobileNavigation'
import { Avatar } from './components/Avatar'
import { NowPlaying } from './components/NowPlaying'
import { PlayerBar } from './components/PlayerBar'
import { Toasts } from './components/Toasts'
import { ConfirmHost } from './components/ConfirmDialog'
import { TooltipHost } from './components/TooltipHost'
import { ImportHost } from './components/ImportHost'
import { useT } from './i18n'
import { MusicFolderNotice } from './components/MusicFolderNotice'
import { startClientLink } from './lib/clientLink'
import { isDesktop } from './lib/desktop'
import { confirmLeave } from './lib/leaveGuard'
import { localAlbum, useDownloads } from './lib/downloads'
import { startHistory } from './lib/history'
import { useLostConnection, useReconnect } from './lib/reconnect'
import { startRemote } from './lib/remote'
import { pageKeyOf } from './lib/pageTransition'
import CabinetPage from './pages/CabinetPage'
import ChooseFolderPage from './pages/ChooseFolderPage'
import AlbumPage from './pages/AlbumPage'
import DownloadsPage from './pages/DownloadsPage'
import AlbumEditPage from './pages/AlbumEditPage'
import PrintsPage from './pages/PrintsPage'
import ArtistPage from './pages/ArtistPage'
import ArtistsPage from './pages/ArtistsPage'
import LibraryPage from './pages/LibraryPage'
import LoginPage from './pages/LoginPage'
import OfflinePage from './pages/OfflinePage'
import StatsPage from './pages/StatsPage'
import SettingsPage from './pages/settings/SettingsPage'
import LyricsEditorPage from './pages/lyrics/LyricsEditorPage'
import WishesPage from './pages/WishesPage'
import IncomingAlbumPage from './pages/IncomingAlbumPage'
import IncomingPage from './pages/IncomingPage'
import TagsPage from './pages/tags/TagsPage'
import { usePlayer } from './store/player'
import { useUI } from './store/ui'

const NAV: readonly {
  to: string
  labelKey: 'common.nav.albums' | 'common.nav.cabinet' | 'common.nav.artists' | 'common.nav.stats' | 'library.downloads.title'
  icon: typeof Disc3
  end?: boolean
}[] = [
  { to: '/', labelKey: 'common.nav.albums', icon: Disc3, end: true },
  { to: '/cabinet', labelKey: 'common.nav.cabinet', icon: Archive },
  { to: '/artists', labelKey: 'common.nav.artists', icon: Users },
  { to: '/stats', labelKey: 'common.nav.stats', icon: ChartNoAxesColumn },
]

/** without a connection there is only what was downloaded */
const OFFLINE_NAV: typeof NAV = [{ to: '/downloads', labelKey: 'library.downloads.title', icon: ArrowDownToLine }]

export default function App() {
  const me = useUI((s) => s.me)
  const unreachable = useUI((s) => s.unreachable)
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
        {me === undefined && unreachable ? (
          <OfflinePage key="offline" />
        ) : me === undefined ? (
          <motion.div key="boot" className="boot" exit={{ opacity: 0 }}>
            <svg className="brand-loading" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
              <circle cx="32" cy="32" r="28" opacity=".35" />
              <path d="M32 4a28 28 0 0 1 28 28" />
              <circle cx="32" cy="32" r="8" />
            </svg>
          </motion.div>
        ) : me === null ? (
          <LoginPage key="login" />
        ) : isDesktop && !me.connected ? (
          <ChooseFolderPage key="folder" />
        ) : (
          <Shell key="shell" />
        )}
      </AnimatePresence>
      <Toasts />
      <ConfirmHost />
      <TooltipHost />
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
  const offline = useUI((s) => s.offline)
  const unreachable = useUI((s) => s.unreachable)
  const hasDownloads = useDownloads((s) => s.albums.length > 0)
  const retry = useReconnect(unreachable)
  useLostConnection()
  // the queue was saved with the server's addresses of the covers
  useEffect(() => {
    if (!unreachable) return
    const { queue, syncSongDetails } = usePlayer.getState()
    const kept = useDownloads.getState().albums.find((a) => a.id === queue[0]?.albumId)
    if (kept) syncSongDetails(localAlbum(kept).discs.flatMap((d) => d.tracks))
  }, [unreachable])
  const location = useLocation()
  const mobile = useMobile()
  const npOpen = usePlayer((s) => s.nowPlayingOpen)
  const t = useT()
  const pageKey = pageKeyOf(location.pathname, mobile)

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
      if (npOpen && mobile && !marker) {
        navigate(location, { state: { nowPlaying: true } })
        previous.current.marker = true
      }
      if (!npOpen && marker) navigate(-1)
    }
  }, [location, mobile, navigate, npOpen])
  // Back right after opening: the router never rendered the new entry, and so
  // sees no change on leaving it.
  useEffect(() => {
    const onPop = () => {
      if (!previous.current.marker || window.history.state?.usr?.nowPlaying) return
      previous.current.open = false
      usePlayer.getState().setNowPlaying(false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // the listening history is sent while logged in
  useEffect(() => startHistory(), [])
  // others can see and control what plays here
  useEffect(() => (isDesktop ? undefined : startRemote()), [])
  const go = useRef(navigate)
  useEffect(() => void (go.current = navigate))
  // the bar about it is at the top of the page, which may be out of sight
  useEffect(() => {
    const { offline, toast } = useUI.getState()
    if (!unreachable || offline || !useDownloads.getState().albums.length || !document.getElementById('main-scroll')?.scrollTop) return
    toast(t('common.offline.title'), 'info', {
      label: t('library.downloads.title'),
      run: () => void confirmLeave().then((ok) => ok && go.current('/downloads')),
    })
    // once each time, not on another language
  }, [unreachable])
  useEffect(() => startClientLink(() => go.current('/settings')), [])

  // global keyboard shortcuts (ignored while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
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
        {mobile ? !offline && <MobileNavigation /> : <nav className="sidebar">
          <div className="brand">
            <img className="brand-mark" src="/favicon.svg" alt="" /> Liner
          </div>
          {(offline ? OFFLINE_NAV : NAV).map((n) => (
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
          {!offline && <NavLink to="/settings" className={({ isActive }) => 'nav-link side-settings' + (isActive ? ' active' : '')}>
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
                )}
                <Settings size={18} />
                {t('common.nav.settings')}
              </>
            )}
          </NavLink>}
          {!isDesktop && !offline && (
            <div className="side-foot">
              <Link className="side-user" to="/settings/account" title={me.username}>
                <Avatar name={me.username} url={me.avatarUrl} />
                <span>{me.username}</span>
              </Link>
              <button className="icon-btn sm" onClick={() => void confirmLeave().then((ok) => (ok ? logout() : undefined))} aria-label={t('common.nav.logout')}>
                <LogOut size={16} />
              </button>
            </div>
          )}
        </nav>}
        <main key={pageKey} className="main" id="main-scroll">
          {isDesktop && <MusicFolderNotice />}
          {(offline || (unreachable && hasDownloads)) && (
            <div className="offline-bar" role="status">
              <span>{t(offline ? 'library.downloads.offline' : 'common.offline.title')}</span>
              <span className="spacer" />
              {!offline && location.pathname !== '/downloads' && (
                <Link className="btn sm" to="/downloads">
                  <ArrowDownToLine size={14} /> {t('library.downloads.title')}
                </Link>
              )}
              <button className="btn sm" onClick={() => void retry()}>
                <RotateCw size={14} /> {t('common.offline.retry')}
              </button>
            </div>
          )}
          {offline ? (
            <Routes location={location}>
              <Route path="/album/:id" element={<AlbumPage />} />
              <Route path="*" element={<DownloadsPage />} />
            </Routes>
          ) : !me.connected && !location.pathname.startsWith('/settings') && !location.pathname.startsWith('/tags') ? (
            <NotConnected />
          ) : (
            <Routes location={location}>
              <Route path="/" element={<LibraryPage />} />
              <Route path="/cabinet" element={<CabinetPage />} />
              <Route path="/album/:id" element={<AlbumPage />} />
              <Route path="/album/:id/edit" element={<AlbumEditPage />} />
              <Route path="/album/:id/prints" element={<PrintsPage />} />
              <Route path="/artists" element={<ArtistsPage />} />
              <Route path="/artist/:id" element={<ArtistPage />} />
              <Route path="/downloads" element={<DownloadsPage />} />
              {me.collection && <Route path="/wishes" element={<WishesPage />} />}
              {me.isAdmin && <Route path="/incoming" element={<IncomingPage />} />}
              {me.isAdmin && <Route path="/incoming/:id" element={<IncomingAlbumPage />} />}
              {/* the search is on the albums page */}
              <Route path="/search" element={<Navigate to={'/' + location.search} replace />} />
              <Route path="/stats" element={<StatsPage />} />
              {me.canEdit && <Route path="/lyrics/:songId" element={<LyricsEditorPage />} />}
              {me.isAdmin && <Route path="/tags" element={<TagsPage />} />}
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
      {me.isAdmin && me.connected && <ImportHost />}
      {createPortal(<AnimatePresence>{npOpen && <NowPlaying key="np" />}</AnimatePresence>, document.body)}
    </motion.div>
  )
}
