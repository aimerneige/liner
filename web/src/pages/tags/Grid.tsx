import { ArrowDown01, SlidersHorizontal, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, type ClipboardEvent, type FocusEvent, type KeyboardEvent, type RefObject } from 'react'
import type { FileTags, TagFile } from '../../api/client'
import { useT } from '../../i18n'
import { fmtTime } from '../../lib/format'
import { edited, guessOf, useDrafts, type Edits } from './drafts'
import { fieldName, parse, show } from './fields'
import { usual, variants, type TagsOf } from './survey'
import { useTyped } from './TagInput'

/** The columns, in the order Tab goes through them. */
export const COLS = ['TRACKNUMBER', 'DISCNUMBER', 'TITLE', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'DATE', 'GENRE'] as const
type Col = (typeof COLS)[number]

/** Without these Navidrome cannot file a song: empty ones are marked. */
const NEEDED = new Set<string>(['TITLE', 'ARTIST', 'ALBUM'])
/** Usually the same all over an album: one that differs is marked. */
const SHARED = ['ALBUM', 'ALBUMARTIST', 'DATE', 'GENRE'] as const
/** the row above the songs, which fills in all of them */
const FILL = -1

const cellAt = (root: Element | null, row: number, col: string) =>
  root?.querySelector<HTMLInputElement>(`input[data-row="${row}"][data-col="${col}"]`)

/** goes to a cell with its text selected, so that typing replaces it */
function enter(el: HTMLInputElement | null | undefined) {
  if (!el) return
  el.focus()
  el.select()
}

/**
 * The folder's songs as a table of text fields: click and type. The first row
 * fills in every song, or the ticked ones. Enter and the arrows go up and
 * down, Tab along the row; Ctrl+Enter gives a value to all, Ctrl+D takes the
 * one above, and what is copied from a list or a spreadsheet pastes over
 * several cells. Each file's name stands over its fields, in full.
 */
