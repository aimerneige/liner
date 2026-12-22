import { motion } from 'motion/react'
import { AlertTriangle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { tagsApi, type EncodingAnalysis, type FileTags, type TagFile } from '../../api/client'
import { useT } from '../../i18n'
import { springs } from '../../lib/motion'
import { entries, updatesFrom, type Entry } from './entries'
import { encodingName, fieldName } from './fields'
import type { TagsOf } from './survey'
import { ToolPanel } from './ToolPanel'

export interface ToolProps {
  files: TagFile[]
  /** the tags as edited so far */
  tagsOf: TagsOf
  onPreview: (up: Record<string, FileTags> | null) => void
  onApply: (up: Record<string, FileTags>) => void
  onClose: () => void
}

/** Garbled tags: each encoding they may really be in with what it makes of them, and one applied. */
export function EncodingTool({ files, tagsOf, onPreview, onApply, onClose }: ToolProps) {
  const t = useT()
  /** the analysis, and the texts it is of */
  const [done, setDone] = useState<{ a: EncodingAnalysis; es: Entry[]; byPath: Record<string, FileTags> } | null>(null)
  const [error, setError] = useState('')
  const [pick, setPick] = useState('')
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    let live = true
    const es = entries(files, tagsOf)
    tagsApi.encoding(es.map((e) => e.text)).then(
      (r) => {
        if (!live) return
        setDone({ a: r, es, byPath: Object.fromEntries(files.map((f) => [f.path, tagsOf(f)])) })
        setPick((p) => (r.results.some((x) => x.id === p) ? p : (r.results[0]?.id ?? '')))
      },
      (e) => live && setError((e as Error).message),
    )
    return () => {
      live = false
    }
  }, [files, tagsOf])
  const a = done?.a

  const nothing = !!a && a.suspects.every((s) => !s)
  const result = nothing ? undefined : a?.results.find((r) => r.id === pick)
  const keys = useMemo(() => [...new Set(result ? done!.es.flatMap((e, i) => (result.texts[i] === e.text ? [] : [e.key])) : [])], [done, result])
  const up = useMemo(
    () => (result ? updatesFrom(done!.es, result.texts, new Set(keys.filter((k) => !off.has(k))), (p) => done!.byPath[p] ?? {}) : {}),
    [done, result, keys, off],
  )
  useEffect(() => onPreview(up), [up, onPreview])

  // one garbled text tells the encodings apart better than any score
  const sample = a ? done!.es.findIndex((_, i) => a.suspects[i]) : -1
  const toggle = (k: string) => {
    const next = new Set(off)
    if (!next.delete(k)) next.add(k)
    setOff(next)
  }

  return (
    <ToolPanel
      title={t('tags.encoding.title')}
      sub={t('tags.fileCount', { count: files.length })}
      ready={Object.keys(up).length > 0}
      onApply={() => onApply(up)}
      onClose={onClose}
    >
      {error && <div className="te-error">{error}</div>}
      {!a && !error && [0, 1, 2, 3].map((i) => <div key={i} className="skel" style={{ height: 50 }} />)}
      {nothing && <p className="te-note">{t('tags.encoding.nothing')}</p>}
      {a && !nothing && (
        <>
          <p className="te-note">{t('tags.encoding.explain')}</p>
          <div className="te-encodings" role="radiogroup" aria-label={t('tags.encoding.title')}>
            {a.results.map((r, i) => (
              <motion.label
                key={r.id}
                className={(r.id === pick ? 'on' : '') + (r.invalid ? ' weak' : '')}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...springs.settle, delay: i * 0.03 }}
              >
                <input type="radio" name="te-encoding" checked={r.id === pick} onChange={() => setPick(r.id)} />
                {r.id === pick && <motion.i layoutId="te-encoding" className="te-pill" transition={springs.snap} />}
                <b>{r.texts[sample]}</b>
                <small>
                  {encodingName(t, r.id)}
                  {i === 0 && r.invalid === 0 && <em>{t('tags.encoding.likely')}</em>}
                  {r.invalid > 0 && ` · ${t('tags.encoding.invalid', { count: r.invalid })}`}
                </small>
              </motion.label>
            ))}
          </div>
          {result?.lossy && (
            <p className="te-note warn">
              <AlertTriangle size={15} />
              {t('tags.encoding.lossy')}
            </p>
          )}
          {keys.length > 0 ? (
            <div className="te-field">
              <span className="te-label">{t('tags.encoding.fixFields')}</span>
              <div className="te-toggles">
                {keys.map((k) => (
                  <button key={k} aria-pressed={!off.has(k)} onClick={() => toggle(k)}>
                    {fieldName(t, k)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            result && <p className="te-note">{t('tags.encoding.noChange')}</p>
          )}
        </>
      )}
    </ToolPanel>
  )
}
