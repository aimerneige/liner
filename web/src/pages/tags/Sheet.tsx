import { motion } from 'motion/react'
import { Folder } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { FileTags, TagFile } from '../../api/client'
import { useT } from '../../i18n'
import { fmtTime } from '../../lib/format'
import { reducedMotion, springs } from '../../lib/motion'
import { edited, guessOf, useDrafts, type Edits } from './drafts'
import { fieldName, parse, show } from './fields'
import { Roll } from './Roll'
import { usual, variants } from './survey'

const CELLS = ['TRACKNUMBER', 'TITLE', 'ARTIST'] as const
type CellKey = (typeof CELLS)[number]

/** Without these Navidrome cannot file a song: empty ones are marked. */
const NEEDED = new Set<string>(['TITLE', 'ARTIST'])
/** Said once for the album; a row mentions them only when it says otherwise. */
const SHARED = ['ALBUM', 'ALBUMARTIST', 'DATE', 'GENRE'] as const

interface Editing {
  path: string
  key: CellKey
}

/**
 * The folder's songs. Clicking picks the ones the inspector edits; title,
 * artist and number are also edited in place, from row to row with Enter. A
 * tool's result shows here before it is taken over (`preview`).
 */
export function Sheet({
  files,
  edits,
  preview,
  selected,
  bad,
  mobile,
  onSelect,
  onOpen,
}: {
  files: TagFile[]
  edits: Edits
  preview: Record<string, FileTags> | null
  selected: ReadonlySet<string>
  /** garbled tags: path \0 key */
  bad: ReadonlySet<string>
  mobile: boolean
  onSelect: (s: Set<string>) => void
  /** a phone shows the inspector when a song is tapped */
  onOpen: () => void
}) {
  const t = useT()
  const [editing, setEditing] = useState<Editing | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const anchor = useRef(-1)
  const head = useRef(-1)
  const typing = useDrafts((s) => s.run !== null)

  const all = files.length > 0 && files.every((f) => selected.has(f.path))
  const tagsOf = useCallback((f: TagFile) => edited(f, { ...edits[f.path], ...preview?.[f.path] }), [edits, preview])
  const discs = useMemo(() => variants(files, tagsOf, 'DISCNUMBER').filter((v) => v.value).length > 1, [files, tagsOf])
  const common = useMemo(() => Object.fromEntries(SHARED.map((k) => [k, usual(files, tagsOf, k)])), [files, tagsOf])
  const oddOf = (f: TagFile) =>
    SHARED.flatMap((k) => {
      const v = show(tagsOf(f)[k])
      return common[k] && v !== common[k] ? [`${fieldName(t, k)}: ${v || t('tags.missing')}`] : []
    }).join('  ')

  // the handlers of the memoised rows read what is current
  const now = useRef({ files, selected, onSelect, onOpen, mobile })
  now.current = { files, selected, onSelect, onOpen, mobile }

  const pick = useCallback((path: string, how: 'only' | 'toggle' | 'range') => {
    const { files, selected, onSelect } = now.current
    const at = files.findIndex((f) => f.path === path)
    if (at < 0) return
    if (how === 'range' && anchor.current >= 0) {
      const [a, b] = [Math.min(anchor.current, at), Math.max(anchor.current, at)]
      onSelect(new Set(files.slice(a, b + 1).map((f) => f.path)))
      head.current = at
      return
    }
    anchor.current = head.current = at
    if (how !== 'toggle') return onSelect(new Set([path]))
    const next = new Set(selected)
    if (!next.delete(path)) next.add(path)
    onSelect(next)
  }, [])

  const onRow = useCallback(
    (e: MouseEvent, path: string, key?: CellKey) => {
      const { selected, mobile, onOpen } = now.current
      if (e.shiftKey) return pick(path, 'range')
      if (e.metaKey || e.ctrlKey) return pick(path, 'toggle')
      if (mobile) {
        pick(path, 'only')
        return onOpen()
      }
      // a second click on the only song picked edits it, as in a file manager
      if (key && selected.size === 1 && selected.has(path)) return setEditing({ path, key })
      pick(path, 'only')
    },
    [pick],
  )

  const focusList = () => root.current?.focus({ preventScroll: true })
  const reveal = (at: number) =>
    root.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })

  /** takes the text over and goes on to another cell, if any */
  const commit = useCallback((path: string, key: CellKey, text: string, step: 'down' | 'up' | 'next' | 'back' | 'stay') => {
    const { files, onSelect } = now.current
    const at = files.findIndex((f) => f.path === path)
    useDrafts.getState().edit({ [path]: { [key]: parse(text) } })
    if (step === 'stay') return setEditing((e) => (e?.path === path && e.key === key ? null : e))
    const col = CELLS.indexOf(key)
    const cell = step === 'down' ? [at + 1, col] : step === 'up' ? [at - 1, col] : wrap(at, col + (step === 'next' ? 1 : -1))
    const f = files[cell[0]]
    if (!f) {
      setEditing(null)
      return focusList()
    }
    anchor.current = head.current = cell[0]
    onSelect(new Set([f.path]))
    setEditing({ path: f.path, key: CELLS[cell[1]] })
    reveal(cell[0])
  }, [])

  const cancel = useCallback(() => {
    setEditing(null)
    focusList()
  }, [])

  /** a pasted list fills the rows from this one on */
  const fill = useCallback((path: string, key: CellKey, lines: string[]) => {
    const { files } = now.current
    const at = files.findIndex((f) => f.path === path)
    useDrafts.getState().edit(Object.fromEntries(files.slice(at, at + lines.length).map((f, i) => [f.path, { [key]: parse(lines[i]) }])))
    setEditing(null)
    focusList()
  }, [])

  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      return onSelect(new Set(files.map((f) => f.path)))
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      // Shift+arrows would otherwise be the player's or the browser's
      e.preventDefault()
      const from = head.current < 0 ? (e.key === 'ArrowDown' ? -1 : files.length) : head.current
      const at = Math.max(0, Math.min(files.length - 1, from + (e.key === 'ArrowDown' ? 1 : -1)))
      pick(files[at].path, e.shiftKey ? 'range' : 'only')
      reveal(at)
    } else if (e.key === 'Enter' || e.key === 'F2') {
      const f = files[head.current] ?? files[0]
      if (!f) return
      e.preventDefault()
      pick(f.path, 'only')
      setEditing({ path: f.path, key: 'TITLE' })
    } else if (e.key === ' ' && head.current >= 0) {
      e.preventDefault()
      e.stopPropagation()
      pick(files[head.current].path, 'toggle')
    }
  }

  // another folder starts afresh
  const first = files[0]?.path
  useEffect(() => {
    anchor.current = head.current = -1
    setEditing(null)
  }, [first])

  return (
    <div
      ref={root}
      className={'te-list' + (selected.size ? ' picking' : '')}
      role="grid"
      aria-multiselectable
      aria-label={t('tags.columns.file')}
      tabIndex={0}
      onKeyDown={onKey}
    >
      <div className="te-row head" role="row">
        <span role="columnheader">
          <input type="checkbox" checked={all} onChange={() => onSelect(all ? new Set() : new Set(files.map((f) => f.path)))} aria-label={t('tags.selectAll')} />
        </span>
        <span role="columnheader">#</span>
        <span role="columnheader">{fieldName(t, 'TITLE')}</span>
        <span role="columnheader" className="te-artist">
          {fieldName(t, 'ARTIST')}
        </span>
        <span />
      </div>
      {files.map((f, i) => (
        <Row
          key={f.path}
          index={i}
          file={f}
          edits={edits[f.path]}
          preview={preview?.[f.path]}
          selected={selected.has(f.path)}
          editing={editing?.path === f.path ? editing.key : null}
          discs={discs}
          odd={oddOf(f)}
          garbled={CELLS.filter((k) => bad.has(f.path + '\0' + k) && !edits[f.path]?.[k]).join()}
          main={common.ALBUMARTIST}
          typing={typing}
          onRow={onRow}
          onTick={pick}
          onEdit={setEditing}
          onCommit={commit}
          onCancel={cancel}
          onFill={fill}
        />
      ))}
    </div>
  )
}

