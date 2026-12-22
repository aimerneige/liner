import { useEffect, useMemo, useRef, useState } from 'react'
import type { FileTags } from '../../api/client'
import { useT, type TranslateFn } from '../../i18n'
import { Switch } from '../settings/parts'
import type { ToolProps } from './EncodingTool'
import { fieldName, same, show, stem } from './fields'
import { compile, extract, FOLDER_PRESETS, PLACEHOLDERS, PRESETS, segments, type PatternError } from './pattern'
import { ToolPanel } from './ToolPanel'

const STORE = 'liner.tags.pattern'

const problem = (t: TranslateFn, e: PatternError) =>
  e.error === 'unknownField' ? t('tags.filename.unknownField', { name: e.name }) : t('tags.filename.noFields')

/** Tags read from the names of the files, and of their folder, with a pattern. */
export function FilenameTool({ files, folder, tagsOf, onPreview, onApply, onClose }: ToolProps & { folder: string }) {
  const t = useT()
  const [pattern, setPattern] = useState(() => localStorage.getItem(STORE) ?? bestPreset(files.map((f) => stem(f.name))))
  const [folderPattern, setFolderPattern] = useState('')
  const [greedy, setGreedy] = useState(true)
  const [onlyEmpty, setOnlyEmpty] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const folderName = folder.split('/').pop() ?? ''
  const c = useMemo(() => compile(pattern, greedy), [pattern, greedy])
  const fc = useMemo(() => (folderPattern.trim() ? compile(folderPattern, greedy) : null), [folderPattern, greedy])
  const fromFolder = useMemo(() => (fc && !('error' in fc) ? extract(folderName, fc) : null), [fc, folderName])

  const { up, misses } = useMemo(() => {
    const up: Record<string, FileTags> = {}
    let misses = 0
    for (const f of files) {
      const got = 'error' in c ? null : extract(stem(f.name), c)
      if (!got) misses++
      for (const [k, v] of Object.entries({ ...fromFolder, ...got })) {
        const now = tagsOf(f)[k]
        if (same(now, [v]) || (onlyEmpty && show(now))) continue
        ;(up[f.path] ??= {})[k] = [v]
      }
    }
    return { up, misses }
  }, [files, c, fromFolder, onlyEmpty, tagsOf])
  useEffect(() => onPreview(up), [up, onPreview])

  const count = Object.keys(up).length
  /** puts a field into the pattern where the cursor is */
  const insert = (name: string) => {
    const el = input.current
    const token = `%${name}%`
    const at = el?.selectionStart ?? pattern.length
    setPattern(pattern.slice(0, at) + token + pattern.slice(el?.selectionEnd ?? at))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(at + token.length, at + token.length)
    })
  }

  return (
    <ToolPanel
      title={t('tags.filename.title')}
      sub={t('tags.fileCount', { count: files.length })}
      ready={count > 0}
      apply={count ? t('tags.filename.apply', { count }) : undefined}
      note={misses > 0 && !('error' in c) ? t('tags.filename.misses', { count: misses }) : undefined}
      onApply={() => {
        localStorage.setItem(STORE, pattern)
        onApply(up)
      }}
      onClose={onClose}
    >
      <div className="te-field">
        <label className="te-label" htmlFor="te-pattern">
          {t('tags.filename.pattern')}
        </label>
        <input id="te-pattern" ref={input} className="input mono" value={pattern} onChange={(e) => setPattern(e.target.value)} spellCheck={false} />
        {'error' in c ? <div className="te-error">{problem(t, c)}</div> : files[0] && <Sample text={stem(files[0].name)} pattern={c} />}
        <div className="te-tokens">
          {Object.keys(PLACEHOLDERS).map((name) => (
            <button key={name} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(name)}>
              {PLACEHOLDERS[name] ? fieldName(t, PLACEHOLDERS[name]) : t('tags.filename.skip')}
            </button>
          ))}
        </div>
        <Presets of={PRESETS} value={pattern} onPick={setPattern} />
      </div>
      <div className="te-field">
        <label className="te-label" htmlFor="te-folder-pattern">
          {t('tags.filename.folderPattern')}
        </label>
        <input
          id="te-folder-pattern"
          className="input mono"
          value={folderPattern}
          placeholder={t('tags.filename.folderPlaceholder')}
          onChange={(e) => setFolderPattern(e.target.value)}
          spellCheck={false}
        />
        {fc &&
          ('error' in fc ? (
            <div className="te-error">{problem(t, fc)}</div>
          ) : (
            <Sample text={folderName} pattern={fc} />
          ))}
        <Presets of={FOLDER_PRESETS} value={folderPattern} onPick={setFolderPattern} />
      </div>
      <Toggle label={t('tags.filename.onlyEmpty')} on={onlyEmpty} onChange={setOnlyEmpty} />
      <Toggle label={t('tags.filename.greedy')} on={greedy} onChange={setGreedy} />
    </ToolPanel>
  )
}

/** The preset that reads the most names, the first of them if several do. */
function bestPreset(names: string[]) {
  let best = PRESETS[0]
  let most = 0
  for (const p of PRESETS) {
    const c = compile(p)
    if ('error' in c) continue
    const n = names.filter((x) => extract(x, c)).length
    if (n > most) [best, most] = [p, n]
  }
  return best
}

/** A name with the parts the pattern takes from it marked, and what each becomes. */
function Sample({ text, pattern }: { text: string; pattern: Parameters<typeof segments>[1] }) {
  const t = useT()
  const parts = segments(text, pattern)
  return (
    <div className={'te-sample' + (parts ? '' : ' none')}>
      {parts ? (
        parts.map((p, i) =>
          p.key === undefined ? (
            <span key={i}>{p.text}</span>
          ) : (
            <mark key={i} className={p.key ? '' : 'skip'}>
              {p.text}
              <small>{p.key ? fieldName(t, p.key) : t('tags.filename.skip')}</small>
            </mark>
          ),
        )
      ) : (
        <>
          <span>{text}</span>
          <em>{t('tags.filename.noMatch')}</em>
        </>
      )}
    </div>
  )
}

function Presets({ of, value, onPick }: { of: readonly string[]; value: string; onPick: (p: string) => void }) {
  return (
    <div className="te-presets">
      {of.map((p) => (
        <button key={p} className={p === value ? 'on' : ''} onClick={() => onPick(p)}>
          {p}
        </button>
      ))}
    </div>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="te-field line">
      <span className="te-label">{label}</span>
      <Switch label={label} on={on} onChange={onChange} />
    </div>
  )
}