export function Grid({ files, edits, preview, ticked, current, bad, mobile, landing, onTick, onCurrent, onMore }: {
  files: TagFile[]
  edits: Edits
  preview: Record<string, FileTags> | null
  ticked: ReadonlySet<string>
  /** the song the panel beside the table is about */
  current: string | null
  /** garbled tags: path \0 key */
  bad: ReadonlySet<string>
  mobile: boolean
  /** the column to go on in after changing folders with the keyboard */
  landing: RefObject<string | null>
  onTick: (s: Set<string>) => void
  onCurrent: (path: string) => void
  /** all tags of a song */
  onMore: (path: string) => void
}) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const anchor = useRef(-1)
  const all = files.length > 0 && files.every((f) => ticked.has(f.path))
  const tagsOf = useCallback((f: TagFile) => edited(f, { ...edits[f.path], ...preview?.[f.path] }), [edits, preview])
  const common = useMemo(() => Object.fromEntries(SHARED.map((k) => [k, usual(files, tagsOf, k)])), [files, tagsOf])
  const targets = useMemo(() => (ticked.size ? files.filter((f) => ticked.has(f.path)) : files), [files, ticked])

  const compilation = targets.filter((f) => show(tagsOf(f).COMPILATION) === '1').length

  // the handlers of the memoised rows read what is current
  const now = useRef({ files, targets, ticked, onTick, onCurrent, onMore })
  now.current = { files, targets, ticked, onTick, onCurrent, onMore }

  const first = files[0]?.path
  useEffect(() => {
    anchor.current = -1
    if (!landing.current || !first) return
    enter(cellAt(root.current, 0, landing.current))
    landing.current = null
  }, [first, landing])

  const tick = useCallback((path: string, range: boolean) => {
    const { files, ticked, onTick } = now.current
    const at = files.findIndex((f) => f.path === path)
    const next = new Set(ticked)
    if (range && anchor.current >= 0) {
      const [a, b] = [Math.min(anchor.current, at), Math.max(anchor.current, at)]
      files.slice(a, b + 1).forEach((f) => next.add(f.path))
    } else if (!next.delete(path)) next.add(path)
    anchor.current = at
    onTick(next)
  }, [])
  const more = useCallback((path: string) => now.current.onMore(path), [])

  const place = (el: EventTarget): { el: HTMLInputElement; row: number; col: Col } | null => {
    const i = el as HTMLInputElement
    return i.dataset?.col && i.dataset.row ? { el: i, row: Number(i.dataset.row), col: i.dataset.col as Col } : null
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const at = place(e.target)
    // Enter that ends an input method's composition is not ours
    if (!at || e.nativeEvent.isComposing || e.altKey) return
    const { el, row, col } = at
    const go = (r: number, c: string = col) => {
      e.preventDefault()
      enter(cellAt(root.current, r, c))
    }
    const mod = e.ctrlKey || e.metaKey
    if (e.key === 'Enter' && mod) {
      e.preventDefault()
      const paths = new Set([...targets.map((f) => f.path), ...(files[row] ? [files[row].path] : [])])
      useDrafts.getState().edit(Object.fromEntries([...paths].map((p) => [p, { [col]: parse(el.value) }])))
    } else if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault()
      if (row > 0) useDrafts.getState().edit({ [files[row].path]: { [col]: tagsOf(files[row - 1])[col] ?? [] } })
    } else if (mod) return
    else if (e.key === 'Enter') go(row + (e.shiftKey ? -1 : 1))
    else if (e.key === 'ArrowDown') go(row + 1)
    else if (e.key === 'ArrowUp') go(row - 1)
    else if (e.key === 'ArrowLeft' && !e.shiftKey && el.selectionEnd === 0) go(row, COLS[COLS.indexOf(col) - 1])
    else if (e.key === 'ArrowRight' && !e.shiftKey && el.selectionStart === el.value.length) go(row, COLS[COLS.indexOf(col) + 1])
    else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      // what was just typed is one step; a second Escape leaves the table
      if (useDrafts.getState().run) useDrafts.getState().undo()
      else el.blur()
    }
  }

  /** a list goes down the column, a piece of a spreadsheet over several */
  const onPaste = (e: ClipboardEvent) => {
    const at = place(e.target)
    const text = e.clipboardData.getData('text').replace(/[\r\n]+$/, '')
    if (!at || at.row === FILL || !/[\n\t]/.test(text)) return
    e.preventDefault()
    let lines = text.split(/\r?\n/)
    if (!text.includes('\t')) lines = lines.filter((l) => l.trim())
    const from = COLS.indexOf(at.col)
    useDrafts.getState().edit(
      Object.fromEntries(
        files
          .slice(at.row, at.row + lines.length)
          .map((f, i) => [f.path, Object.fromEntries(lines[i].split('\t').slice(0, COLS.length - from).map((v, j) => [COLS[from + j], parse(v)]))]),
      ),
    )
  }

  const onFocus = (e: FocusEvent) => {
    const at = place(e.target)
    if (at && at.row !== FILL) onCurrent(files[at.row].path)
  }

  return (
    <div ref={root} className="te-grid" role="grid" aria-label={t('tags.columns.file')} onKeyDown={onKeyDown} onPaste={onPaste} onFocus={onFocus}>
      <div className="te-heads">
        <div className="te-row head" role="row">
          <input type="checkbox" checked={all} onChange={() => onTick(all ? new Set() : new Set(files.map((f) => f.path)))} aria-label={t('tags.selectAll')} title={t('tags.selectAll')} />
          {COLS.map((k) => (
            <span key={k} role="columnheader" data-head={k}>
              {k === 'TRACKNUMBER' ? '#' : fieldName(t, k)}
            </span>
          ))}
        </div>
        <div className="te-row fill" role="row">
          <div className="te-name">
            <span>{ticked.size ? t('tags.scope.fillPicked', { count: ticked.size }) : t('tags.scope.fillAll', { count: files.length })}</span>
            {ticked.size > 0 && (
              <button onClick={() => onTick(new Set())} tabIndex={-1} aria-label={t('tags.clearSelection')} title={t('tags.clearSelection')}>
                <X size={14} />
              </button>
            )}
            <button className="te-act" onClick={() => useDrafts.getState().edit(Object.fromEntries(targets.map((f, i) => [f.path, { TRACKNUMBER: [String(i + 1)] }])))}>
              <ArrowDown01 size={14} /> {t('tags.renumber', { count: targets.length })}
            </button>
            <label className="te-act">
              <input
                type="checkbox"
                checked={compilation === targets.length}
                ref={(el) => {
                  if (el) el.indeterminate = compilation > 0 && compilation < targets.length
                }}
                onChange={(e) => useDrafts.getState().edit(Object.fromEntries(targets.map((f) => [f.path, { COMPILATION: e.target.checked ? ['1'] : [] }])))}
              />
              {fieldName(t, 'COMPILATION')}
            </label>
          </div>
          {COLS.slice(1).map((k) => (
            <Fill key={k} col={k} files={targets} tagsOf={tagsOf} mobile={mobile} />
          ))}
        </div>
      </div>
      {files.map((f, i) => (
        <Row
          key={f.path}
          index={i}
          file={f}
          edits={edits[f.path]}
          preview={preview?.[f.path]}
          ticked={ticked.has(f.path)}
          current={current === f.path}
          garbled={COLS.filter((k) => bad.has(f.path + '\0' + k) && !edits[f.path]?.[k]).join()}
          odd={SHARED.filter((k) => common[k] && show(tagsOf(f)[k]) !== common[k]).join()}
          mobile={mobile}
          onTick={tick}
          onMore={more}
        />
      ))}
    </div>
  )
}