const wrap = (row: number, col: number) => (col < 0 ? [row - 1, CELLS.length - 1] : col >= CELLS.length ? [row + 1, 0] : [row, col])

interface RowProps {
  index: number
  file: TagFile
  edits?: FileTags
  preview?: FileTags
  selected: boolean
  editing: CellKey | null
  discs: boolean
  odd: string
  garbled: string
  /** the album artist, which most songs have as their artist */
  main?: string
  typing: boolean
  onRow: (e: MouseEvent, path: string, key?: CellKey) => void
  onTick: (path: string, how: 'toggle' | 'range') => void
  onEdit: (e: Editing) => void
  onCommit: (path: string, key: CellKey, text: string, step: 'down' | 'up' | 'next' | 'back' | 'stay') => void
  onCancel: () => void
  onFill: (path: string, key: CellKey, lines: string[]) => void
}

const Row = memo(function Row({ index, file, edits, preview, selected, editing, discs, odd, garbled, main, typing, ...on }: RowProps) {
  const t = useT()
  const before = edited(file, edits)
  const tags = edited(file, { ...edits, ...preview })
  const guess = guessOf(file)

  const cell = (key: CellKey) => {
    const value = show(tags[key])
    const was = show(preview?.[key] ? before[key] : file.tags[key])
    const changed = value !== was
    const missing = NEEDED.has(key) && !value
    if (editing === key)
      return (
        <CellInput
          value={show(before[key])}
          label={fieldName(t, key)}
          onCommit={(text, step) => on.onCommit(file.path, key, text, step)}
          onCancel={on.onCancel}
          onFill={(lines) => on.onFill(file.path, key, lines)}
        />
      )
    const disc = key === 'TRACKNUMBER' && discs && show(tags.DISCNUMBER)
    return (
      <span
        className={
          'te-cell' +
          (changed ? ' changed' : '') +
          (missing ? ' missing' : '') +
          (garbled.split(',').includes(key) && !preview?.[key] ? ' garbled' : '') +
          (key === 'ARTIST' && value === main ? ' usual' : '')
        }
        data-key={key}
        title={changed ? t('tags.was', { value: was || t('tags.emptyValue') }) : undefined}
        onClick={(e) => {
          e.stopPropagation()
          on.onRow(e, file.path, key)
        }}
        onDoubleClick={() => on.onEdit({ path: file.path, key })}
      >
        {preview?.[key] && changed && was && key !== 'TRACKNUMBER' && <s>{was}</s>}
        <Roll
          still={typing}
          text={
            missing
              ? key === 'TITLE' && guess
                ? guess.TITLE
                : t('tags.missing')
              : disc
                ? `${disc}-${value.padStart(2, '0')}`
                : value || (key === 'TRACKNUMBER' ? '–' : '')
          }
        />
      </span>
    )
  }

  return (
    <motion.div
      className={'te-row' + (selected ? ' sel' : '') + (edits ? ' edited' : '') + (preview && Object.keys(preview).length ? ' previewed' : '')}
      role="row"
      aria-selected={selected}
      data-row={index}
      data-path={file.path}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springs.settle, delay: Math.min(index, 18) * 0.014 }}
      onClick={(e) => on.onRow(e, file.path)}
    >
      <span role="gridcell" className="te-tick" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={selected}
          tabIndex={-1}
          onChange={() => {}}
          onClick={(e) => on.onTick(file.path, e.shiftKey ? 'range' : 'toggle')}
          aria-label={file.name}
        />
      </span>
      <span role="gridcell" className="te-no">
        {cell('TRACKNUMBER')}
      </span>
      <span role="gridcell" className="te-main">
        {cell('TITLE')}
      </span>
      <span role="gridcell" className="te-artist">
        {cell('ARTIST')}
      </span>
      <span role="gridcell" className="te-dur">
        {fmtTime(file.duration)}
      </span>
      <span role="gridcell" className={'te-file' + (file.error ? ' te-error' : '')}>
        {file.error ? `${file.name}: ${file.error}` : file.name}
        {odd && <em>{odd}</em>}
      </span>
    </motion.div>
  )
})

