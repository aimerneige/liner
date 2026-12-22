import { AnimatePresence } from 'motion/react'
import { ArrowLeft, ChevronRight, FolderTree, History } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { tagsApi, type TagsStatus } from '../../api/client'
import { MobileSheet } from '../../components/MobileSheet'
import { useT } from '../../i18n'
import { useMedia } from '../../lib/mobile'
import { folderOf, useDrafts } from './drafts'
import { FolderBrowser } from './FolderBrowser'
import { HistoryDrawer } from './HistoryDrawer'
import { ReviewBar } from './ReviewBar'
import { TagsStatusNote } from './TagsStatusNote'
import { subfolders } from './useFolder'
import { writeEdits } from './saving'
import { Workspace } from './Workspace'
import './tags.css'
import './editor.css'

/**
 * The tag editor: rewrites the tags inside the music files. Administrators
 * only. Folders on the left and the folder's songs as a table to type in;
 * nothing is written before it was reviewed.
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
  /** the column to go on in, after changing folders with the keyboard */
  const landing = useRef<string | null>(null)
  // without room for the folders beside the table the folders are kept behind a button
  const narrow = useMedia('(max-width: 1100px)')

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

  const open = useCallback(
    (p: string) => {
      landing.current = null
      go(p)
    },
    [go],
  )
  /** to the folder before or after this one, staying in the same column */
  const beside = useCallback(
    async (by: number) => {
      if (!path) return
      const dirs = await subfolders(folderOf(path)).catch(() => [])
      const next = dirs[dirs.findIndex((d) => d.path === path) + by]
      if (!next) return
      landing.current = (document.activeElement as HTMLElement | null)?.dataset.col ?? 'TITLE'
      go(next.path)
    },
    [path, go],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.drawer, .confirm-modal, dialog[open]')) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        return void beside(e.key === 'ArrowUp' ? -1 : 1)
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 's') {
        e.preventDefault()
        const s = useDrafts.getState()
        if (e.repeat || s.saving || !Object.keys(s.edits).length) return
        // once to look over the changes, twice to write them
        if (reviewing) void writeEdits().then((ok) => ok && setReviewing(false))
        else setReviewing(true)
      } else if ((key === 'z' || key === 'y') && !(e.target as Element).closest('.te-search, .te-tool, .te-add')) {
        e.preventDefault()
        if (key === 'y' || e.shiftKey) useDrafts.getState().redo()
        else useDrafts.getState().undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [beside, reviewing])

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
          <Workspace path={path} onOpen={open} refresh={undone} landing={landing} />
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
