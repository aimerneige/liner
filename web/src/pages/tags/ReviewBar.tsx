import { AnimatePresence, motion } from 'motion/react'
import { ChevronUp, Redo2, RotateCcw, Save, Undo2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Collapse } from '../../components/Collapse'
import { useT } from '../../i18n'
import { springs } from '../../lib/motion'
import { byFolder, countEdits, useDrafts } from './drafts'
import { fieldName, show } from './fields'
import { Roll } from './Roll'
import { writeEdits } from './saving'

/**
 * What is not written yet, over all folders. Writing goes through the list of
 * every change, old and new, where each can still be taken back.
 */
export function ReviewBar({ open, onOpen, onFolder }: { open: boolean; onOpen: (open: boolean) => void; onFolder: (p: string) => void }) {
  const t = useT()
  const { edits, files, saving, past, future, revert, undo, redo } = useDrafts()
  const count = Object.keys(edits).length
  const write = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    write.current?.focus({ preventScroll: true })
    // back to the cell one was in
    return () => before?.focus({ preventScroll: true })
  }, [open])
  useEffect(() => {
    if (!count && open) onOpen(false)
  }, [count, open, onOpen])

  const shown = count > 0 || future.length > 0
  return (
    <AnimatePresence>
      {open && count > 0 && (
        <motion.div key="scrim" className="te-review-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => onOpen(false)} />
      )}
      {shown && (
        <motion.section
          key="bar"
          className={'te-review' + (open ? ' open' : '')}
          aria-label={t('tags.save.review')}
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40, transition: { duration: 0.18 } }}
          transition={springs.pop}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !open) return
            e.stopPropagation()
            onOpen(false)
          }}
        >
          <Collapse open={open && count > 0} className="te-review-body">
            <div className="te-review-list">
              {byFolder(edits).map(([folder, changes]) => (
                <section key={folder}>
                  <button className="te-review-folder" onClick={() => onFolder(folder)}>
                    {folder || t('tags.library')}
                  </button>
                  {changes.map((c) => (
                    <div key={c.path} className="te-review-file">
                      <div className="te-review-name">
                        <span title={c.path}>{c.path.split('/').pop()}</span>
                        <button onClick={() => revert(c.path)} disabled={saving} aria-label={t('tags.details.restoreTag')} title={t('tags.details.restoreTag')}>
                          <RotateCcw size={13} />
                        </button>
                      </div>
                      <ul>
                        {Object.entries(c.tags).map(([k, v]) => (
                          <li key={k}>
                            <span>{fieldName(t, k)}</span>
                            <div>
                              <s>{show(files[c.path]?.tags[k]) || t('tags.emptyValue')}</s>
                              <b>{show(v) || t('tags.removedValue')}</b>
                            </div>
                            <button onClick={() => revert(c.path, k)} disabled={saving} aria-label={t('tags.details.restoreTag')} title={t('tags.details.restoreTag')}>
                              <RotateCcw size={13} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
              ))}
            </div>
            <p className="te-review-note">{t('tags.save.note')}</p>
          </Collapse>
          <div className="te-review-bar">
            <button className="icon-btn sm" disabled={!past.length || saving} onClick={undo} aria-label={t('common.actions.undo')} title={t('common.actions.undo') + ' (Ctrl+Z)'}>
              <Undo2 size={17} />
            </button>
            <button className="icon-btn sm" disabled={!future.length || saving} onClick={redo} aria-label={t('tags.save.redo')} title={t('tags.save.redo') + ' (Ctrl+Shift+Z)'}>
              <Redo2 size={17} />
            </button>
            <button className="te-review-sum" disabled={!count} aria-expanded={open} onClick={() => onOpen(!open)}>
              <Roll text={t('tags.save.pending', { count })} />
              {count > 0 && <small>{t('tags.save.changes', { count: countEdits(edits) })}</small>}
              <ChevronUp size={16} />
            </button>
            <button className="btn sm ghost" onClick={() => revert()} disabled={!count || saving}>
              {t('tags.save.discard')}
            </button>
            <button ref={write} className="btn sm primary" disabled={!count || saving} onClick={() => (open ? void writeEdits().then((ok) => ok && onOpen(false)) : onOpen(true))}>
              {saving ? <span className="spinner" /> : open && <Save size={15} />}
              {saving ? t('tags.save.writing') : open ? t('tags.save.write') : t('tags.save.review')}
            </button>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
