import { AnimatePresence } from 'motion/react'
import { AlertTriangle, Languages, RefreshCw, Rows3, SlidersHorizontal, TextCursorInput, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { tagsApi, type FileTags, type TagFile } from '../../api/client'
import { LibraryIssues } from '../../components/LibraryIssues'
import { MobileSheet } from '../../components/MobileSheet'
import { useT } from '../../i18n'
import { useMobile } from '../../lib/mobile'
import { edited, guessOf, useDrafts } from './drafts'
import { EncodingTool } from './EncodingTool'
import { entries } from './entries'
import { fieldName, same, show } from './fields'
import { FilenameTool } from './FilenameTool'
import { Grid, Tiles } from './Grid'
import { Inspector } from './Inspector'
import { survey } from './survey'
import { useFolder } from './useFolder'

type Tool = 'encoding' | 'filename'
const NONE: ReadonlySet<string> = new Set()
const NO_FILES: TagFile[] = []

const PANEL = 'liner.tags.panel'

/** One folder: its songs as a table, and beside it, when asked for, all their tags or a tool. */
export function Workspace({ path, onOpen, refresh, landing }: { path: string; onOpen: (p: string) => void; refresh: number; landing: RefObject<string | null> }) {
  const t = useT()
  const mobile = useMobile()
  const { folder, error, reload } = useFolder(path)
  const known = useDrafts((s) => s.files)
  const edits = useDrafts((s) => s.edits)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(NONE)
  /** the song last typed in */
  const [current, setCurrent] = useState<string | null>(null)
  const [panel, setPanel] = useState(() => !mobile && localStorage.getItem(PANEL) === '1')
  const [tool, setTool] = useState<Tool | null>(null)
  const [shown, setShown] = useState<{ tool: Tool; up: Record<string, FileTags> } | null>(null)
  // a tool on its way out may still report a result: it is not shown
  const preview = shown && shown.tool === tool ? shown.up : null
  const previewEncoding = useCallback((up: Record<string, FileTags>) => setShown({ tool: 'encoding', up }), [])
  const previewFilename = useCallback((up: Record<string, FileTags>) => setShown({ tool: 'filename', up }), [])

  const files = useMemo(() => (folder?.files ?? NO_FILES).map((f) => known[f.path] ?? f), [folder, known])
  const bad = useGarbled(files)
  const tagsOf = useCallback((f: TagFile) => edited(f, edits[f.path]), [edits])
  const picked = useMemo(() => files.filter((f) => ticked.has(f.path)), [files, ticked])
  const targets = picked.length ? picked : files
  // the panel is about the ticked songs, else the one typed in, else all
  const typedIn = files.find((f) => f.path === current)
  const one = picked.length ? undefined : typedIn?.path

  // another folder: nothing picked, no tool open
  const at = useRef(path)
  if (at.current !== path) {
    at.current = path
    setTicked(NONE)
    setCurrent(null)
    setTool(null)
    setShown(null)
  }
  const first = useRef(refresh)
  useEffect(() => {
    if (first.current !== refresh) reload()
    first.current = refresh
  }, [refresh, reload])

  const openTool = useCallback((next: Tool | null) => {
    setTool(next)
    setShown(null)
  }, [])
  const closeTool = useCallback(() => openTool(null), [openTool])

  // Escape closes the tool, or lets go of what is picked
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if ((e.target as Element).closest('input:not([type=checkbox]), textarea, dialog, .te-review') || document.querySelector('.drawer, .confirm-modal')) return
      if (tool) closeTool()
      else setTicked(NONE)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tool, closeTool])

  const showPanel = (on: boolean) => {
    closeTool()
    setPanel(on)
    if (!mobile) localStorage.setItem(PANEL, on ? '1' : '0')
  }
  /** ticks the songs in question and goes to the field that fills them in */
  const goFix = (key: string, paths?: string[]) => {
    setTicked(paths ? new Set(paths) : NONE)
    goFill(key)
  }
  /** to the first row, which fills in all songs or the ticked ones */
  const goFill = (key: string) => {
    const input = document.querySelector<HTMLInputElement>(`.te-fill[data-field="${key}"] input`)
    input?.focus()
    input?.select()
  }
  const apply = useCallback(
    (up: Record<string, FileTags>) => {
      useDrafts.getState().edit(up)
      closeTool()
    },
    [closeTool],
  )

  const garbled = files.reduce((n, f) => n + Object.keys(f.tags).filter((k) => bad.has(f.path + '\0' + k) && same(f.tags[k], tagsOf(f)[k])).length, 0)
  const untitled = files.filter((f) => guessOf(f) && !show(tagsOf(f).TITLE))
  const fromNames = () =>
    useDrafts.getState().edit(
      Object.fromEntries(
        untitled.map((f) => {
          const tags = tagsOf(f)
          return [f.path, Object.fromEntries(Object.entries(guessOf(f)!).flatMap(([k, v]) => (v && !show(tags[k]) ? [[k, [v]]] : [])))]
        }),
      ),
    )
  const issues = survey(files, tagsOf)

  if (error && !folder) return <div className="empty te-sheet">{error}</div>
  if (!folder)
    return (
      <div className="te-sheet">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="skel" style={{ height: 46, marginBottom: 8 }} />
        ))}
      </div>
    )

  const inspector = (
    <Inspector
      files={typedIn && one ? [typedIn] : targets}
      all={files}
      edits={edits}
      whole={!picked.length && !one}
      full={mobile}
      onClear={() => {
        setTicked(NONE)
        setCurrent(null)
      }}
    />
  )
  const side = tool === 'encoding' ? (
    <EncodingTool files={targets} tagsOf={tagsOf} onPreview={previewEncoding} onApply={apply} onClose={closeTool} />
  ) : tool === 'filename' ? (
    <FilenameTool files={targets} folder={path} tagsOf={tagsOf} onPreview={previewFilename} onApply={apply} onClose={closeTool} />
  ) : null

  return (
    <>
      <section className="te-sheet">
        {!path && <LibraryIssues open onOpen={onOpen} />}
        {folder.dirs.length > 0 && <Tiles dirs={folder.dirs} onOpen={onOpen} />}
        {!files.length && !folder.dirs.length && <div className="empty">{t('tags.emptyFolder')}</div>}

        {files.length > 0 && (
          <>
            <div className="te-tools">
              <button className="btn sm" onClick={() => goFill('ALBUM')}>
                <Rows3 size={15} /> {picked.length ? t('tags.tools.batchCount', { count: picked.length }) : t('tags.tools.batch')}
              </button>
              <button className="btn sm" aria-pressed={panel} onClick={() => showPanel(!panel)}>
                <SlidersHorizontal size={15} /> {t('tags.details.more')}
              </button>
              <button className="btn sm" aria-pressed={tool === 'filename'} onClick={() => openTool(tool === 'filename' ? null : 'filename')}>
                <TextCursorInput size={15} /> {t('tags.tools.filename')}
              </button>
              <button className="btn sm" aria-pressed={tool === 'encoding'} onClick={() => openTool(tool === 'encoding' ? null : 'encoding')}>
                <Languages size={15} /> {t('tags.tools.encoding')}
              </button>
              <button className="icon-btn sm" onClick={reload} aria-label={t('tags.tools.reload')} title={t('tags.tools.reload')}>
                <RefreshCw size={15} />
              </button>
              {garbled > 0 && (
                <Issue onClick={() => openTool('encoding')} icon={<AlertTriangle size={15} />}>
                  {t('tags.issues.garbled', { count: garbled })}
                </Issue>
              )}
              {untitled.length > 0 && (
                <Issue onClick={fromNames} icon={<Wand2 size={15} />}>
                  {t('tags.issues.untitled', { count: untitled.length })}
                </Issue>
              )}
              {issues.map((i) => (
                <Issue key={i.kind + i.key} onClick={() => goFix(i.key, i.kind === 'missing' && i.paths.length < files.length ? i.paths : undefined)} icon={<AlertTriangle size={15} />}>
                  {i.kind === 'mixed'
                    ? t('tags.issues.mixed', { field: fieldName(t, i.key), count: i.count })
                    : t('tags.issues.missing', { field: fieldName(t, i.key), count: i.paths.length })}
                </Issue>
              ))}
            </div>
            <Grid
              files={files}
              edits={edits}
              preview={preview}
              ticked={ticked}
              current={panel ? (one ?? null) : null}
              bad={bad}
              mobile={mobile}
              landing={landing}
              onTick={setTicked}
              onCurrent={setCurrent}
              onMore={(p) => {
                setTicked(NONE)
                setCurrent(p)
                showPanel(true)
              }}
            />
            <p className="te-keys">{t('tags.keys')}</p>
          </>
        )}
      </section>

      {files.length > 0 && (side || (panel && !mobile)) && <aside className={'te-right' + (side ? ' tool' : '')}>{side ?? inspector}</aside>}
      <AnimatePresence>
        {mobile && panel && !side && files.length > 0 && (
          <MobileSheet title={t('tags.scope.edit')} panel onClose={() => showPanel(false)}>
            {inspector}
          </MobileSheet>
        )}
      </AnimatePresence>
    </>
  )
}

function Issue({ icon, onClick, children }: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
  return (
    <button className="te-issue" onClick={onClick}>
      {icon}
      {children}
    </button>
  )
}

/** The tags of the files as they are that look garbled: path \0 key. */
function useGarbled(files: TagFile[]): ReadonlySet<string> {
  const [bad, setBad] = useState<ReadonlySet<string>>(NONE)
  useEffect(() => {
    setBad(NONE)
    if (!files.length) return
    let live = true
    const es = entries(files, (f) => f.tags)
    tagsApi.encoding(es.map((e) => e.text)).then(
      (a) => {
        const best = a.results[0]
        if (!live || !best || best.invalid > 0 || best.gain < 1) return
        setBad(new Set(es.flatMap((e, i) => (a.suspects[i] && best.texts[i] !== e.text ? [e.path + '\0' + e.key] : []))))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [files])
  return bad
}
