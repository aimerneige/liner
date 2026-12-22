import { ArrowDown01, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { tagsApi, type FileTags, type TagFile } from '../../api/client'
import { Collapse } from '../../components/Collapse'
import { useT } from '../../i18n'
import { Switch } from '../settings/parts'
import { edited, useDrafts, type Edits } from './drafts'
import { fieldName, fmtSize, isNamed, parse, show } from './fields'
import { usual, variants } from './survey'
import { TagInput } from './TagInput'

/** Tags with a place of their own; the others are listed below them. */
const OWN = ['TITLE', 'TRACKNUMBER', 'DISCNUMBER', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'DATE', 'GENRE', 'COMPILATION']
const LONG = new Set(['LYRICS', 'UNSYNCEDLYRICS', 'COMMENT', 'DESCRIPTION'])
/** values shown to choose from where the files differ */
const CHOICES = 6

/**
 * Edits the tags of the songs picked in the list, or of the whole folder
 * while none is. Where they differ it says so, and offers what there is.
 */
export function Inspector({
  files,
  all,
  edits,
  whole,
  focus,
  onClear,
}: {
  /** what is edited */
  files: TagFile[]
  /** every song of the folder, for what is usual in it */
  all: TagFile[]
  edits: Edits
  /** nothing is picked: the whole folder is edited */
  whole: boolean
  /** a field to go to, asked for by the list's header or an issue */
  focus?: { key: string; at: number }
  onClear: () => void
}) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const one = files.length === 1 && !whole ? files[0] : undefined
  const tagsOf = (f: TagFile) => edited(f, edits[f.path])
  const scope = whole ? '' : files.map((f) => f.path).join('\0')

  useEffect(() => {
    if (!focus) return
    const el = root.current?.querySelector<HTMLInputElement>(`[data-field="${focus.key}"] :is(input, textarea)`)
    el?.focus()
    el?.select?.()
  }, [focus])

  const set = (key: string, values: string[], typing = false) =>
    useDrafts.getState().edit(Object.fromEntries(files.map((f) => [f.path, { [key]: values }])), typing ? key + '\0' + scope : undefined)
  const revert = (key: string) =>
    useDrafts.getState().edit(Object.fromEntries(files.map((f) => [f.path, { [key]: f.tags[key] ?? [] }])))
  const isDirty = (key: string) => files.some((f) => edits[f.path]?.[key])

  const field = (key: string, extra?: { choices?: boolean; className?: string }) => {
    const vs = variants(files, tagsOf, key)
    const mixed = vs.length > 1
    const value = mixed ? '' : (vs[0]?.value ?? '')
    const norm = one && extra?.choices ? usual(all, tagsOf, key) : undefined
    const offers = mixed ? vs.filter((v) => v.value) : norm && norm !== value ? [{ value: norm, count: 0 }] : []
    return (
      <Field key={key} name={key} dirty={isDirty(key)} onRevert={() => revert(key)} className={extra?.className}>
        <TagInput
          value={value}
          aria-label={fieldName(t, key)}
          placeholder={mixed ? t('tags.scope.mixed') : t('tags.emptyValue')}
          onText={(v) => set(key, v, true)}
          onDone={useDrafts.getState().endRun}
        />
        {extra?.choices !== false && (
          <Collapse open={offers.length > 0}>
            <div className="te-offers">
              {offers.slice(0, CHOICES).map((o) => (
                <button key={o.value} onClick={() => set(key, parse(o.value))} title={o.value}>
                  <span>{o.value}</span>
                  {o.count > 0 && <small>{o.count}</small>}
                </button>
              ))}
            </div>
          </Collapse>
        )}
      </Field>
    )
  }

  const compilation = files.filter((f) => show(tagsOf(f).COMPILATION) === '1').length
  const others = [...new Set(files.flatMap((f) => [...Object.keys(f.tags), ...Object.keys(edits[f.path] ?? {})]))].filter((k) => !OWN.includes(k)).sort()
  const pictured = files.find((f) => f.images > 0)
  const renumber = () => useDrafts.getState().edit(Object.fromEntries(files.map((f, i) => [f.path, { TRACKNUMBER: [String(i + 1)] }])))

  return (
    <div className="te-inspector" ref={root}>
      <header className="te-scope">
        {pictured ? (
          <img key={pictured.path} src={tagsApi.imageUrl(pictured.path, pictured.modTime)} alt={t('tags.details.cover')} />
        ) : (
          <span className="te-nopic" title={t('tags.details.noCover')} />
        )}
        <div>
          <strong title={one?.name}>{one ? show(tagsOf(one).TITLE) || one.name : whole ? t('tags.scope.all') : t('tags.scope.many', { count: files.length })}</strong>
          <small>{one ? techOf(one) : whole ? t('tags.scope.hint', { count: files.length }) : t('tags.scope.manyHint')}</small>
        </div>
        {!whole && (
          <button className="icon-btn sm" onClick={onClear} aria-label={t('tags.clearSelection')} title={t('tags.clearSelection')}>
            <X size={16} />
          </button>
        )}
      </header>

      <div className="te-fields">
        {one && (
          <>
            {field('TITLE', { choices: false })}
            <div className="te-pair">
              {field('TRACKNUMBER', { choices: false })}
              {field('DISCNUMBER', { choices: false })}
            </div>
          </>
        )}
        {field('ALBUM', { choices: true })}
        {field('ALBUMARTIST', { choices: true })}
        {field('ARTIST', { choices: true })}
        <div className="te-pair">
          {field('DATE', { choices: true })}
          {field('GENRE', { choices: true })}
        </div>
        {!one && field('DISCNUMBER')}
        <div className={'te-field line' + (isDirty('COMPILATION') ? ' dirty' : '')} data-field="COMPILATION">
          <span className="te-label">
            {fieldName(t, 'COMPILATION')}
            {compilation > 0 && compilation < files.length && <small>{t('tags.scope.mixed')}</small>}
          </span>
          <Switch
            label={fieldName(t, 'COMPILATION')}
            on={compilation === files.length}
            onChange={(on) => set('COMPILATION', on ? ['1'] : [])}
          />
        </div>
        {!one && files.length > 1 && (
          <button className="te-wide" onClick={renumber}>
            <ArrowDown01 size={16} /> {t('tags.renumber', { count: files.length })}
          </button>
        )}

        <div className="te-part">{t('tags.details.more')}</div>
        {others.map((k) => {
          const vs = variants(files, tagsOf, k)
          const mixed = vs.length > 1
          const gone = files.every((f) => !tagsOf(f)[k])
          const was = variants(files, (f) => f.tags, k)
          const value = gone ? (was.length === 1 ? was[0].value : '') : mixed ? '' : vs[0].value
          return (
            <Field key={k} name={k} dirty={isDirty(k)} gone={gone} onRevert={() => revert(k)} onRemove={gone ? undefined : () => set(k, [])}>
              <TagInput
                long={LONG.has(k) || value.length > 80 || value.includes('\n')}
                value={value}
                aria-label={fieldName(t, k)}
                disabled={gone}
                placeholder={mixed ? t('tags.scope.mixed') : undefined}
                onText={(v) => set(k, v, true)}
                onDone={useDrafts.getState().endRun}
              />
            </Field>
          )
        })}
        <AddTag onAdd={(k, v) => set(k, v)} />
        <p className="te-note">{t('tags.separate')}</p>
        {one && <p className="te-note te-path">{one.path}</p>}
      </div>
    </div>
  )
}

