import { DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import { memo, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { Album } from '../api/client'
import { useT } from '../i18n'
import { springs } from '../lib/motion'
import { usePlayer } from '../store/player'
import { BoxPrint, boxShelfMm } from './BoxPrint'
import { ShelfLens } from './CabinetControls'
import { albumsOf, layoutShelves, type BoxEntry, type ShelfEntry } from '../lib/shelf'
import { caseThicknessMm, useSpine } from './useSpine'

/** Where a dragged item would land next to this one. */
type Marker = 'before' | 'after' | undefined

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
  const { thickMm, caseType, vars, face } = useSpine(album, ref)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const selecting = batchSize !== undefined
  const draggable = arranging && batchSize !== 0
  const sortable = useSortable({ id: album.id, disabled: { draggable: !draggable, droppable: !arranging } })
  const flat = !!album.shelfFlat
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
      data-case-type={caseType}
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
        data-case-type={caseType}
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
            ...vars,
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

interface BoxSpineProps {
  box: BoxEntry
  index: number
  arranging: boolean
  pulled: boolean
  marker: Marker
  /** as for a spine */
  batchSize?: number
  onSelect: (id: string, shift: boolean) => void
  onOpen: (box: BoxEntry, el: HTMLElement) => void
  onEdit: (id: string, el: HTMLElement) => void
}

/** A box set on the shelf, closed, as wide as what is in it. */
const BoxSpine = memo(function BoxSpine({ box, index, arranging, pulled, marker, batchSize, onSelect, onOpen, onEdit }: BoxSpineProps) {
  const t = useT()
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const selecting = batchSize !== undefined
  const draggable = arranging && batchSize !== 0
  const sortable = useSortable({ id: box.id, disabled: { draggable: !draggable, droppable: !arranging } })
  const mm = useMemo(() => boxShelfMm(box.albums), [box.albums])
  const name = box.name || t('library.cabinet.box')
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (selecting && e.key === ' ' && !sortable.isSorting) {
      e.preventDefault()
      if (!e.repeat) onSelect(box.id, e.shiftKey)
      return
    }
    ;(sortable.listeners as { onKeyDown?: (e: KeyboardEvent) => void } | undefined)?.onKeyDown?.(e)
  }
  return (
    <motion.div
      className="spine-slot box"
      data-marker={marker}
      style={{ '--thick-mm': mm } as CSSProperties}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springs.settle, delay: Math.min(index, 36) * 0.009 }}
    >
      <button
        ref={sortable.setNodeRef}
        {...(draggable ? { ...sortable.attributes, ...sortable.listeners } : {})}
        onKeyDown={arranging ? onKeyDown : undefined}
        aria-pressed={selecting ? !!batchSize : sortable.attributes['aria-pressed']}
        data-spine={box.id}
        className={
          'spine box' +
          (box.albums.some((a) => a.id === nowAlbum) ? ' playing' : '') +
          (arranging ? ' arranging' : '') +
          (sortable.isDragging ? ' dragging' : '') +
          (pulled ? ' pulled' : '')
        }
        style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
        onClick={(e) => {
          if (!arranging) onOpen(box, e.currentTarget)
          else if (selecting || e.ctrlKey || e.metaKey || e.shiftKey) onSelect(box.id, e.shiftKey)
          else onEdit(box.id, e.currentTarget)
        }}
        aria-label={!arranging ? t('library.cabinet.boxOpen', { name }) : selecting ? name : t('library.cabinet.boxDrag', { name })}
      >
        <BoxPrint box={box} mm={mm} />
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
  /** album or box currently pulled out (its slot stays empty) */
  pulledId?: string | null
  onOpen: (album: Album, el: HTMLElement) => void
  onOpenBox: (box: BoxEntry, el: HTMLElement) => void
  onMove?: (id: string, overId: string) => void
  onToggleFlat?: (id: string) => void
  /** a divider or a box was clicked while arranging */
  onEdit?: (id: string, el: HTMLElement) => void
}

// the others stay put while dragging; a marker shows where the item would go
const stayPut = () => null

export function Shelf({ entries, arranging = false, selected, onSelect, pulledId, onOpen, onOpenBox, onMove, onToggleFlat, onEdit }: ShelfProps) {
  const root = useRef<HTMLDivElement>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const [over, setOver] = useState<{ id: string; marker: Marker }>()
  const ids = useMemo(() => entries.map((e) => e.id), [entries])
  const albums = useMemo(() => albumsOf(entries), [entries])
  const boxes = useMemo(() => entries.filter((e) => e.kind === 'box'), [entries])
  const shelves = useMemo(() => layoutShelves(entries, caseThicknessMm), [entries])
  // stable callbacks for the memoised spines
  const cb = useRef({ onToggleFlat, onEdit })
  cb.current = { onToggleFlat, onEdit }
  const toggleFlat = useMemo(() => (id: string) => cb.current.onToggleFlat?.(id), [])
  const edit = useMemo(() => (id: string, el: HTMLElement) => cb.current.onEdit?.(id, el), [])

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
      {!arranging && !pulledId && <ShelfLens root={root} albums={albums} boxes={boxes} />}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragOver={dragOver} onDragEnd={end} onDragCancel={() => setOver(undefined)}>
        <SortableContext items={ids} strategy={stayPut}>
          {shelves.map((blocks, si) => (
            <div className="shelf-row" key={si}>
              {blocks.map((b) => {
                if (b.kind === 'divider')
                  return <Divider key={b.entry.id} entry={b.entry} arranging={arranging} marker={markerOf(b.entry.id)} onEdit={edit} />
                if (b.kind === 'box')
                  return (
                    <BoxSpine
                      key={b.entry.id}
                      box={b.entry}
                      index={index++}
                      arranging={arranging}
                      batchSize={selected && (selected.has(b.entry.id) ? selected.size : 0)}
                      onSelect={onSelect}
                      pulled={pulledId === b.entry.id}
                      marker={markerOf(b.entry.id)}
                      onOpen={onOpenBox}
                      onEdit={edit}
                    />
                  )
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
