import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftRight, Archive, Check, ListChecks, Search, SeparatorVertical } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, type Album, type ShelfDivider } from '../api/client'
import { DividerEditor } from '../components/DividerEditor'
import {
  albumEntry, dividerEntry, mergeLayout, moveEntry, ofFormat, selectAlbum, sortAlbums, toItems,
  type ShelfEntry, type ShelfFormat, type ShelfSelection,
} from '../lib/shelf'
import { CaseViewer } from '../components/CaseViewer'
import { Shelf } from '../components/Shelf'
import { useT } from '../i18n'
import { useKeepScroll } from '../lib/keepScroll'
import { useFlip } from '../lib/motion'
import { toast, useUI } from '../store/ui'
import { Select } from '../components/Select'

/** The whole cabinet, kept across navigations so returning is instant. */
const memo: { entries: ShelfEntry[] | null } = { entries: null }

const FORMAT = 'liner.cabinetFormat'
const savedFormat = (): ShelfFormat => {
  const v = localStorage.getItem(FORMAT)
  return v === 'physical' || v === 'digital' ? v : ''
}

async function loadAll(): Promise<ShelfEntry[]> {
  const shelf = api.shelf().then(
    (r) => r.dividers ?? [],
    (): ShelfDivider[] => [],
  )
  const all: Album[] = []
  for (let offset = 0; ; offset += 500) {
    const r = await api.albums('alphabeticalByName', 500, offset)
    all.push(...r.albums)
    if (!r.hasMore) break
  }
  return mergeLayout(sortAlbums(all), await shelf)
}

/** First spine or divider showing below the page header: where a new divider goes. */
function firstInView(entries: ShelfEntry[]): number {
  const els = document.querySelectorAll<HTMLElement>('.shelf [data-spine], .shelf [data-divider]')
  for (const el of els) {
    const r = el.getBoundingClientRect()
    if (r.bottom > 80 && r.top < window.innerHeight) {
      const id = el.dataset.spine ?? el.dataset.divider
      const i = entries.findIndex((e) => e.id === id)
      if (i >= 0) return i
    }
  }
  return 0
}

