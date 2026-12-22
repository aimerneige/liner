import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, ArrowRight, FolderInput, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ApiError, tagsApi, type WritebackPlan, type WritebackProblem } from '../api/client'
import { useT } from '../i18n'
import { toast } from '../store/ui'
import { fieldName, show } from './tags/fields'
import { RealPathSteps } from './tags/TagsStatusNote'

const base = (p: string) => p.split('/').pop() ?? p

/** a value of the table, a lyric cut short */
const brief = (v: string[] | undefined) => {
  const s = show(v).replace(/\s*\n\s*/g, ' / ')
  return s.length > 80 ? s.slice(0, 80) + '…' : s
}

/**
 * Writing an album back into its music files: what Liner knows goes into the
 * tags, the folder and the files get tidy names, lyrics and scans go beside
 * them. Shown in full first; done in one step that can be undone from the
 * tag editor's history.
 */
export function WritebackDialog({ albumId, title, onClose, onDone }: {
  albumId: string
  title: string
  onClose: () => void
  onDone: () => void
}) {
  const t = useT()
  const [plan, setPlan] = useState<WritebackPlan | null>(null)
  const [error, setError] = useState('')
  const [madeUp, setMadeUp] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    tagsApi.writebackPlan(albumId).then(setPlan, (e) => {
      setError((e as Error).message)
      setMadeUp(e instanceof ApiError && e.code === 'navidromeMadeUpPaths')
    })
  }, [albumId])

  const problem = (p: WritebackProblem) => {
    const path = p.path || '/'
    switch (p.code) {
      case 'folderShared':
        return t('library.writeback.warnings.folderShared', { path })
      case 'cueSheet':
        return t('library.writeback.warnings.cueSheet', { path })
      case 'folderExists':
        return t('library.writeback.conflicts.folderExists', { path })
      case 'fileExists':
        return t('library.writeback.conflicts.fileExists', { path })
      case 'fileUnreadable':
        return t('library.writeback.conflicts.fileUnreadable', { path })
    }
    return `${p.code}: ${path}`
  }

  const apply = async () => {
    setBusy(true)
    try {
      const r = await tagsApi.writeback(albumId)
      if (r.errors.length) toast(t('library.writeback.failed', { error: r.errors.map((e) => `${base(e.path)}: ${e.error}`).join('; ') }), 'error')
      else toast(t('library.writeback.done', { count: plan?.changes ?? 0 }), 'success')
      onDone()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'writebackConflict') tagsApi.writebackPlan(albumId).then(setPlan, () => {})
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const moved = plan && plan.folder.from !== plan.folder.to
  return createPortal(
    <AnimatePresence>
      <motion.div className="pick-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
        <div className="scrim" onClick={busy ? undefined : onClose} />
        <motion.div
          className="pick-modal writeback"
          role="dialog"
          aria-label={t('library.writeback.title')}
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        >
          <div className="pick-head">
            <div>
              <h2>{t('library.writeback.title')}</h2>
              <div className="faint">{title}</div>
            </div>
            <span className="spacer" />
            <button className="icon-btn sm" onClick={onClose} disabled={busy} aria-label={t('common.actions.close')}>
              <X size={18} />
            </button>
          </div>

          {error ? (
            madeUp ? (
              <div className="wb-body">
                <div className="wb-note">
                  <AlertTriangle size={16} />
                  <div>{t('tags.paths.madeUp')}</div>
                </div>
                <RealPathSteps />
              </div>
            ) : (
              <div className="empty">{error}</div>
            )
          ) : !plan ? (
            <div className="skel" style={{ height: 200 }} />
          ) : (
            <div className="wb-body">
              <p className="faint">{t('library.writeback.intro')}</p>

              {plan.conflicts.length > 0 && (
                <div className="wb-note danger">
                  <AlertTriangle size={16} />
                  <div>
                    <b>{t('library.writeback.conflictsHint')}</b>
                    {plan.conflicts.map((c, i) => (
                      <div key={i}>{problem(c)}</div>
                    ))}
                  </div>
                </div>
              )}
              {(plan.warnings.length > 0 || plan.missing.length > 0) && (
                <div className="wb-note">
                  <AlertTriangle size={16} />
                  <div>
                    {plan.warnings.map((w, i) => (
                      <div key={i}>{problem(w)}</div>
                    ))}
                    {plan.missing.length > 0 && <div>{t('library.writeback.missing', { titles: plan.missing.join('、') })}</div>}
                  </div>
                </div>
              )}

              <h3>{t('library.writeback.folder')}</h3>
              {moved ? (
                <div className="wb-move">
                  <FolderInput size={15} />
                  <span className="old">{plan.folder.from}</span>
                  <ArrowRight size={14} />
                  <span className="new">{plan.folder.to}</span>
                </div>
              ) : (
                <div className="faint">{t('library.writeback.folderSame', { folder: plan.folder.to || '/' })}</div>
              )}

              <h3>{t('library.writeback.files')}</h3>
              {plan.changes === 0 && <div className="faint">{t('library.writeback.nothing')}</div>}
              <ul className="wb-files">
                {plan.files.map((f) => {
                  const tags = Object.entries(f.tags ?? {})
                  const renamed = base(f.from) !== base(f.to)
                  return (
                    <li key={f.songId}>
                      <div className="wb-file">
                        {renamed ? (
                          <>
                            <span className="old">{base(f.from)}</span>
                            <ArrowRight size={13} />
                            <span className="new">{base(f.to)}</span>
                          </>
                        ) : (
                          <span>{base(f.to)}</span>
                        )}
                      </div>
                      <div className="wb-chips">
                        {f.cover && <em className="chip">{t('library.writeback.cover')}</em>}
                        {!!f.lyrics?.length && <em className="chip">{t('library.writeback.lyrics', { count: f.lyrics.length })}</em>}
                      </div>
                      {tags.length > 0 && (
                        <table className="wb-diff">
                          <tbody>
                            {tags.map(([k, d]) => (
                              <tr key={k}>
                                <td className="dim">{fieldName(t, k)}</td>
                                <td className="old">{brief(d.before) || t('tags.emptyValue')}</td>
                                <td className="new">{brief(d.after)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </li>
                  )
                })}
              </ul>

              {plan.scans.length > 0 && (
                <>
                  <h3>{t('library.writeback.scans', { count: plan.scans.length })}</h3>
                  <div className="faint wb-scans">{plan.scans.map(base).join('、')}</div>
                </>
              )}

              <div className="wb-actions">
                <span className="faint">{t('library.writeback.undoHint')}</span>
                <span className="spacer" />
                <button className="btn sm ghost" onClick={onClose} disabled={busy}>
                  {t('common.actions.cancel')}
                </button>
                <button className="btn sm primary" onClick={() => void apply()} disabled={busy || plan.conflicts.length > 0 || plan.changes === 0}>
                  {t('library.writeback.apply')}
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  )
}
