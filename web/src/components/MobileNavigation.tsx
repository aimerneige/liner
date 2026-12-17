import { Archive, ChartNoAxesColumn, ChevronLeft, Library, Search, Settings } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { useUI } from '../store/ui'
import { Avatar } from './Avatar'

export function MobileNavigation() {
  const t = useT()
  const { pathname, search } = useLocation()
  const [library, setLibrary] = useState('/')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('/')
  useEffect(() => {
    if (pathname === '/' || pathname === '/artists') setLibrary(pathname)
    if (pathname === '/search') setQuery(search)
    if (pathname === '/stats' || pathname.startsWith('/settings')) setTab('/settings')
    else if (pathname === '/search' || pathname === '/cabinet') setTab(pathname)
    else if (!pathname.startsWith('/album/') && !pathname.startsWith('/artist/')) setTab('/')
  }, [pathname, search])
  const tabs = [
    { id: '/', to: library, label: t('library.kicker'), Icon: Library },
    { id: '/cabinet', to: '/cabinet', label: t('common.nav.cabinet'), Icon: Archive },
    { id: '/search', to: '/search' + query, label: t('common.nav.search'), Icon: Search },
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
            if (id === '/search') document.querySelector<HTMLInputElement>('.search-box input')?.focus()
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
  return (
    <header className="library-head">
      <div className="mobile-heading">
        <h1>
          <span className="brand-disc" />
          Liner
        </h1>
        {actions}
        <Link to="/stats" className="icon-btn" aria-label={t('common.nav.stats')}>
          <ChartNoAxesColumn size={22} />
        </Link>
        <Link to="/settings/account" className="icon-btn" aria-label={me.username}>
          <Avatar name={me.username} url={me.avatarUrl} />
        </Link>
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
    </header>
  )
}