export default function CabinetPage() {
  const t = useT()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [entries, setEntries] = useState<ShelfEntry[]>(() => memo.entries ?? [])
  const [loading, setLoading] = useState(!memo.entries)
  const [query, setQuery] = useState('')
  const [genre, setGenre] = useState('')
  const [chosenFormat, setChosenFormat] = useState(savedFormat)
  const [arranging, setArranging] = useState(false)
  const [selection, setSelection] = useState<ShelfSelection>()
  const [open, setOpen] = useState<{ album: Album; from: DOMRect } | null>(null)
  const openAlbum = useCallback((album: Album, el: HTMLElement) => setOpen({ album, from: el.getBoundingClientRect() }), [])
  const [editing, setEditing] = useState<{ id: string; from: DOMRect } | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const saveTimer = useRef(0)
  const albums = useMemo(() => entries.flatMap((e) => (e.kind === 'album' ? [e.album] : [])), [entries])
  // cases slide along the boards to where a filter or a move puts them
  const shelf = useRef<HTMLDivElement>(null)
  const flip = useFlip(shelf, '.spine-slot', (el) => el.querySelector<HTMLElement>('[data-spine]')?.dataset.spine)
  useKeepScroll('cabinet')
  // the choice is only there while it makes a difference
  const hasFormats = useMemo(() => albums.some((a) => a.digital) && albums.some((a) => !a.digital), [albums])
  const format = hasFormats ? chosenFormat : ''
  const setFormat = (v: ShelfFormat) => {
    flip.snapshot()
    localStorage.setItem(FORMAT, v)
    setChosenFormat(v)
  }
  const [params, setParams] = useSearchParams()
  const openId = params.get('open')

  useEffect(() => {
    let alive = true
    loadAll()
      .then((list) => {
        memo.entries = list
        if (alive) setEntries(list)
      })
      .catch((e) => toast((e as Error).message, 'error'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [])

  // /cabinet?open=<id> (from the album page): find the spine, pull it out
  useEffect(() => {
    if (loading || !openId) return
    if (format && albums.some((a) => a.id === openId && !!a.digital !== (format === 'digital'))) {
      // it is one of those left out: show all, and come back here
      setChosenFormat('')
      return
    }
    setParams({}, { replace: true })
    const el = document.querySelector<HTMLElement>(`[data-spine="${CSS.escape(openId)}"]`)
    const album = albums.find((a) => a.id === openId)
    if (!el || !album) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    // not cancelled on re-run: clearing the parameter re-runs this effect
    window.setTimeout(() => el.isConnected && setOpen({ album, from: el.getBoundingClientRect() }), 650)
  }, [loading, openId, albums, setParams, format])

  const genres = useMemo(() => {
    const n = new Map<string, number>()
    for (const a of albums) if (a.genre) n.set(a.genre, (n.get(a.genre) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
  }, [albums])

  // filtering shows the matching albums without the dividers
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (arranging) return entries
    const kept = ofFormat(entries, format)
    if (!q && !genre) return kept
    return kept
      .flatMap((e) => (e.kind === 'album' ? [e.album] : []))
      .filter((a) => (!genre || a.genre === genre) && (!q || `${a.name} ${a.artist}`.toLowerCase().includes(q)))
      .map(albumEntry)
  }, [entries, format, query, genre, arranging])

  const save = (next: ShelfEntry[]) => {
    window.clearTimeout(saveTimer.current)
    const items = toItems(next)
    // saves run in order; only the last one matters
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => api.saveShelf(items))
      .catch((e) => toast(t('library.cabinet.saveOrderError', { error: (e as Error).message }), 'error'))
  }
  /** Shows the new layout and saves it: at once, or after typing pauses. */
  const commit = (next: ShelfEntry[], later = false) => {
    flip.snapshot()
    setEntries(next)
    memo.entries = next
    window.clearTimeout(saveTimer.current)
    if (later) saveTimer.current = window.setTimeout(() => save(next), 500)
    else save(next)
  }
  // a label still being typed is saved on leaving
  const pending = useRef<() => void>(undefined)
  pending.current = () => {
    if (saveTimer.current && memo.entries) save(memo.entries)
  }
  useEffect(() => () => pending.current?.(), [])

  const select = useCallback((id: string, shift: boolean) => {
    setSelection((current) => selectAlbum(albums, current, id, shift))
  }, [albums])
  const move = (id: string, overId: string) => {
    const next = moveEntry(entries, id, overId, selection?.ids)
    if (next === entries) return
    commit(next)
    if (selection?.ids.has(id)) setSelection({ ids: new Set() })
  }
  const toggleFlat = (id: string) =>
    commit(entries.map((e) => (e.kind === 'album' && e.id === id ? albumEntry({ ...e.album, shelfFlat: !e.album.shelfFlat }) : e)))
  const addDivider = () => {
    const at = firstInView(entries)
    const d = dividerEntry()
    commit([...entries.slice(0, at), d, ...entries.slice(at)])
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-divider="${CSS.escape(d.id)}"]`)
      if (!el) return
      el.focus({ preventScroll: true })
      setEditing({ id: d.id, from: el.getBoundingClientRect() })
    })
  }
  const editingDivider = entries.find((e) => e.id === editing?.id && e.kind === 'divider') as
    | Extract<ShelfEntry, { kind: 'divider' }>
    | undefined
  const changeDivider = (patch: { label?: string; newShelf?: boolean }) =>
    editing &&
    commit(
      entries.map((e) => (e.kind === 'divider' && e.id === editing.id ? { ...e, ...patch } : e)),
      patch.label !== undefined,
    )
  const removeDivider = () => {
    if (!editing) return
    commit(entries.filter((e) => e.id !== editing.id))
    setEditing(null)
  }

  const slotRect = (id: string) =>
    document.querySelector(`[data-spine="${CSS.escape(id)}"]`)?.getBoundingClientRect()

  return (
    <div className="page">
      <div className="page-head cabinet-head">
        <div>
          <div className="page-sub">
            <Archive size={13} style={{ verticalAlign: -2 }} /> {t('library.cabinet.count', { count: albums.length })}
          </div>
          <h1 className="page-title">{t('library.cabinet.title')}</h1>
        </div>
        <span className="spacer" />
        {!arranging && (
          <>
            <label className="cab-search">
              <Search size={15} />
              <input className="input" value={query} onChange={(e) => {
                  flip.snapshot()
                  setQuery(e.target.value)
                }}
                placeholder={t('library.cabinet.searchPlaceholder')} />
            </label>
            {hasFormats && (
              <Select
                style={{ width: 150 }}
                aria-label={t('library.cabinet.format')}
                value={format}
                onChange={setFormat}
                options={[
                  { value: '', label: t('library.cabinet.allFormats') },
                  { value: 'physical', label: t('library.cabinet.physical') },
                  { value: 'digital', label: t('library.digital') },
                ]}
              />
            )}
            {genres.length > 1 && (
              <Select
                style={{ width: 150 }}
                aria-label={t('library.cabinet.allGenres')}
                value={genre}
                onChange={(g) => {
                  flip.snapshot()
                  setGenre(g)
                }}
                options={[{ value: '', label: t('library.cabinet.allGenres') }, ...genres.map((g) => ({ value: g, label: g }))]}
              />
            )}
          </>
        )}
        {canEdit && arranging && (
          <>
            <button
              className="btn"
              aria-pressed={!!selection}
              onClick={() => setSelection(selection ? undefined : { ids: new Set() })}
            >
              <ListChecks size={15} />
              {t('library.cabinet.batchMove')}
            </button>
            <button className="btn" onClick={addDivider}>
              <SeparatorVertical size={15} />
              {t('library.cabinet.addDivider')}
            </button>
          </>
        )}
        {canEdit && (
          <button
            className={'btn' + (arranging ? ' primary' : '')}
            onClick={() => {
              setArranging(!arranging)
              setSelection(undefined)
              setEditing(null)
            }}
            disabled={loading}
          >
            {arranging ? <Check size={15} /> : <ArrowLeftRight size={15} />}
            {arranging ? t('library.cabinet.doneArranging') : t('library.cabinet.arrange')}
          </button>
        )}
      </div>
      <AnimatePresence>
        {arranging && (
          <motion.p className="cab-hint faint" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            {selection ? (
              <>
                <strong aria-live="polite">{t('library.cabinet.selected', { count: selection.ids.size })}</strong>{' '}
                {t('library.cabinet.batchHint')}
              </>
            ) : t('library.cabinet.arrangeHint')}
          </motion.p>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="shelf">
          <div className="shelf-row">
            {Array.from({ length: 24 }, (_, i) => (
              <div key={i} className="spine-slot" style={{ width: 28 }}>
                <div className="skel" style={{ height: '100%' }} />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div ref={shelf}>
        <Shelf
          entries={shown}
          arranging={arranging}
          pulledId={open?.album.id}
          onOpen={openAlbum}
          selected={selection?.ids}
          onSelect={select}
          onMove={move}
          onToggleFlat={toggleFlat}
          onEditDivider={(id, el) => setEditing({ id, from: el.getBoundingClientRect() })}
        />
        </div>
      )}
      {arranging && editing && editingDivider && (
        <DividerEditor
          key={editing.id}
          divider={editingDivider}
          from={editing.from}
          onChange={changeDivider}
          onRemove={removeDivider}
          onClose={() => setEditing(null)}
        />
      )}
      {!loading && !shown.some((e) => e.kind === 'album') && (
        <div className="empty">{albums.length ? t('library.cabinet.emptyFiltered') : t('library.empty')}</div>
      )}

      {open && (
        <CaseViewer
          key={open.album.id}
          album={open.album}
          from={open.from}
          findSlot={() => slotRect(open.album.id)}
          onClosed={() => setOpen(null)}
        />
      )}
    </div>
  )
}
