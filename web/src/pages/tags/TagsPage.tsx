import { AnimatePresence } from 'motion/react'
import { ArrowLeft, ChevronRight, FolderTree, History } from 'lucide-react'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { tagsApi, type TagsStatus } from '../../api/client'
import { MobileSheet } from '../../components/MobileSheet'
import { useT } from '../../i18n'
import { useMedia } from '../../lib/mobile'
import { useDrafts } from './drafts'
import { FolderBrowser } from './FolderBrowser'
import { HistoryDrawer } from './HistoryDrawer'
import { ReviewBar } from './ReviewBar'
import { TagsStatusNote } from './TagsStatusNote'
import { Workspace } from './Workspace'
import './tags.css'
import './editor.css'

/**
 * The tag editor: rewrites the tags inside the music files. Administrators
 * only. Folders on the left, the folder's songs, and what is edited of them
 * on the right; nothing is written before it was reviewed.
 */
export default function TagsPage() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  // opened from an album: the arrow leads back there
  const state = useLocation().state as { back?: string } | null
  const path = params.get('p') ?? ''
  const history = params.get('view') === 'history'
  const [status, setStatus] = useState<TagsStatus>()
  const [error, setError] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [undone, setUndone] = useState(0)
  // without room for three columns the folders are kept behind a button
  const narrow = useMedia('(max-width: 1340px)')

  useEffect(() => {
    tagsApi.status().then(setStatus, (e) => setError((e as Error).message))
  }, [])

  const go = useCallback(
    (p: string, view = '', replace = false) => {
      setParams(Object.fromEntries(Object.entries({ p, view }).filter(([, x]) => x)), { state, replace })
      setBrowsing(false)
    },
    [setParams, state],
  )
  const open = useCallback((p: string) => go(p), [go])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 's') {
        e.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur()
        if (Object.keys(useDrafts.getState().edits).length) setReviewing(true)
      } else if ((key === 'z' || key === 'y') && !(e.target as Element).closest('input:not([type=checkbox]), textarea')) {
        // inside a field the browser's own undo is the better one
        e.preventDefault()
        if (key === 'y' || e.shiftKey) useDrafts.getState().redo()
        else useDrafts.getState().undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ready = status?.ready && status.writable
  const crumbs = path ? path.split('/') : []
  const back = state?.back ?? '/settings/files'
  const backLabel = state?.back ? t('common.actions.back') : t('tags.backToSettings')
  return (
    <div className="page te-page">
      <header className="te-top">
        <Link className="icon-btn" to={back} aria-label={backLabel} title={backLabel}>
          <ArrowLeft size={20} />
        </Link>
        <h1>{t('tags.title')}</h1>
        {ready && (
          <nav className="te-crumbs" aria-label={t('tags.folders')}>
            <button className={crumbs.length ? '' : 'cur'} onClick={() => open('')}>
              {t('tags.library')}
            </button>
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                <ChevronRight size={14} />
                <button className={i === crumbs.length - 1 ? 'cur' : ''} onClick={() => open(crumbs.slice(0, i + 1).join('/'))}>
                  {c}
                </button>
              </Fragment>
            ))}
          </nav>
        )}
        <span className="spacer" />
        {ready && narrow && (
          <button className="icon-btn" onClick={() => setBrowsing(true)} aria-label={t('tags.folders')} title={t('tags.folders')}>
            <FolderTree size={19} />
          </button>
        )}
        {ready && (
          <button className="icon-btn" onClick={() => go(path, 'history')} aria-label={t('tags.history.title')} title={t('tags.history.title')}>
            <History size={19} />
          </button>
        )}
      </header>

      {error && <div className="empty">{error}</div>}
      {!status && !error && <div className="skel" style={{ height: 160 }} />}
      {status && !ready && <TagsStatusNote status={status} />}
      {ready && (
        <div className="te-body">
          {!narrow && (
            <aside className="te-left">
              <FolderBrowser current={path} onOpen={open} />
            </aside>
          )}
          <Workspace path={path} onOpen={open} refresh={undone} />
        </div>
      )}
      {ready && <ReviewBar open={reviewing} onOpen={setReviewing} onFolder={open} />}

      <AnimatePresence>
        {browsing && narrow && (
          <MobileSheet title={t('tags.folders')} onClose={() => setBrowsing(false)}>
            <FolderBrowser current={path} onOpen={open} />
          </MobileSheet>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {history && ready && <HistoryDrawer key="history" onOpen={open} onClose={() => go(path, '', true)} onUndone={() => setUndone((n) => n + 1)} />}
      </AnimatePresence>
    </div>
  )
}
