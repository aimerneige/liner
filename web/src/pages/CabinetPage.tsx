import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftRight, Check, ListChecks, Package, Search, SeparatorVertical } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, DISPLAY_COPY, sized, type Album } from '../api/client'
import { BoxEditor } from '../components/BoxEditor'
import { BOX_HEIGHT_MM, boxWidthMm } from '../components/BoxPrint'
import { BoxViewer } from '../components/BoxViewer'
import { confirmDialog } from '../components/ConfirmDialog'
import { DividerEditor } from '../components/DividerEditor'
import {
  albumEntry, albumsOf, changeBox, dividerEntry, mergeLayout, moveEntry, ofFormat, packBox, selectAlbum, sortAlbums, toBoxes, toItems,
  type BoxEntry, type ShelfEntry, type ShelfFormat, type ShelfSelection,
} from '../lib/shelf'
import { CaseViewer } from '../components/CaseViewer'
import { Shelf } from '../components/Shelf'
import { useCropper } from '../components/useCropper'
import { useT } from '../i18n'
import { useKeepScroll } from '../lib/keepScroll'
import { useFlip } from '../lib/motion'
import { readArtwork } from '../packaging/readArtwork'
import { toast, useUI } from '../store/ui'
import { Select } from '../components/Select'

/** The whole cabinet, kept across navigations so returning is instant. */
const memo: { entries: ShelfEntry[] | null; partial: boolean } = { entries: null, partial: false }

const FORMAT = 'liner.cabinetFormat'
const savedFormat = (): ShelfFormat => {
  const v = localStorage.getItem(FORMAT)
  return v === 'physical' || v === 'digital' ? v : ''
}

async function loadAll(): Promise<ShelfEntry[]> {
  // without it the cabinet must not be saved again: that would drop its dividers and boxes
  const shelf = api.shelf().catch((e) => {
    toast((e as Error).message, 'error')
    return null
  })
  const all: Album[] = []
  for (let offset = 0; ; offset += 500) {
    const r = await api.albums('alphabeticalByName', 500, offset)
    all.push(...r.albums)
    if (!r.hasMore) break
  }
  const layout = await shelf
  memo.partial = !layout
  return mergeLayout(sortAlbums(all), layout?.dividers ?? [], layout?.boxes)
}

