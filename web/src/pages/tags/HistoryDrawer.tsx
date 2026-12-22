import { motion } from 'motion/react'
import { ChevronRight, FolderOpen, Undo2, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { tagsApi, type TagHistoryEntry, type TagHistorySummary } from '../../api/client'
import { Collapse } from '../../components/Collapse'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useI18n, useT } from '../../i18n'
import { springs } from '../../lib/motion'
import { toast } from '../../store/ui'
import { fieldName, same, show } from './fields'
import { undoWrites } from './saving'

const isTemp = (p: string) => (p.split('/').pop() ?? '').startsWith('.liner-move-')

/** a write-back's moves, those through a temporary name made one */
function shownMoves(moves: { from: string; to: string }[] = []) {
  return moves
    .filter((m) => !isTemp(m.from))
    .map((m) => (isTemp(m.to) ? { from: m.from, to: moves.find((n) => n.from === m.to)?.to ?? m.to } : m))
}

/** Every write to the files, day by day, each of which can be undone. Lies over the editor, which stays as it is. */
export function HistoryDrawer({ onOpen, onClose, onUndone }: { onOpen: (p: string) => void; onClose: () => void; onUndone: () => void }) {
  const { t, locale } = useI18n()
  const [list, setList] = useState<TagHistorySummary[] | null>(null)
  const [open, setOpen] = useState('')
  const [details, setDetails] = useState<Record<string, TagHistoryEntry>>({})
  const [busy, setBusy] = useState('')

  const load = useCallback(() => {
    tagsApi.history().then(
      (r) => setList(r.entries),
      (e) => toast((e as Error).message, 'error'),
    )
  }, [])
  useEffect(load, [load])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // a question asked on top of it takes the key
      if (e.key !== 'Escape' || document.querySelector('.confirm-modal')) return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const toggle = async (id: string) => {
    if (open === id) return setOpen('')
    if (!details[id]) {
      try {
        const e = await tagsApi.historyEntry(id)
        setDetails((d) => ({ ...d, [id]: e }))
      } catch (e) {
        return void toast((e as Error).message, 'error')
      }
    }
    setOpen(id)
  }

  const undo = async (s: TagHistorySummary) => {
    if (!(await confirmDialog(t('tags.history.confirmUndo', { count: s.count }), { title: t('tags.save.confirmTitle'), confirmLabel: t('tags.history.undo') }))) return
    setBusy(s.id)
    if (await undoWrites([s.id])) {
      load()
      onUndone()
    }
    setBusy('')
  }

  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' })
  const days = new Map<string, TagHistorySummary[]>()
  for (const s of list ?? []) {
    const d = day.format(new Date(s.time))
    days.set(d, [...(days.get(d) ?? []), s])
  }

  return createPortal(
    <>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside
        className="drawer te-history"
        role="dialog"
        aria-modal="true"
        aria-label={t('tags.history.title')}
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
        transition={springs.settle}
      >
        <header className="drawer-head">
          <h2>{t('tags.history.title')}</h2>
          <span className="spacer" />
          <button className="icon-btn" onClick={onClose} aria-label={t('common.actions.close')}>
            <X size={18} />
          </button>
        </header>
        <div className="drawer-body">
          <p className="te-note">{t('tags.history.explain')}</p>
          {!list && [0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 58, marginTop: 10 }} />)}
          {list?.length === 0 && <div className="empty">{t('tags.history.empty')}</div>}
          {[...days].map(([d, entries]) => (
            <section key={d}>
              <h3>{d}</h3>
              <ul>
                {entries.map((s) => (
                  <li key={s.id} className={'te-write' + (s.undoneBy ? ' undone' : '') + (open === s.id ? ' open' : '')}>
                    <div className="te-write-row">
                      <button className="te-write-main" aria-expanded={open === s.id} onClick={() => void toggle(s.id)}>
                        <ChevronRight size={15} />
                        <span>
                          <b>{s.folder || t('tags.library')}</b>
                          <small>
                            {time.format(new Date(s.time))} · {s.user} · {t('tags.history.files', { count: s.count })}
                            {s.kind === 'writeback' && <em>{t('tags.history.writebackTag')}</em>}
                            {s.undoOf && <em>{t('tags.history.undoTag')}</em>}
                            {s.undoneBy && <em>{t('tags.history.undoneTag')}</em>}
                          </small>
                        </span>
                      </button>
                      <button className="icon-btn sm" title={t('tags.history.openFolder')} aria-label={t('tags.history.openFolder')} onClick={() => onOpen(s.folder)}>
                        <FolderOpen size={16} />
                      </button>
                      {!s.undoneBy && (
                        <button className="btn sm" disabled={!!busy} onClick={() => void undo(s)}>
                          {busy === s.id ? <span className="spinner" /> : <Undo2 size={14} />} {t('tags.history.undo')}
                        </button>
                      )}
                    </div>
                    <Collapse open={open === s.id && !!details[s.id]}>
                      <Changes entry={details[s.id]} />
                    </Collapse>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </motion.aside>
    </>,
    document.body,
  )
}

function Changes({ entry: e }: { entry: TagHistoryEntry }) {
  const t = useT()
  return (
    <dl className="te-diff">
      {shownMoves(e.moves).map((m) => (
        <Fragment key={'m' + m.from}>
          <dt>{t('tags.history.moved')}</dt>
          <dd>
            <s>{m.from}</s>
            <b>{m.to}</b>
          </dd>
        </Fragment>
      ))}
      {e.added?.map((a) => (
        <Fragment key={'a' + a.path}>
          <dt>{t(a.before ? 'tags.history.replaced' : 'tags.history.added')}</dt>
          <dd>{a.path}</dd>
        </Fragment>
      ))}
      {e.files.map((f) => (
        <Fragment key={f.path}>
          <dt className="file">{f.path.split('/').pop()}</dt>
          {[...new Set([...Object.keys(f.before), ...Object.keys(f.after)])]
            .filter((k) => !same(f.before[k], f.after[k]))
            .map((k) => (
              <Fragment key={k}>
                <dt>{fieldName(t, k)}</dt>
                <dd>
                  <s>{show(f.before[k]) || t('tags.emptyValue')}</s>
                  <b>{show(f.after[k]) || t('tags.removedValue')}</b>
                </dd>
              </Fragment>
            ))}
        </Fragment>
      ))}
    </dl>
  )
}
