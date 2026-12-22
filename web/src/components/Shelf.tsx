import { DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { shelfCopy, type Album } from '../api/client'
import { useT } from '../i18n'
import { hasCaseColor, sampleCaseColor } from '../lib/caseColor'
import { springs } from '../lib/motion'
import { usePrintStyle } from '../lib/printStyle'
import { spineArt } from '../packaging/caseArt'
import { caseColors, packAlbum } from '../packaging/liner'
import { panelBackground } from '../packaging/sheets'
import { usePlayer } from '../store/player'
import { SpinePaper } from './SpinePaper'
import { ShelfLens } from './CabinetControls'
import { layoutShelves, type ShelfEntry } from '../lib/shelf'

/** Lazily derive a spine colour from the cover the first time it scrolls into view. */
function useSpineColor(album: Album, ref: React.RefObject<HTMLElement | null>) {
  const [c, setC] = useState<{ color: string; ink: string }>(() => caseColors(album))
  const styled = hasCaseColor(album)
  useEffect(() => setC(caseColors(album)), [album])
  useEffect(() => {
    if (styled || !album.coverUrl || !ref.current) return
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      const sampled = await sampleCaseColor(album)
      if (sampled) setC(sampled) // else keep the hash colour
    })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [album, styled, ref])
  return c
}

/** How much shelf a case takes, in mm: its thickness, with a paper outer case's walls. */
export function caseThicknessMm(album: Album) {
  const art = spineArt(packAlbum(album))
  return art.thicknessMm + (art.slipcase ? art.slipcase.wallMm * 2 : 0)
}

/** Where a dragged item would land next to this one. */
type Marker = 'before' | 'after' | undefined

/** The spine of an unfolded strip. Of a scan only that part is loaded, once it scrolls into view. */
function SpineStrip({ url, from, to, className, style }: { url: string; from: number; to: number; className: string; style?: CSSProperties }) {
  const copy = shelfCopy(url, from, to)
  if (copy) return <img className={className} style={style} src={copy} loading="lazy" alt="" draggable={false} />
  return <span className={className} style={{ ...style, ...panelBackground(url, from, to) }} />
}

interface SpineProps {
  album: Album
  index: number
  arranging: boolean
  pulled: boolean
  marker: Marker
  /** Undefined outside batch mode, zero for an unselected album. */
  batchSize?: number
  onSelect: (id: string, shift: boolean) => void
  onOpen: (album: Album, el: HTMLElement) => void
  onToggleFlat: (id: string) => void
}

