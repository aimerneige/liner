import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, Languages, PencilLine, RefreshCw, TextCursorInput, Wand2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tagsApi, type FileTags, type TagFile } from '../../api/client'
import { LibraryIssues } from '../../components/LibraryIssues'
import { MobileSheet } from '../../components/MobileSheet'
import { useT } from '../../i18n'
import { fmtLong } from '../../lib/format'
import { useMobile } from '../../lib/mobile'
import { springs } from '../../lib/motion'
import { edited, guessOf, useDrafts } from './drafts'
import { EncodingTool } from './EncodingTool'
import { entries } from './entries'
import { fieldName, same, show } from './fields'
import { FilenameTool } from './FilenameTool'
import { Inspector } from './Inspector'
import { Roll } from './Roll'
import { Sheet, Tiles } from './Sheet'
import { survey, usual, variants } from './survey'
import { useFolder } from './useFolder'

type Tool = 'encoding' | 'filename'
const NONE: ReadonlySet<string> = new Set()
const NO_FILES: TagFile[] = []

/** One folder: its songs in the middle, and the inspector or a tool beside them. */
export function Workspace({ path, onOpen, refresh }: { path: string; onOpen: (p: string) => void; refresh: number }) {
  const t = useT()
  const mobile = useMobile()
  const { folder, error, reload } = useFolder(path)
  const known = useDrafts((s) => s.files)
  const edits = useDrafts((s) => s.edits)
  const typing = useDrafts((s) => s.run !== null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE)
  const [tool, setTool] = useState<Tool | null>(null)
  const [shown, setShown] = useState<{ tool: Tool; up: Record<string, FileTags> } | null>(null)
  // a tool on its way out may still report a result: it is not shown
  const preview = shown && shown.tool === tool ? shown.up : null
  const previewEncoding = useCallback((up: Record<string, FileTags>) => setShown({ tool: 'encoding', up }), [])
  const previewFilename = useCallback((up: Record<string, FileTags>) => setShown({ tool: 'filename', up }), [])
  const [focus, setFocus] = useState<{ key: string; at: number }>()
  const [inspecting, setInspecting] = useState(false)

  const files = useMemo(() => (folder?.files ?? NO_FILES).map((f) => known[f.path] ?? f), [folder, known])
  const bad = useGarbled(files)
  const tagsOf = useCallback((f: TagFile) => edited(f, edits[f.path]), [edits])
  const seenTags = useCallback((f: TagFile) => edited(f, { ...edits[f.path], ...preview?.[f.path] }), [edits, preview])
  const picked = useMemo(() => files.filter((f) => selected.has(f.path)), [files, selected])
  const targets = picked.length ? picked : files

  // another folder: nothing picked, no tool open
  const at = useRef(path)
  if (at.current !== path) {
    at.current = path
    setSelected(NONE)
    setTool(null)
    setShown(null)
    setFocus(undefined)
    setInspecting(false)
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
      else setSelected(NONE)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tool, closeTool])

  const inspect = (key: string, paths?: string[]) => {
    closeTool()
    setSelected(paths ? new Set(paths) : NONE)
    setFocus({ key, at: Date.now() })
    if (mobile) setInspecting(true)
  }
  const apply = useCallback(
    (up: Record<string, FileTags>) => {
      useDrafts.getState().edit(up)
      closeTool()
    },
    [closeTool],
  )

  // a song tapped to be edited is let go again; several picked by their boxes stay
  const closeSheet = () => {
    setInspecting(false)
    if (picked.length === 1) setSelected(NONE)
  }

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

  const album = usual(files, seenTags, 'ALBUM')
  const artist = usual(files, seenTags, 'ALBUMARTIST') ?? usual(files, seenTags, 'ARTIST')
  const year = usual(files, seenTags, 'DATE')
  const genre = usual(files, seenTags, 'GENRE')
  const pictured = files.find((f) => f.images > 0)
  const formats = [...new Set(files.map((f) => f.format.toUpperCase()))].join(' / ')

  const inspector = (
    <Inspector
      files={targets}
      all={files}
      edits={edits}
      whole={!picked.length}
      focus={focus}
      onClear={() => {
        setSelected(NONE)
        setInspecting(false)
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
      <motion.section
        key={path}
        className="te-sheet"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springs.settle}
      >
        {!path && <LibraryIssues open onOpen={onOpen} />}
        {folder.dirs.length > 0 && <Tiles dirs={folder.dirs} onOpen={onOpen} />}
        {!files.length && !folder.dirs.length && <div className="empty">{t('tags.emptyFolder')}</div>}

        {files.length > 0 && (
          <>
            <header className="te-album">
              {pictured ? <img src={tagsApi.imageUrl(pictured.path, pictured.modTime)} alt={t('tags.details.cover')} /> : <span className="te-nopic" title={t('tags.details.noCover')} />}
              <div>
                <button className={'te-album-name' + (album ? '' : ' none')} onClick={() => inspect('ALBUM')}>
                  <Roll still={typing} text={album ?? (variants(files, seenTags, 'ALBUM').some((v) => v.value) ? path.split('/').pop()! : t('tags.missing'))} />
                </button>
                <button className={'te-album-artist' + (artist ? '' : ' none')} onClick={() => inspect('ALBUMARTIST')}>
                  <Roll still={typing} text={artist ?? '–'} />
                </button>
                <div className="te-album-facts">
                  {year && <Roll still={typing} text={year} />}
                  {genre && <Roll still={typing} text={genre} />}
                  <span>{t('tags.songCount', { count: files.length })}</span>
                  <span>{fmtLong(files.reduce((n, f) => n + f.duration, 0))}</span>
                  <span>{formats}</span>
                </div>
                <div className="te-tools">
                  <button className="btn sm" aria-pressed={tool === 'filename'} onClick={() => openTool(tool === 'filename' ? null : 'filename')}>
                    <TextCursorInput size={15} /> {t('tags.tools.filename')}
                  </button>
                  <button className="btn sm" aria-pressed={tool === 'encoding'} onClick={() => openTool(tool === 'encoding' ? null : 'encoding')}>
                    <Languages size={15} /> {t('tags.tools.encoding')}
                  </button>
                  <button className="icon-btn sm" onClick={reload} aria-label={t('tags.tools.reload')} title={t('tags.tools.reload')}>
                    <RefreshCw size={15} />
                  </button>
                </div>
              </div>
            </header>

            <div className="te-issues">
              <AnimatePresence initial={false}>
                {garbled > 0 && (
                  <Issue key="garbled" onClick={() => openTool('encoding')} icon={<AlertTriangle size={15} />}>
                    {t('tags.issues.garbled', { count: garbled })}
                  </Issue>
                )}
                {untitled.length > 0 && (
                  <Issue key="untitled" onClick={fromNames} icon={<Wand2 size={15} />}>
                    {t('tags.issues.untitled', { count: untitled.length })}
                  </Issue>
                )}
                {issues.map((i) => (
                  <Issue key={i.kind + i.key} onClick={() => inspect(i.key, i.kind === 'missing' && i.paths.length < files.length ? i.paths : undefined)} icon={<AlertTriangle size={15} />}>
                    {i.kind === 'mixed'
                      ? t('tags.issues.mixed', { field: fieldName(t, i.key), count: i.count })
                      : t('tags.issues.missing', { field: fieldName(t, i.key), count: i.paths.length })}
                  </Issue>
                ))}
              </AnimatePresence>
            </div>

            <Sheet
              files={files}
              edits={edits}
              preview={preview}
              selected={selected}
              bad={bad}
              mobile={mobile}
              onSelect={(s) => {
                setSelected(s)
                setFocus(undefined)
              }}
              onOpen={() => !tool && setInspecting(true)}
            />
            <p className="te-keys">{t('tags.keys')}</p>
          </>
        )}
      </motion.section>

      {files.length > 0 && (!mobile || side) && (
        <aside className={'te-right' + (side ? ' tool' : '')}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div
              key={tool ?? 'inspector'}
              initial={{ opacity: 0, x: tool ? 40 : -40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: tool ? -40 : 40, transition: { duration: 0.14 } }}
              transition={springs.settle}
            >
              {side ?? inspector}
            </motion.div>
          </AnimatePresence>
        </aside>
      )}
      {mobile && files.length > 0 && !side && (
        <AnimatePresence>
          {!inspecting && (
            <motion.div className="te-fab" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} transition={springs.pop}>
              <button className="btn" onClick={() => setInspecting(true)}>
                <PencilLine size={16} /> {picked.length ? t('tags.scope.many', { count: picked.length }) : t('tags.scope.all')}
              </button>
              {picked.length > 0 && (
                <button className="icon-btn" onClick={() => setSelected(NONE)} aria-label={t('tags.clearSelection')}>
                  <X size={18} />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}
      <AnimatePresence>
        {mobile && inspecting && files.length > 0 && (
          <MobileSheet title={t('tags.scope.edit')} panel onClose={closeSheet}>
            {inspector}
          </MobileSheet>
        )}
      </AnimatePresence>
    </>
  )
}

function Issue({ icon, onClick, children }: { icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button
      layout
      className="te-issue"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.15 } }}
      transition={springs.pop}
      onClick={onClick}
    >
      {icon}
      {children}
    </motion.button>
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