function CellInput({ value, label, onCommit, onCancel, onFill }: {
  value: string
  label: string
  onCommit: (text: string, step: 'down' | 'up' | 'next' | 'back' | 'stay') => void
  onCancel: () => void
  onFill: (lines: string[]) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => ref.current?.select(), [])
  const finish = (step: 'down' | 'up' | 'next' | 'back' | 'stay') => {
    if (done.current) return
    done.current = true
    onCommit(ref.current!.value, step)
  }
  return (
    <input
      ref={ref}
      className="te-edit"
      defaultValue={value}
      aria-label={label}
      autoFocus
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => finish('stay')}
      onPaste={(e) => {
        const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        if (lines.length < 2) return
        e.preventDefault()
        done.current = true
        onFill(lines)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        // Enter that ends an input method's composition is not ours
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          done.current = true
          onCancel()
        } else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          finish(e.key === 'ArrowUp' || e.shiftKey ? 'up' : 'down')
        } else if (e.key === 'Tab') {
          e.preventDefault()
          finish(e.shiftKey ? 'back' : 'next')
        }
      }}
    />
  )
}

/** The folder without songs of its own: the folders in it, or that there is nothing. */
export function Tiles({ dirs, onOpen }: { dirs: { name: string; path: string }[]; onOpen: (p: string) => void }) {
  return (
    <div className="te-tiles">
      {dirs.map((d, i) => (
        <motion.button
          key={d.path}
          className="te-tile"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...springs.settle, delay: Math.min(i, 24) * 0.012 }}
          onClick={() => onOpen(d.path)}
          title={d.name}
        >
          <Folder size={18} />
          <span>{d.name}</span>
        </motion.button>
      ))}
    </div>
  )
}
