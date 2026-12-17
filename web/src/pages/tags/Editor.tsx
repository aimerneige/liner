import { AlertTriangle, ChevronRight, FileAudio, Folder, Languages, ListOrdered, RefreshCw, Save, TextCursorInput, Undo2 } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useState, type KeyboardEvent, type RefObject } from 'react'
import { tagsApi, type EncodingResult, type FileTags, type TagFile, type TagFolder, type TagSaveResult } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { serverErrorMessage, useT } from '../../i18n'
import { toast } from '../../store/ui'
import { BatchDialog } from './BatchDialog'
import { EncodingDialog } from './EncodingDialog'
import { entries } from './entries'
import { COLUMNS, diff, encodingName, fieldName, parse, same, setTag, show } from './fields'
import { FileDetails } from './FileDetails'
import { FilenameDialog } from './FilenameDialog'

type Dialog = 'enc' | 'name' | 'batch' | null

/** Tells how a write went: written files, failures, history. */
export function reportSave(t: ReturnType<typeof useT>, r: TagSaveResult, done: string, showHistory?: () => void) {
  if (r.files.length) toast(done, 'success', r.history && showHistory ? { label: t('tags.save.viewHistory'), run: showHistory } : undefined)
  if (r.historyError) toast(t('tags.save.historyFailed', { error: r.historyError }), 'error')
  if (r.errors.length) {
    const e = r.errors[0]
    toast(t('tags.save.failed', { count: r.errors.length, error: `${e.path.split('/').pop()}: ${serverErrorMessage(e.code) ?? e.error}` }), 'error')
  }
}