const Spine = memo(function Spine({ album, index, arranging, pulled, marker, batchSize, onSelect, onOpen, onToggleFlat }: SpineProps) {
  const t = useT()
  const ref = useRef<HTMLButtonElement | null>(null)
  const colors = useSpineColor(album, ref)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const selecting = batchSize !== undefined
  const draggable = arranging && batchSize !== 0
  const sortable = useSortable({ id: album.id, disabled: { draggable: !draggable, droppable: !arranging } })
  const flat = !!album.shelfFlat
  // the left spine as on the case: the insert's spine fold (uploaded or generated)
  // and, with an OBI, the strip's middle panel over it
  const fallback = usePrintStyle((s) => s.style)
  const art = useMemo(() => {
    const pack = packAlbum({ ...album, ...colors })
    return spineArt({ ...pack, artworkStyle: pack.artworkStyle ?? fallback })
  }, [album, colors, fallback])
  // a paper outer case hides the spine fold; an OBI goes around the outer case
  const slip = art.slipcase
  const obi = album.packaging?.obiEnabled ? art.obi : undefined
  const obiMm = obi ? obi.backMm + obi.depthMm + obi.frontMm : 1
  const paper = slip ? 1 : art.spinePaper
  const thickMm = art.thicknessMm + (slip ? slip.wallMm * 2 : 0)
  const face = (
    <>
      <SpinePaper art={art} className="spine-paper" shelf />
      {slip?.url && <SpineStrip url={slip.url} from={slip.folds[0]} to={slip.folds[1]} className="spine-obi spine-slip" />}
      {obi && (
        <SpineStrip
          url={obi.url}
          from={obi.backMm / obiMm}
          to={(obi.backMm + obi.depthMm) / obiMm}
          className="spine-obi"
          style={{ top: `${((125 - obi.heightMm) / 250) * 100}%`, height: `${(obi.heightMm / 125) * 100}%` }}
        />
      )}
      <span className="spine-gloss" />
    </>
  )
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    // Space selects, Enter starts a keyboard drag. Keep Space away from the player.
    if (selecting && e.key === ' ' && !sortable.isSorting) {
      e.preventDefault()
      if (!e.repeat) onSelect(album.id, e.shiftKey)
      return
    }
    if (!selecting && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'r') {
      e.preventDefault()
      onToggleFlat(album.id)
      return
    }
    ;(sortable.listeners as { onKeyDown?: (e: KeyboardEvent) => void } | undefined)?.onKeyDown?.(e)
  }
  return (
    <motion.div
      className={'spine-slot' + (flat ? ' flat' : '')}
      data-case-type={art.caseType}
      data-marker={marker}
      style={{ '--thick-mm': thickMm } as CSSProperties}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springs.settle, delay: Math.min(index, 36) * 0.009 }}
    >
      <button
        ref={(el) => {
          ref.current = el
          sortable.setNodeRef(el)
        }}
        {...(draggable ? { ...sortable.attributes, ...sortable.listeners } : {})}
        onKeyDown={arranging ? onKeyDown : undefined}
        aria-pressed={selecting ? !!batchSize : sortable.attributes['aria-pressed']}
        data-spine={album.id}
        data-case-type={art.caseType}
        className={
          'spine' +
          (flat ? ' flat' : '') +
          (nowAlbum === album.id ? ' playing' : '') +
          (arranging ? ' arranging' : '') +
          (sortable.isDragging ? ' dragging' : '') +
          (pulled ? ' pulled' : '')
        }
        style={
          {
            '--thick-mm': thickMm,
            '--sbg': colors.color,
            '--sink': colors.ink,
            '--paper': `${paper * 100}%`,
            '--paper-f': paper,
            transform: CSS.Translate.toString(sortable.transform),
            transition: sortable.transition,
          } as CSSProperties
        }
        onClick={(event) => {
          if (!ref.current) return
          if (!arranging) onOpen(album, ref.current)
          else if (selecting || event.ctrlKey || event.metaKey || event.shiftKey) onSelect(album.id, event.shiftKey)
          else onToggleFlat(album.id)
        }}
        aria-label={
          !arranging
            ? t('library.cabinet.pullOut', { name: album.name })
            : selecting
              ? album.name
              : t(flat ? 'library.cabinet.dragToMoveFlat' : 'library.cabinet.dragToMove', { name: album.name })
        }
      >
        {/* lying down, the spine as it stands turned a quarter to the left */}
        {flat ? <span className="spine-turn">{face}</span> : face}
        <span className="spine-hit" aria-hidden="true" />
      </button>
      {sortable.isDragging && batchSize !== undefined && batchSize > 1 && (
        <span className="spine-batch-count" aria-hidden="true" style={{ transform: CSS.Translate.toString(sortable.transform) }}>
          {batchSize}
        </span>
      )}
    </motion.div>
  )
})

interface DividerProps {
  entry: Extract<ShelfEntry, { kind: 'divider' }>
  arranging: boolean
  marker: Marker
  onEdit: (id: string, el: HTMLElement) => void
}

const Divider = memo(function Divider({ entry, arranging, marker, onEdit }: DividerProps) {
  const t = useT()
  const sortable = useSortable({ id: entry.id, disabled: !arranging })
  const className =
    'shelf-divider' +
    (entry.label ? ' labelled' : '') +
    (entry.newShelf ? ' ends-shelf' : '') +
    (arranging ? ' arranging' : '') +
    (sortable.isDragging ? ' dragging' : '')
  const label = entry.label && <span className="shelf-divider-label">{entry.label}</span>
  if (!arranging)
    return (
      <div className={className} role="separator" aria-label={entry.label || undefined}>
        {label}
      </div>
    )
  return (
    <button
      ref={sortable.setNodeRef}
      {...sortable.attributes}
      {...sortable.listeners}
      className={className}
      data-divider={entry.id}
      data-marker={marker}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      onClick={(e) => onEdit(entry.id, e.currentTarget)}
      aria-label={t('library.cabinet.dividerEdit', { name: entry.label || t('library.cabinet.divider') })}
    >
      {label}
    </button>
  )
})