const techOf = (f: TagFile) =>
  [f.format.toUpperCase(), f.sampleRate && `${f.sampleRate / 1000} kHz`, f.bitDepth && `${f.bitDepth} bit`, f.bitrate && `${f.bitrate} kbps`, fmtSize(f.size)]
    .filter(Boolean)
    .join(' · ')

function Field({ name, dirty, gone, onRevert, onRemove, className, children }: {
  name: string
  dirty: boolean
  gone?: boolean
  onRevert: () => void
  onRemove?: () => void
  className?: string
  children: ReactNode
}) {
  const t = useT()
  return (
    <div className={'te-field' + (dirty ? ' dirty' : '') + (gone ? ' gone' : '') + (className ? ' ' + className : '')} data-field={name}>
      <span className="te-label">
        <span title={name}>{fieldName(t, name)}</span>
        {!OWN.includes(name) && isNamed(name) && <code>{name}</code>}
        {dirty && (
          <button onClick={onRevert} aria-label={t('tags.details.restoreTag')} title={t('tags.details.restoreTag')}>
            <RotateCcw size={13} />
          </button>
        )}
        {onRemove && (
          <button onClick={onRemove} aria-label={t('tags.details.removeTag')} title={t('tags.details.removeTag')}>
            <Trash2 size={13} />
          </button>
        )}
      </span>
      {children}
    </div>
  )
}

function AddTag({ onAdd }: { onAdd: (key: string, values: FileTags[string]) => void }) {
  const t = useT()
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  return (
    <form
      className="te-add"
      onSubmit={(e) => {
        e.preventDefault()
        const k = key.trim().toUpperCase()
        if (!k || !value.trim()) return
        onAdd(k, parse(value))
        setKey('')
        setValue('')
      }}
    >
      <input className="input" placeholder={t('tags.details.newKey')} value={key} onChange={(e) => setKey(e.target.value)} spellCheck={false} />
      <Collapse open={!!key.trim()}>
        <div className="te-add-value">
          <input className="input" placeholder={t('tags.details.newValue')} value={value} onChange={(e) => setValue(e.target.value)} />
          <button className="icon-btn sm" title={t('tags.details.add')} aria-label={t('tags.details.add')} disabled={!value.trim()}>
            <Plus size={16} />
          </button>
        </div>
      </Collapse>
    </form>
  )
}
