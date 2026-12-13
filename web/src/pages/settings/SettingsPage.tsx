import { motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { Navigate, NavLink, useParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { useUI } from '../../store/ui'
import { visibleSections } from './sections'
import './settings.css'

export default function SettingsPage() {
  const t = useT()
  const me = useUI((s) => s.me)!
  const { section } = useParams()
  const sections = visibleSections(me)
  const current = sections.find((s) => s.id === section)
  const nav = useRef<HTMLElement>(null)
  // on a phone the sections are a row that scrolls sideways
  useEffect(() => {
    nav.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [current?.id])
  if (!current) return <Navigate to={`/settings/${sections[0].id}`} replace />

  return (
    <motion.div className="page settings" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="page-head">
        <h1 className="page-title">{t('settings.title')}</h1>
      </div>
      <div className="settings-cols">
        <nav ref={nav} className="settings-nav" aria-label={t('settings.title')}>
          {sections.map((s) => (
            <NavLink key={s.id} to={`/settings/${s.id}`} replace className={({ isActive }) => (isActive ? 'on' : '')}>
              <s.icon size={16} /> {t(s.labelKey)}
            </NavLink>
          ))}
        </nav>
        <section className="settings-body" key={current.id}>
          <h2>{t(current.labelKey)}</h2>
          <current.component />
        </section>
      </div>
    </motion.div>
  )
}
