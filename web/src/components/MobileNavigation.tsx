import { Archive, ChartNoAxesColumn, ChevronLeft, Library, MonitorSpeaker, Settings } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { isDesktop } from '../lib/desktop'
import { useUI } from '../store/ui'
import { Avatar } from './Avatar'
import { DevicesPanel } from './DevicesPanel'
import { MobileSheet } from './MobileSheet'

export function MobileNavigation() {
  const t = useT()
  const { pathname, search } = useLocation()
  const [library, setLibrary] = useState('/')
  const [tab, setTab] = useState('/')
  useEffect(() => {
    // the albums keep their search (?q=) when coming back to the tab
    if (pathname === '/' || pathname === '/artists') setLibrary(pathname === '/' ? pathname + search : pathname)
    if (pathname === '/stats' || pathname.startsWith('/settings')) setTab('/settings')
    else if (pathname === '/cabinet') setTab(pathname)
    else if (!pathname.startsWith('/album/') && !pathname.startsWith('/artist/')) setTab('/')
  }, [pathname, search])
  const tabs = [
    { id: '/', to: library, label: t('library.kicker'), Icon: Library },
    { id: '/cabinet', to: '/cabinet', label: t('common.nav.cabinet'), Icon: Archive },
    { id: '/settings', to: '/settings', label: t('common.nav.settings'), Icon: Settings },
  ]
  return (
    <nav className="sidebar mobile-nav">
      {tabs.map(({ id, to, label, Icon }) => (
        <Link
          key={id}
          to={to}
          aria-current={tab === id ? 'page' : undefined}
          onClick={(e) => {
            if (pathname + search !== to) return
            e.preventDefault()
            document.getElementById('main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        >
          <Icon size={23} strokeWidth={tab === id ? 2.5 : 1.8} />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  )
}

export function MobileBack({ fallback = '/' }: { fallback?: string }) {
  const t = useT()
  const navigate = useNavigate()
  return (
    <button
      className="icon-btn mobile-back"
      aria-label={t('common.actions.back')}
      onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback, { replace: true }))}
    >
      <ChevronLeft size={25} />
    </button>
  )
}

export function LibraryHeader({ actions, children }: { actions?: ReactNode; children?: ReactNode }) {
  const t = useT()
  const me = useUI((s) => s.me)!
  const [devices, setDevices] = useState(false)
  return (
    <header className="library-head">
      <div className="mobile-heading">
        <h1>
          <img className="brand-mark" src="/favicon.svg" alt="" />
          Liner
        </h1>
        {actions}
        {!isDesktop && (
          <button className="icon-btn" aria-label={t('player.devices.title')} onClick={() => setDevices(true)}>
            <MonitorSpeaker size={22} />
          </button>
        )}
        <Link to="/stats" className="icon-btn" aria-label={t('common.nav.stats')}>
          <ChartNoAxesColumn size={22} />
        </Link>
        {!isDesktop && (
          <Link to="/settings/account" className="icon-btn" aria-label={me.username}>
            <Avatar name={me.username} url={me.avatarUrl} />
          </Link>
        )}
      </div>
      <div className="library-tabs">
        <NavLink to="/" end replace>
          {t('common.nav.albums')}
        </NavLink>
        <NavLink to="/artists" replace>
          {t('common.nav.artists')}
        </NavLink>
        <span className="spacer" />
        {children}
      </div>
      <AnimatePresence>
        {devices && (
          <MobileSheet panel title={t('player.devices.title')} onClose={() => setDevices(false)}>
            <DevicesPanel onClose={() => setDevices(false)} />
          </MobileSheet>
        )}
      </AnimatePresence>
    </header>
  )
}