/** One field of the first row: what the songs have in common, or what to choose from. */
function Fill({ col, files, tagsOf, mobile }: { col: Col; files: TagFile[]; tagsOf: TagsOf; mobile: boolean }) {
  const t = useT()
  const vs = variants(files, tagsOf, col)
  const mixed = vs.length > 1
  const value = mixed ? '' : (vs[0]?.value ?? '')
  const set = (values: string[], run?: string) => useDrafts.getState().edit(Object.fromEntries(files.map((f) => [f.path, { [col]: values }])), run)
  const input = useTyped(value, (v) => set(v, 'fill\0' + col))
  return (
    <div className="te-fill" data-field={col}>
      <input {...input} data-row={FILL} data-col={col} aria-label={fieldName(t, col)} placeholder={[mobile && fieldName(t, col), mixed && t('tags.scope.mixed')].filter(Boolean).join(' · ')} />
      {mixed && col !== 'TITLE' && (
        <div className="te-choices">
          {vs
            .filter((v) => v.value)
            .slice(0, 8)
            .map((v) => (
              <button key={v.value} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => set(parse(v.value))} title={v.value}>
                <span>{v.value}</span>
                <small>{v.count}</small>
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

interface RowProps {
  index: number
  file: TagFile
  edits?: FileTags
  preview?: FileTags
  ticked: boolean
  current: boolean
  garbled: string
  odd: string
  mobile: boolean
  onTick: (path: string, range: boolean) => void
  onMore: (path: string) => void
}

const Row = memo(function Row({ index, file, edits, preview, ticked, current, garbled, odd, mobile, onTick, onMore }: RowProps) {
  const t = useT()
  const tags = edited(file, { ...edits, ...preview })
  const guess = guessOf(file)
  return (
    <div className={'te-row' + (ticked ? ' sel' : '') + (current ? ' cur' : '')} role="row" aria-selected={ticked} data-path={file.path}>
      <input type="checkbox" checked={ticked} tabIndex={-1} onChange={() => {}} onClick={(e) => onTick(file.path, e.shiftKey)} aria-label={file.name} />
      {/* the name ticks the song, too: a larger target than the box */}
      <div className="te-name" onMouseDown={(e) => e.shiftKey && e.preventDefault()} onClick={(e) => onTick(file.path, e.shiftKey)}>
        <span className={file.error ? 'te-error' : ''}>{file.error ? `${file.name}: ${file.error}` : file.name}</span>
        <small>{fmtTime(file.duration)}</small>
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation()
            onMore(file.path)
          }}
          aria-label={t('tags.details.more')}
          title={t('tags.details.more')}
        >
          <SlidersHorizontal size={14} />
        </button>
      </div>
      {COLS.map((k) => {
        const value = show(tags[k])
        const was = show(file.tags[k])
        return (
          <Cell
            key={k}
            row={index}
            col={k}
            path={file.path}
            value={value}
            locked={!!preview?.[k]}
            placeholder={k === 'TITLE' && guess ? guess.TITLE : k === 'TRACKNUMBER' && guess ? (guess.TRACKNUMBER ?? '') : mobile ? fieldName(t, k) : ''}
            title={value !== was ? t('tags.was', { value: was || t('tags.emptyValue') }) : value}
            className={
              (value !== was ? 'changed' : garbled.split(',').includes(k) ? 'garbled' : odd.split(',').includes(k) ? 'odd' : '') +
              (NEEDED.has(k) && !value ? ' missing' : '')
            }
          />
        )
      })}
    </div>
  )
})

function Cell({ row, col, path, value, locked, placeholder, title, className }: {
  row: number
  col: Col
  path: string
  value: string
  /** shows a tool's result, which is not taken over yet */
  locked: boolean
  placeholder: string
  title: string
  className: string
}) {
  const t = useT()
  const input = useTyped(value, (v) => useDrafts.getState().edit({ [path]: { [col]: v } }, path + '\0' + col))
  return <input {...input} data-row={row} data-col={col} readOnly={locked} placeholder={placeholder} title={title} className={className} aria-label={fieldName(t, col)} />
}

/** The folders in a folder. */
export function Tiles({ dirs, onOpen }: { dirs: { name: string; path: string }[]; onOpen: (p: string) => void }) {
  return (
    <div className="te-tiles">
      {dirs.map((d) => (
        <button key={d.path} className="te-tile" onClick={() => onOpen(d.path)}>
          {d.name}
        </button>
      ))}
    </div>
  )
}