interface ShelfProps {
  entries: ShelfEntry[]
  arranging?: boolean
  selected?: ReadonlySet<string>
  onSelect: (id: string, shift: boolean) => void
  /** album currently pulled out (its slot stays empty) */
  pulledId?: string | null
  onOpen: (album: Album, el: HTMLElement) => void
  onMove?: (id: string, overId: string) => void
  onToggleFlat?: (id: string) => void
  onEditDivider?: (id: string, el: HTMLElement) => void
}

// the others stay put while dragging; a marker shows where the item would go
const stayPut = () => null

export function Shelf({ entries, arranging = false, selected, onSelect, pulledId, onOpen, onMove, onToggleFlat, onEditDivider }: ShelfProps) {
  const root = useRef<HTMLDivElement>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const [over, setOver] = useState<{ id: string; marker: Marker }>()
  const ids = useMemo(() => entries.map((e) => e.id), [entries])
  const albums = useMemo(() => entries.flatMap((e) => (e.kind === 'album' ? [e.album] : [])), [entries])
  const shelves = useMemo(() => layoutShelves(entries, caseThicknessMm), [entries])
  // stable callbacks for the memoised spines
  const cb = useRef({ onToggleFlat, onEditDivider })
  cb.current = { onToggleFlat, onEditDivider }
  const toggleFlat = useMemo(() => (id: string) => cb.current.onToggleFlat?.(id), [])
  const editDivider = useMemo(() => (id: string, el: HTMLElement) => cb.current.onEditDivider?.(id, el), [])

  const dragOver = (e: DragOverEvent) => {
    if (!e.over || e.over.id === e.active.id) return setOver(undefined)
    if (selected?.has(String(e.active.id)) && selected.has(String(e.over.id))) return setOver(undefined)
    const from = ids.indexOf(String(e.active.id))
    const to = ids.indexOf(String(e.over.id))
    setOver({ id: String(e.over.id), marker: from < to ? 'after' : 'before' })
  }
  const end = (e: DragEndEvent) => {
    setOver(undefined)
    if (e.over && e.active.id !== e.over.id) onMove?.(String(e.active.id), String(e.over.id))
  }
  const markerOf = (id: string) => (over?.id === id ? over.marker : undefined)
  let index = 0
  return (
    <div ref={root} className={'shelf' + (arranging ? ' arranging' : '') + (selected ? ' selecting' : '')}>
      {!arranging && !pulledId && <ShelfLens root={root} albums={albums} />}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragOver={dragOver} onDragEnd={end} onDragCancel={() => setOver(undefined)}>
        <SortableContext items={ids} strategy={stayPut}>
          {shelves.map((blocks, si) => (
            <div className="shelf-row" key={si}>
              {blocks.map((b) => {
                if (b.kind === 'divider')
                  return <Divider key={b.entry.id} entry={b.entry} arranging={arranging} marker={markerOf(b.entry.id)} onEdit={editDivider} />
                const spine = (e: Extract<ShelfEntry, { kind: 'album' }>) => (
                  <Spine
                    key={e.id}
                    album={e.album}
                    index={index++}
                    arranging={arranging}
                    batchSize={selected && (selected.has(e.id) ? selected.size : 0)}
                    onSelect={onSelect}
                    pulled={pulledId === e.id}
                    marker={markerOf(e.id)}
                    onOpen={onOpen}
                    onToggleFlat={toggleFlat}
                  />
                )
                if (b.kind === 'album') return spine(b.entry)
                return (
                  <div className="shelf-pile" key={'pile:' + b.entries[0].id}>
                    {b.entries.map(spine)}
                  </div>
                )
              })}
            </div>
          ))}
        </SortableContext>
      </DndContext>
    </div>
  )
}
