import { useMemo, useState } from 'react'
import type { FileTags, TagFile } from '../../api/client'
import { useT, type TranslateFn } from '../../i18n'
import { fieldName, show, stem } from './fields'
import { Modal } from './Modal'
import { compile, extract, FOLDER_PRESETS, PRESETS, type PatternError } from './pattern'

const STORE = 'liner.tags.pattern'

const patternError = (t: TranslateFn, e: PatternError) =>
  e.error === 'unknownField' ? t('tags.filename.unknownField', { name: e.name }) : t('tags.filename.noFields')

/** Tags read from file names (and the folder name) with a pattern. */
export function FilenameDialog({
  files,
  folder,
  tagsOf,
  onApply,
  onClose,
}: {
  files: TagFile[]
  folder: string
  tagsOf: (f: TagFile) => FileTags
  onApply: (updates: Record<string, FileTags>) => void
  onClose: () => void
}) {
  const t = useT()
  const [pattern, setPattern] = useState(() => localStorage.getItem(STORE) ?? PRESETS[0])
  const [greedy, setGreedy] = useState(true)
  const [folderPattern, setFolderPattern] = useState('')
  const [onlyEmpty, setOnlyEmpty] = useState(false)

  const folderName = folder.split('/').pop() ?? ''
  const c = useMemo(() => compile(pattern, greedy), [pattern, greedy])
  const fc = useMemo(() => (folderPattern.trim() ? compile(folderPattern, greedy) : null), [folderPattern, greedy])
  const fromFolder = fc && !('error' in fc) ? extract(folderName, fc) : null

  const rows = useMemo(
    () =>
      files.map((f) => {
        const got = 'error' in c ? null : extract(stem(f.name), c)
        return { f, got: got || fromFolder ? { ...(fromFolder ?? {}), ...(got ?? {}) } : null, matched: !!got }
      }),
    [files, c, fromFolder],
  )
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r.got ?? {})))]
  const misses = rows.filter((r) => !r.matched).length

  const apply = () => {
    const up: Record<string, FileTags> = {}
    for (const r of rows) {
      if (!r.got) continue
      const cur = tagsOf(r.f)
      for (const [k, v] of Object.entries(r.got)) {
        if (onlyEmpty && show(cur[k])) continue
        ;(up[r.f.path] ??= {})[k] = [v]
      }
    }
    localStorage.setItem(STORE, pattern)
    onApply(up)
    onClose()
  }

  return (
    <Modal
      wide
      title={t('tags.filename.title')}
      onClose={onClose}
      footer={
        <>
          {misses > 0 && !('error' in c) && <span className="tg-warn-text">{t('tags.filename.misses', { count: misses })}</span>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            {t('common.actions.cancel')}
          </button>
          <button className="btn primary" disabled={!keys.length} onClick={apply}>
            {t('tags.filename.apply', { count: rows.filter((r) => r.got).length })}
          </button>
        </>
      }
    >
      <div className="tg-form">
        <label htmlFor="tg-pattern">{t('tags.filename.pattern')}</label>
        <div>
          <input id="tg-pattern" className="input tg-mono" value={pattern} onChange={(e) => setPattern(e.target.value)} spellCheck={false} />
          <div className="tg-presets">
            {PRESETS.map((p) => (
              <button key={p} className={'tg-preset' + (p === pattern ? ' on' : '')} onClick={() => setPattern(p)}>
                {p}
              </button>
            ))}
          </div>
          {'error' in c && <div className="tg-err">{patternError(t, c)}</div>}
        </div>
        <label htmlFor="tg-folder-pattern">{t('tags.filename.folderPattern')}</label>
        <div>
          <input
            id="tg-folder-pattern"
            className="input tg-mono"
            value={folderPattern}
            placeholder={t('tags.filename.folderPlaceholder')}
            onChange={(e) => setFolderPattern(e.target.value)}
            spellCheck={false}
          />
          <div className="tg-presets">
            {FOLDER_PRESETS.map((p) => (
              <button key={p} className={'tg-preset' + (p === folderPattern ? ' on' : '')} onClick={() => setFolderPattern(p)}>
                {p}
              </button>
            ))}
          </div>
          <div className="faint tg-small">
            {t('tags.filename.folder')} <span className="tg-mono">{folderName}</span>
            {fc && ('error' in fc ? <span className="tg-err-text"> · {patternError(t, fc)}</span> : !fromFolder && <span className="tg-err-text"> · {t('tags.filename.noMatch')}</span>)}
          </div>
        </div>
        <span />
        <div className="tg-opts">
          <label className="tg-chk">
            <input type="checkbox" checked={greedy} onChange={(e) => setGreedy(e.target.checked)} />
            {t('tags.filename.greedy')}
          </label>
          <label className="tg-chk">
            <input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} />
            {t('tags.filename.onlyEmpty')}
          </label>
        </div>
      </div>
      <p className="faint tg-small">{t('tags.filename.help')}</p>
      <div className="tg-preview">
        <table>
          <thead>
            <tr>
              <th>{t('tags.filename.fileName')}</th>
              {keys.map((k) => (
                <th key={k}>{fieldName(t, k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ f, got, matched }) => (
              <tr key={f.path} className={matched ? '' : 'off'}>
                <td className="dim ellip" title={f.name}>
                  {stem(f.name)}
                </td>
                {keys.map((k) => (
                  <td key={k} className={got?.[k] && got[k] !== show(tagsOf(f)[k]) ? 'new' : 'dim'}>
                    {got?.[k] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
