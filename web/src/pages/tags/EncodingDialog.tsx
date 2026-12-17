import { AlertTriangle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { tagsApi, type EncodingAnalysis, type FileTags, type TagFile } from '../../api/client'
import { useT } from '../../i18n'
import { entries, updatesFrom } from './entries'
import { encodingName, fieldName } from './fields'
import { Modal } from './Modal'

/** Mojibake: preview each legacy encoding the tags may really be in, and apply one. */
export function EncodingDialog({
  files,
  tagsOf,
  onApply,
  onClose,
}: {
  files: TagFile[]
  tagsOf: (f: TagFile) => FileTags
  onApply: (updates: Record<string, FileTags>) => void
  onClose: () => void
}) {
  const t = useT()
  const es = useMemo(() => entries(files, tagsOf), [files, tagsOf])
  const [a, setA] = useState<EncodingAnalysis | null>(null)
  const [err, setErr] = useState('')
  const [pick, setPick] = useState('')
  const [keys, setKeys] = useState<Set<string>>(new Set())

  useEffect(() => {
    tagsApi.encoding(es.map((e) => e.text)).then(
      (r) => {
        setA(r)
        if (r.results[0]) setPick(r.results[0].id)
      },
      (x) => setErr((x as Error).message),
    )
  }, [es])

  const result = a?.results.find((r) => r.id === pick)
  const changed = useMemo(() => (result ? es.map((e, i) => ({ e, to: result.texts[i] })).filter((x) => x.to !== x.e.text) : []), [es, result])
  const changedKeys = useMemo(() => [...new Set(changed.map((c) => c.e.key))], [changed])
  useEffect(() => setKeys(new Set(changedKeys)), [changedKeys])

  const nothing = a && a.suspects.every((s) => !s)

  return (
    <Modal
      wide
      title={t('tags.encoding.title')}
      onClose={onClose}
      footer={
        <>
          <span className="faint tg-small">{t('tags.encoding.footer')}</span>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            {t('common.actions.cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!result || !changed.some((c) => keys.has(c.e.key))}
            onClick={() => {
              const byPath = Object.fromEntries(files.map((f) => [f.path, tagsOf(f)]))
              onApply(updatesFrom(es, result!.texts, keys, (p) => byPath[p]))
              onClose()
            }}
          >
            {t('tags.apply')}
          </button>
        </>
      }
    >
      {err && <div className="tg-err">{err}</div>}
      {!a && !err && <div className="faint">{t('tags.encoding.analyzing')}</div>}
      {nothing && <div className="faint">{t('tags.encoding.nothing')}</div>}
      {a && !nothing && (
        <>
          <p className="faint tg-small">{t('tags.encoding.explain')}</p>
          <div className="tg-enc-list">
            {a.results.map((r, i) => (
              <label key={r.id} className={'tg-enc' + (r.id === pick ? ' on' : '') + (r.invalid ? ' weak' : '')}>
                <input type="radio" name="enc" checked={r.id === pick} onChange={() => setPick(r.id)} />
                <span className="tg-enc-name">
                  {encodingName(t, r.id)}
                  {i === 0 && r.invalid === 0 && <em className="chip accent">{t('tags.encoding.likely')}</em>}
                </span>
                <span className="faint">
                  {r.invalid ? t('tags.encoding.invalid', { count: r.invalid }) : t('tags.encoding.allValid')} ·{' '}
                  {t('tags.encoding.score', { score: r.score.toFixed(2) })}
                </span>
              </label>
            ))}
          </div>
          {result?.lossy && (
            <div className="tg-warn">
              <AlertTriangle size={16} />
              <span>{t('tags.encoding.lossy')}</span>
            </div>
          )}
          {changedKeys.length > 0 && (
            <div className="tg-key-picks">
              {t('tags.encoding.fixFields')}
              {changedKeys.map((k) => (
                <label key={k} className="tg-chk">
                  <input
                    type="checkbox"
                    checked={keys.has(k)}
                    onChange={(e) =>
                      setKeys((s) => {
                        const n = new Set(s)
                        if (e.target.checked) n.add(k)
                        else n.delete(k)
                        return n
                      })
                    }
                  />
                  {fieldName(t, k)}
                </label>
              ))}
            </div>
          )}
          <div className="tg-preview">
            <table>
              <thead>
                <tr>
                  <th>{t('tags.columns.file')}</th>
                  <th>{t('tags.encoding.field')}</th>
                  <th>{t('tags.encoding.current')}</th>
                  <th>{t('tags.encoding.fixed')}</th>
                </tr>
              </thead>
              <tbody>
                {changed.map(({ e, to }, i) => (
                  <tr key={i} className={keys.has(e.key) ? '' : 'off'}>
                    <td className="dim ellip" title={e.path}>
                      {e.path.split('/').pop()}
                    </td>
                    <td className="dim">{fieldName(t, e.key)}</td>
                    <td className="old">{e.text}</td>
                    <td className="new">{to}</td>
                  </tr>
                ))}
                {changed.length === 0 && (
                  <tr>
                    <td colSpan={4} className="faint">
                      {t('tags.encoding.noChange')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