/** First spine, box or divider showing below the page header: where a new divider goes. */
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
  const [openBox, setOpenBox] = useState<{ box: BoxEntry; from: DOMRect; pull?: string } | null>(null)
  const pullBox = useCallback((box: BoxEntry, el: HTMLElement) => setOpenBox({ box, from: el.getBoundingClientRect() }), [])
  const [editing, setEditing] = useState<{ id: string; from: DOMRect } | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const saveTimer = useRef(0)
  const albums = useMemo(() => albumsOf(entries), [entries])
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

  // /cabinet?open=<id> (from the album page): find the spine, pull it out; out of its box if it is in one
  useEffect(() => {
    if (loading || !openId) return
    if (format && albums.some((a) => a.id === openId && !!a.digital !== (format === 'digital'))) {
      // it is one of those left out: show all, and come back here
      setChosenFormat('')
      return
    }
    setParams({}, { replace: true })
    const box = entries.find((e): e is BoxEntry => e.kind === 'box' && e.albums.some((a) => a.id === openId))
    const el = document.querySelector<HTMLElement>(`[data-spine="${CSS.escape(box?.id ?? openId)}"]`)
    const album = albums.find((a) => a.id === openId)
    if (!el || !album) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    // not cancelled on re-run: clearing the parameter re-runs this effect
    window.setTimeout(() => {
      if (!el.isConnected) return
      const from = el.getBoundingClientRect()
      if (box) setOpenBox({ box, from, pull: openId })
      else setOpen({ album, from })
    }, 650)
  }, [loading, openId, entries, albums, setParams, format])

  const genres = useMemo(() => {
    const n = new Map<string, number>()
    for (const a of albums) if (a.genre) n.set(a.genre, (n.get(a.genre) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
  }, [albums])

  // filtering shows the matching albums without the dividers, and out of their boxes
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (arranging) return entries
    const kept = ofFormat(entries, format)
    if (!q && !genre) return kept
    return kept
      .flatMap((e) => albumsOf([e]).filter((a) =>
        (!format || !!a.digital === (format === 'digital')) &&
        (!genre || a.genre === genre) &&
        (!q || `${a.name} ${a.artist} ${e.kind === 'box' ? e.name : ''}`.toLowerCase().includes(q))))
      .map(albumEntry)
  }, [entries, format, query, genre, arranging])

  const save = (next: ShelfEntry[]) => {
    window.clearTimeout(saveTimer.current)
    const items = toItems(next)
    const boxes = toBoxes(next)
    // saves run in order; only the last one matters
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => api.saveShelf(items, boxes))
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

  /** As commit, but asks first when a box goes that has a picture of its own: the picture goes with it. */
  const commitBoxes = async (next: ShelfEntry[], later = false) => {
    const gone = entries.find((e): e is BoxEntry => e.kind === 'box' && !!e.image && !next.some((n) => n.id === e.id))
    if (gone && !await confirmDialog(t('library.cabinet.boxPictureLost', { name: gone.name || t('library.cabinet.box') }), { danger: true })) return false
    commit(next, later)
    return true
  }
  const [crop, cropper] = useCropper()
  const [printing, setPrinting] = useState(false)
  const changePicture = async (box: BoxEntry, from: File | boolean) => {
    setPrinting(true)
    try {
      let printed: { image?: string; original?: string } = {}
      if (from) {
        const file = from === true ? undefined : from
        const chosen = await crop({
          source: file ? await readArtwork(file) : sized(box.original, DISPLAY_COPY)!,
          name: file?.name ?? box.name,
          aspect: boxWidthMm(box.albums) / BOX_HEIGHT_MM,
        })
        if (!chosen) return
        // the server has to know the box first
        pending.current?.()
        await saveQueue.current
        printed = await api.setBoxPicture(box.id, chosen.cut, file)
      } else await api.deleteBoxPicture(box.id)
      const next = (memo.entries ?? []).map((e) => (e.kind === 'box' && e.id === box.id ? { ...e, image: printed.image, original: printed.original } : e))
      memo.entries = next
      setEntries(next)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setPrinting(false)
    }
  }

  const select = useCallback((id: string, shift: boolean) => {
    setSelection((current) => selectAlbum(entries.filter((e) => e.kind !== 'divider'), current, id, shift))
  }, [entries])
  const move = (id: string, overId: string) => {
    const next = moveEntry(entries, id, overId, selection?.ids)
    if (next === entries) return
    commit(next)
    if (selection?.ids.has(id)) setSelection({ ids: new Set() })
  }
  const toggleFlat = (id: string) =>
    commit(entries.map((e) => (e.kind === 'album' && e.id === id ? albumEntry({ ...e.album, shelfFlat: !e.album.shelfFlat }) : e)))
  const pack = async () => {
    const packed = selection && packBox(entries, selection.ids)
    if (!packed || !await commitBoxes(packed.entries)) return
    setSelection(undefined)
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-spine="${CSS.escape(packed.id)}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'nearest' })
      // the card closes when the page scrolls
      requestAnimationFrame(() => setEditing({ id: packed.id, from: el.getBoundingClientRect() }))
    })
  }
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

  const editingBox = entries.find((e): e is BoxEntry => e.id === editing?.id && e.kind === 'box')

  const slotRect = (id: string) =>
    document.querySelector(`[data-spine="${CSS.escape(id)}"]`)?.getBoundingClientRect()

  return (
    <div className="page">
      <div className="page-head cabinet-head">
        <div>
          <h1 className="page-title">{t('library.cabinet.title')}</h1>
          <div className="page-sub">{t('library.cabinet.count', { count: albums.length })}</div>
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
            {selection && (
              <button className="btn" onClick={() => void pack()} disabled={selection.ids.size < 2} title={t('library.cabinet.boxPackHint')}>
                <Package size={15} />
                {t('library.cabinet.boxPack')}
              </button>
            )}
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
            disabled={loading || memo.partial}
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
          pulledId={openBox?.box.id ?? open?.album.id}
          onOpen={openAlbum}
          onOpenBox={pullBox}
          selected={selection?.ids}
          onSelect={select}
          onMove={move}
          onToggleFlat={toggleFlat}
          onEdit={(id, el) => setEditing({ id, from: el.getBoundingClientRect() })}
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
      {arranging && editing && editingBox && (
        <BoxEditor
          key={editing.id}
          box={editingBox}
          from={editing.from}
          onChange={(patch) => void commitBoxes(changeBox(entries, editing.id, patch), patch.name !== undefined)}
          onPicture={(from) => void changePicture(editingBox, from)}
          busy={printing}
          onClose={() => setEditing(null)}
        />
      )}
      {cropper}
      {!loading && !shown.some((e) => e.kind !== 'divider') && (
        <div className="empty">{albums.length ? t('library.cabinet.emptyFiltered') : t('library.empty')}</div>
      )}

      {openBox && (
        <BoxViewer
          key={openBox.box.id}
          box={openBox.box}
          from={openBox.from}
          findSlot={() => slotRect(openBox.box.id)}
          pull={openBox.pull}
          taken={open?.album.id}
          onTake={openAlbum}
          onClosed={() => setOpenBox(null)}
        />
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
