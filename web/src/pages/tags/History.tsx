import { ChevronRight, FolderOpen, Undo2 } from 'lucide-react'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { ApiError, tagsApi, type TagHistoryEntry, type TagHistorySummary } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useT } from '../../i18n'
import { toast } from '../../store/ui'
import { reportSave } from './Editor'
import { fieldName, same, show } from './fields'

const isTemp = (p: string) => (p.split('/').pop() ?? '').startsWith('.liner-move-')

/** a write-back's moves, those through a temporary name made one */
function shownMoves(moves: { from: string; to: string }[] = []) {
  return moves
    .filter((m) => !isTemp(m.from))
    .map((m) => (isTemp(m.to) ? { from: m.from, to: moves.find((n) => n.from === m.to)?.to ?? m.to } : m))
}

/** Every write to the files, each of which can be undone. */
export function History({ onOpen }: { onOpen: (p: string) => void }) {
  const t = useT()
  const [list, setList] = useState<TagHistorySummary[] | null>(null)
  const [open, setOpen] = useState<Record<string, TagHistoryEntry | 'loading'>>({})
  const [busy, setBusy] = useState('')

  const load = useCallback(() => {
    tagsApi.history().then(
      (r) => setList(r.entries),
      (e) => toast((e as Error).message, 'error'),
    )
  }, [])
  useEffect(load, [load])

  const toggle = async (id: string) => {
    if (open[id]) {
      setOpen(({ [id]: _, ...rest }) => rest)
      return
    }
    setOpen((o) => ({ ...o, [id]: 'loading' }))
    try {
      const e = await tagsApi.historyEntry(id)
      setOpen((o) => ({ ...o, [id]: e }))
    } catch (e) {
      setOpen(({ [id]: _, ...rest }) => rest)
      toast((e as Error).message, 'error')
    }
  }

  const undo = async (s: TagHistorySummary) => {
    if (!(await confirmDialog(t('tags.history.confirmUndo', { count: s.count }), { title: t('tags.save.confirmTitle'), confirmLabel: t('tags.history.undo') }))) return
    setBusy(s.id)
    try {
      let r
      try {
        r = await tagsApi.undo(s.id)
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'undoConflict') throw e
        if (!(await confirmDialog(t('tags.history.conflict'), { danger: true, confirmLabel: t('tags.history.undo') }))) return
        r = await tagsApi.undo(s.id, true)
      }
      reportSave(t, r, t('tags.history.undone', { count: r.files.length }))
      setOpen({})
      load()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="tg-history">
      <p className="faint">{t('tags.history.explain')}</p>
      {list && list.length === 0 && <div className="empty">{t('tags.history.empty')}</div>}
      <ul className="tg-hist-list">
        {list?.map((s) => {
          const e = open[s.id]
          return (
            <li key={s.id} className={s.undoneBy ? 'undone' : ''}>
              <div className="tg-hist-row">
                <button className={'tg-chev' + (e ? ' open' : '')} onClick={() => void toggle(s.id)} aria-label={t('tags.expand')}>
                  <ChevronRight size={15} />
                </button>
                <div className="tg-hist-main" onClick={() => void toggle(s.id)}>
                  <div>
                    <b>{s.folder || t('tags.library')}</b>
                    {s.kind === 'writeback' && <em className="chip">{t('tags.history.writebackTag')}</em>}
                    {s.undoOf && <em className="chip">{t('tags.history.undoTag')}</em>}
                    {s.undoneBy && <em className="chip">{t('tags.history.undoneTag')}</em>}
                  </div>
                  <div className="faint tg-small">
                    {new Date(s.time).toLocaleString()} · {s.user} · {t('tags.history.files', { count: s.count })}
                  </div>
                </div>
                <button className="icon-btn sm" title={t('tags.history.openFolder')} aria-label={t('tags.history.openFolder')} onClick={() => onOpen(s.folder)}>
                  <FolderOpen size={16} />
                </button>
                {!s.undoneBy && (
                  <button className="btn sm" disabled={busy === s.id} onClick={() => void undo(s)}>
                    <Undo2 size={14} /> {t('tags.history.undo')}
                  </button>
                )}
              </div>
              {e === 'loading' && <div className="faint tg-pad">{t('tags.loading')}</div>}
              {e && e !== 'loading' && (
                <table className="tg-hist-diff">
                  <tbody>
                    {shownMoves(e.moves).map((m) => (
                      <tr key={'m' + m.from}>
                        <td className="dim">{t('tags.history.moved')}</td>
                        <td className="old">{m.from}</td>
                        <td className="new">{m.to}</td>
                      </tr>
                    ))}
                    {e.added?.map((a) => (
                      <tr key={'a' + a.path}>
                        <td className="dim">{t(a.before ? 'tags.history.replaced' : 'tags.history.added')}</td>
                        <td colSpan={2}>{a.path}</td>
                      </tr>
                    ))}
                    {e.files.map((f) => {
                      const keys = [...new Set([...Object.keys(f.before), ...Object.keys(f.after)])].filter((k) => !same(f.before[k], f.after[k]))
                      return (
                        <Fragment key={f.path}>
                          <tr className="file">
                            <td colSpan={3}>{f.path.split('/').pop()}</td>
                          </tr>
                          {keys.map((k) => (
                            <tr key={k}>
                              <td className="dim">{fieldName(t, k)}</td>
                              <td className="old">{show(f.before[k]) || t('tags.emptyValue')}</td>
                              <td className="new">{show(f.after[k]) || t('tags.removedValue')}</td>
                            </tr>
                          ))}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
