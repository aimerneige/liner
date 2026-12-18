import { AlertTriangle, ArrowLeft, FolderTree as FolderIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { tagsApi, type TagsStatus } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useT } from '../../i18n'
import { useMobile } from '../../lib/mobile'
import { Choice } from '../settings/parts'
import { Editor } from './Editor'
import { FolderTree } from './FolderTree'
import { History } from './History'
import { TagsStatusNote } from './TagsStatusNote'
import './tags.css'

/** The tag editor: rewrites the tags inside the music files. Administrators only. */
export default function TagsPage() {
  const t = useT()
  const mobile = useMobile()
  const [params, setParams] = useSearchParams()
  // opened from an album: the arrow leads back there
  const state = useLocation().state as { back?: string } | null
  const back = state?.back
  const path = params.get('p') ?? ''
  const view = params.get('view') === 'history' ? 'history' : 'edit'
  const [status, setStatus] = useState<TagsStatus>()
  const [error, setError] = useState('')
  const [treeOpen, setTreeOpen] = useState(false)
  const dirty = useRef(false)

  useEffect(() => {
    tagsApi.status().then(setStatus, (e) => setError((e as Error).message))
  }, [])

  // a reload or closed tab would lose unsaved edits
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const go = useCallback(
    async (next: { p?: string; view?: 'edit' | 'history' }) => {
      if (dirty.current && !(await confirmDialog(t('tags.confirmLeave'), { danger: true, confirmLabel: t('tags.leave') }))) return
      dirty.current = false
      const p = next.p ?? path
      const v = next.view ?? 'edit'
      setParams(Object.fromEntries(Object.entries({ p, view: v === 'history' ? 'history' : '' }).filter(([, x]) => x)), { state })
      setTreeOpen(false)
    },
    [path, setParams, state, t],
  )
  const open = useCallback((p: string) => void go({ p }), [go])

  const ready = status?.ready && status.writable
  return (
    <div className="page tg-page">
      <div className="tg-head">
        <Link className="icon-btn" to={back ?? '/settings/files'} aria-label={back ? t('common.actions.back') : t('tags.backToSettings')} title={back ? t('common.actions.back') : t('tags.backToSettings')}>
          <ArrowLeft size={20} />
        </Link>
        <h1 className="page-title">{t('tags.title')}</h1>
        <span className="spacer" />
        {ready && (
          <>
            {mobile && view === 'edit' && (
              <button className={'icon-btn' + (treeOpen ? ' on' : '')} onClick={() => setTreeOpen((o) => !o)} aria-label={t('tags.folders')}>
                <FolderIcon size={19} />
              </button>
            )}
            <Choice
              value={view}
              options={[
                ['edit', t('tags.tabs.edit')],
                ['history', t('tags.tabs.history')],
              ]}
              onChange={(v) => void go({ view: v })}
            />
          </>
        )}
      </div>
      <div className="tg-notice" role="note">
        <AlertTriangle size={17} />
        <span>{t('tags.warning')}</span>
      </div>

      {error && <div className="empty">{error}</div>}
      {!status && !error && <div className="skel" style={{ height: 160 }} />}
      {status && !ready && <TagsStatusNote status={status} />}
      {ready &&
        (view === 'history' ? (
          <History onOpen={open} />
        ) : (
          <div className={'tg-body' + (treeOpen ? ' tree-open' : '')}>
            <aside className="tg-side">
              <FolderTree current={path} onOpen={open} />
            </aside>
            <section className="tg-main">
              <Editor key={path} path={path} onOpen={open} dirtyRef={dirty} onShowHistory={() => void go({ view: 'history' })} />
            </section>
          </div>
        ))}
    </div>
  )
}