/** One folder's audio files as an editable table. */
export function Editor({
  path,
  onOpen,
  dirtyRef,
  onShowHistory,
}: {
  path: string
  onOpen: (p: string) => void
  dirtyRef: RefObject<boolean>
  onShowHistory: () => void
}) {
  const t = useT()
  const [folder, setFolder] = useState<TagFolder | null>(null)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<Record<string, FileTags>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [dialog, setDialog] = useState<Dialog>(null)
  const [saving, setSaving] = useState(false)
  const [hint, setHint] = useState<{ best: EncodingResult; bad: Set<string> } | null>(null)

  const load = useCallback(() => {
    setError('')
    tagsApi.dir(path).then(
      (l) => {
        setFolder(l)
        setDrafts({})
      },
      (e) => setError((e as Error).message),
    )
  }, [path])
  useEffect(load, [load])

  const files = useMemo(() => folder?.files ?? [], [folder])
  const tagsOf = useCallback((f: TagFile) => drafts[f.path] ?? f.tags, [drafts])
  const changes = useMemo(() => diff(files, drafts), [files, drafts])
  useEffect(() => {
    dirtyRef.current = changes.length > 0
  }, [changes, dirtyRef])
  useEffect(
    () => () => {
      dirtyRef.current = false
    },
    [dirtyRef],
  )

  // look for mojibake in the saved tags
  useEffect(() => {
    setHint(null)
    if (!files.length) return
    const es = entries(files, (f) => f.tags)
    tagsApi.encoding(es.map((e) => e.text)).then(
      (a) => {
        const best = a.results[0]
        if (!best || best.invalid > 0 || best.gain < 1) return
        const bad = new Set<string>()
        es.forEach((e, i) => a.suspects[i] && best.texts[i] !== e.text && bad.add(e.path + '\0' + e.key))
        if (bad.size) setHint({ best, bad })
      },
      () => {},
    )
  }, [files])

  // flagged cells not edited yet
  const pending = hint
    ? files.flatMap((f) => Object.keys(f.tags).filter((k) => hint.bad.has(f.path + '\0' + k) && same(f.tags[k], tagsOf(f)[k]))).length
    : 0

  const set = (f: TagFile, key: string, values: string[]) => setDrafts((d) => ({ ...d, [f.path]: setTag(d[f.path] ?? f.tags, key, values) }))

  const applyUpdates = (up: Record<string, FileTags>) =>
    setDrafts((d) => {
      const next = { ...d }
      for (const f of files) {
        const u = up[f.path]
        if (!u) continue
        let tags = next[f.path] ?? f.tags
        for (const [k, v] of Object.entries(u)) tags = setTag(tags, k, v)
        next[f.path] = tags
      }
      return next
    })

  const targets = selected.size ? files.filter((f) => selected.has(f.path)) : files
  const common = (key: string) => {
    const vals = new Set(targets.map((f) => show(tagsOf(f)[key])))
    return vals.size === 1 ? [...vals][0] : null
  }

  const save = async () => {
    const ok = await confirmDialog(t('tags.save.confirm', { count: changes.length }), {
      title: t('tags.save.confirmTitle'),
      confirmLabel: t('tags.save.write'),
    })
    if (!ok) return
    setSaving(true)
    try {
      const r = await tagsApi.save(path, changes)
      const byPath = Object.fromEntries(r.files.map((f) => [f.path, f]))
      setFolder((l) => l && { ...l, files: l.files.map((f) => byPath[f.path] ?? f) })
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([p]) => !byPath[p])))
      const n = r.files.length
      reportSave(t, r, r.scan ? t('tags.save.doneScan', { count: n }) : t('tags.save.done', { count: n }), onShowHistory)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  // Enter and the arrows move to the same column in the next row
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const el = e.currentTarget
    const row = Number(el.dataset.row) + (e.key === 'ArrowUp' ? -1 : 1)
    const next = document.querySelector<HTMLInputElement>(`.tg-grid input[data-col="${el.dataset.col}"][data-row="${row}"]`)
    if (next) {
      e.preventDefault()
      next.focus()
      next.select()
    }
  }

  const crumbs = path ? path.split('/') : []
  const allSel = files.length > 0 && selected.size === files.length
  const toggleIn = (s: Set<string>, p: string) => {
    const n = new Set(s)
    if (n.has(p)) n.delete(p)
    else n.add(p)
    return n
  }

  return (
    <div className="tg-editor">
      <div className="tg-ed-head">
        <div className="tg-crumbs">
          <button onClick={() => onOpen('')}>{t('tags.library')}</button>
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              <ChevronRight size={14} />
              <button onClick={() => onOpen(crumbs.slice(0, i + 1).join('/'))} className={i === crumbs.length - 1 ? 'cur' : ''}>
                {c}
              </button>
            </Fragment>
          ))}
        </div>
        {files.length > 0 && (
          <div className="tg-toolbar">
            <button className="btn sm" onClick={() => setDialog('enc')}>
              <Languages size={15} /> {t('tags.tools.encoding')}
            </button>
            <button className="btn sm" onClick={() => setDialog('name')}>
              <TextCursorInput size={15} /> {t('tags.tools.filename')}
            </button>
            <button className="btn sm" onClick={() => setDialog('batch')}>
              <ListOrdered size={15} /> {selected.size ? t('tags.tools.batchCount', { count: selected.size }) : t('tags.tools.batch')}
            </button>
            <span className="spacer" />
            <button
              className="icon-btn sm"
              title={t('tags.tools.reload')}
              aria-label={t('tags.tools.reload')}
              onClick={async () => (!changes.length || (await confirmDialog(t('tags.confirmReload')))) && load()}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        )}
      </div>

      {error && <div className="tg-err tg-pad">{error}</div>}
      {!folder && !error && <div className="faint tg-pad">{t('tags.loading')}</div>}

      {hint && pending > 0 && (
        <div className="tg-banner">
          <AlertTriangle size={17} />
          <span>{t('tags.mojibakeHint', { count: pending, encoding: encodingName(t, hint.best.id) })}</span>
          <button className="btn sm" onClick={() => setDialog('enc')}>
            {t('tags.previewFix')}
          </button>
        </div>
      )}

      {folder && folder.dirs.length > 0 && (
        <div className="tg-subdirs">
          {folder.dirs.map((d) => (
            <button key={d.path} className="tg-subdir" onClick={() => onOpen(d.path)}>
              <Folder size={14} /> {d.name}
            </button>
          ))}
        </div>
      )}
      {folder && files.length === 0 && <div className="empty">{folder.dirs.length ? t('tags.openSubfolder') : t('tags.emptyFolder')}</div>}

      {files.length > 0 && (
        <div className="tg-grid-wrap">
          <table className="tg-grid">
            <colgroup>
              <col style={{ width: 34 }} />
              <col style={{ width: 200 }} />
              {COLUMNS.map((c) => (
                <col key={c.key} style={{ width: c.width }} />
              ))}
              <col style={{ width: 56 }} />
            </colgroup>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    checked={allSel}
                    onChange={() => setSelected(allSel ? new Set() : new Set(files.map((f) => f.path)))}
                    aria-label={t('tags.selectAll')}
                  />
                </th>
                <th>{t('tags.columns.file')}</th>
                {COLUMNS.map((c) => (
                  <th key={c.key}>{fieldName(t, c.key)}</th>
                ))}
                <th>{fieldName(t, 'COMPILATION')}</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f, row) => {
                const tags = tagsOf(f)
                const isOpen = open.has(f.path)
                const rowDirty = changes.some((c) => c.path === f.path)
                return (
                  <Fragment key={f.path}>
                    <tr className={(selected.has(f.path) ? 'sel ' : '') + (rowDirty ? 'dirty-row' : '')}>
                      <td>
                        <input type="checkbox" checked={selected.has(f.path)} onChange={() => setSelected((s) => toggleIn(s, f.path))} aria-label={f.name} />
                      </td>
                      <td>
                        <button className={'tg-fname' + (isOpen ? ' open' : '')} title={f.error ?? f.name} onClick={() => setOpen((s) => toggleIn(s, f.path))}>
                          <ChevronRight size={13} />
                          <FileAudio size={14} />
                          <span>{f.name}</span>
                        </button>
                      </td>
                      {COLUMNS.map((c) => {
                        const dirty = !same(f.tags[c.key], tags[c.key])
                        const bad = !dirty && hint?.bad.has(f.path + '\0' + c.key)
                        return (
                          <td key={c.key} className={(dirty ? 'dirty ' : '') + (bad ? 'bad' : '')}>
                            <input
                              data-row={row}
                              data-col={c.key}
                              value={show(tags[c.key])}
                              aria-label={fieldName(t, c.key)}
                              onChange={(e) => set(f, c.key, parse(e.target.value))}
                              onKeyDown={onKey}
                              title={dirty ? t('tags.was', { value: show(f.tags[c.key]) || t('tags.emptyValue') }) : undefined}
                              spellCheck={false}
                            />
                          </td>
                        )
                      })}
                      <td className={'center' + (same(f.tags.COMPILATION, tags.COMPILATION) ? '' : ' dirty')}>
                        <input
                          type="checkbox"
                          checked={show(tags.COMPILATION) === '1'}
                          onChange={(e) => set(f, 'COMPILATION', e.target.checked ? ['1'] : [])}
                          aria-label={fieldName(t, 'COMPILATION')}
                        />
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="tg-details-tr">
                        <td colSpan={COLUMNS.length + 3}>
                          <FileDetails file={f} tags={tags} onSet={(k, v) => set(f, k, v)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {changes.length > 0 && (
        <div className="tg-savebar">
          <AlertTriangle size={16} />
          <span>{t('tags.save.pending', { count: changes.length })}</span>
          <span className="spacer" />
          <button className="btn sm" onClick={() => setDrafts({})} disabled={saving}>
            <Undo2 size={15} /> {t('tags.save.discard')}
          </button>
          <button className="btn sm primary" onClick={() => void save()} disabled={saving}>
            <Save size={15} /> {saving ? t('tags.save.writing') : t('tags.save.write')}
          </button>
        </div>
      )}

      {dialog === 'enc' && <EncodingDialog files={targets} tagsOf={tagsOf} onApply={applyUpdates} onClose={() => setDialog(null)} />}
      {dialog === 'name' && <FilenameDialog files={targets} folder={path} tagsOf={tagsOf} onApply={applyUpdates} onClose={() => setDialog(null)} />}
      {dialog === 'batch' && <BatchDialog files={targets} common={common} onApply={applyUpdates} onClose={() => setDialog(null)} />}
    </div>
  )
}
