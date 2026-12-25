import { motion } from 'motion/react'
import { Fragment, useEffect, useRef } from 'react'
import { ChevronRight, ChartNoAxesColumn } from 'lucide-react'
import { useMobile } from '../../lib/mobile'
import { Avatar } from '../../components/Avatar'
import { MobileBack } from '../../components/MobileNavigation'
import { Link, Navigate, NavLink, useParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { isDesktop } from '../../lib/desktop'
import { useUI } from '../../store/ui'
import { springs } from '../../lib/motion'
import { visibleGroups } from './sections'
import './settings.css'

export default function SettingsPage() {
  const t = useT()
  const me = useUI((s) => s.me)!
  const { section } = useParams()
  const groups = visibleGroups(me)
  const sections = groups.flatMap((g) => g.sections)
  const current = sections.find((s) => s.id === section)
  const mobile = useMobile()
  // the page itself comes in with the first section; later ones move alone
  const visited = useRef(false)
  useEffect(() => {
    visited.current = !!current
    if (!mobile) document.getElementById('main-scroll')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [current, mobile])
  if (mobile) {
    return (
      <div className="page settings">
        <div className="mobile-heading">
          {current && <MobileBack fallback="/settings" />}
          <h1>{t(current?.labelKey ?? 'settings.title')}</h1>
        </div>
        {current ? (
          <section className="settings-body" key={current.id}>
            <current.component />
          </section>
        ) : (
          <nav className="settings-menu">
            {!isDesktop && (
              <Link to="/settings/account">
                <Avatar name={me.username} url={me.avatarUrl} size={52} />
                <strong>
                  {me.username}
                  <small>{t('settings.account.title')}</small>
                </strong>
                <ChevronRight />
              </Link>
            )}
            {me.connected && (
              <Link to="/stats">
                <ChartNoAxesColumn />
                {t('common.nav.stats')}
                <ChevronRight />
              </Link>
            )}
            {groups.map((g) => (
              <Fragment key={g.sections[0].id}>
                {g.labelKey && <h2>{t(g.labelKey)}</h2>}
                {g.sections
                  .filter((s) => s.id !== 'account')
                  .map((s) => (
                    <Link key={s.id} to={`/settings/${s.id}`}>
                      <s.icon />
                      {t(s.labelKey)}
                      <ChevronRight />
                    </Link>
                  ))}
              </Fragment>
            ))}
          </nav>
        )}
      </div>
    )
  }
  if (!current) return <Navigate to={`/settings/${sections[0].id}`} replace />

  return (
    <div className="page settings">
      <div className="page-head">
        <h1 className="page-title">{t('settings.title')}</h1>
      </div>
      <div className="settings-cols">
        <nav className="settings-nav" aria-label={t('settings.title')}>
          {groups.map((g) => (
            <div className="settings-nav-group" key={g.sections[0].id}>
              {g.labelKey && <h3>{t(g.labelKey)}</h3>}
              {g.sections.map((s) => (
                <NavLink key={s.id} to={`/settings/${s.id}`} replace className={({ isActive }) => (isActive ? 'on' : '')}>
                  {s.id === current.id && <motion.span layoutId="settings-pill" className="settings-pill" transition={springs.snap} />}
                  <s.icon size={16} /> {t(s.labelKey)}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <motion.section
          className="settings-body"
          key={current.id}
          initial={visited.current ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={springs.settle}
        >
          <h2>{t(current.labelKey)}</h2>
          <current.component />
        </motion.section>
      </div>
    </div>
  )
}
