import { DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { sized, type Album } from '../api/client'
import { useT } from '../i18n'
import { getSpineColor, setSpineColor } from '../lib/cache'
import { extractPalette, mix } from '../lib/color'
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
  const styled = !!(album.color || album.packaging?.artworkPalette || getSpineColor(album.id))
  useEffect(() => setC(caseColors(album)), [album])
  useEffect(() => {
    if (styled || !album.coverUrl || !ref.current) return
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      try {
        const p = await extractPalette(sized(album.coverUrl, 64)!)
        const pair: [string, string] = [mix(p.dominant, '#000000', 0.12), p.isDark ? mix(p.light, '#ffffff', 0.4) : '#15131a']
        setSpineColor(album.id, pair)
        setC({ color: pair[0], ink: pair[1] })
      } catch {
        /* keep the hash colour */
      }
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

interface SpineProps {
  album: Album
  index: number
  arranging: boolean
  pulled: boolean
  marker: Marker
  onOpen: (album: Album, el: HTMLElement) => void
  onToggleFlat: (id: string) => void
}

const Spine = memo(function Spine({ album, index, arranging, pulled, marker, onOpen, onToggleFlat }: SpineProps) {
  const t = useT()
  const ref = useRef<HTMLButtonElement | null>(null)
  const colors = useSpineColor(album, ref)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const sortable = useSortable({ id: album.id, disabled: !arranging })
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
  const paper = slip ? 1 : art.spinePaper
  const thickMm = art.thicknessMm + (slip ? slip.wallMm * 2 : 0)
  const face = (
    <>
      <SpinePaper art={art} className="spine-paper" />
      {slip?.url && <span className="spine-obi spine-slip" style={panelBackground(slip.url, ...slip.folds)} />}
      {obi && (
        <span
          className="spine-obi"
          style={{
            top: `${((125 - obi.heightMm) / 250) * 100}%`,
            height: `${(obi.heightMm / 125) * 100}%`,
            backgroundImage: `url("${obi.url}")`,
            backgroundSize: `${((obi.backMm + obi.depthMm + obi.frontMm) / Math.max(0.1, obi.depthMm)) * 100}% 100%`,
            backgroundPosition: `${obi.backMm + obi.frontMm > 0 ? (obi.backMm / (obi.backMm + obi.frontMm)) * 100 : 0}% 0`,
          }}
        />
      )}
      <span className="spine-gloss" />
    </>
  )
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (arranging && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'r') {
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
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 40) * 0.012, type: 'spring', stiffness: 260, damping: 24 }}
    >
      <button
        ref={(el) => {
          ref.current = el
          sortable.setNodeRef(el)
        }}
        {...(arranging ? { ...sortable.attributes, ...sortable.listeners, onKeyDown } : {})}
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
        onClick={() => {
          if (!ref.current) return
          if (arranging) onToggleFlat(album.id)
          else onOpen(album, ref.current)
        }}
        aria-label={
          arranging
            ? t(flat ? 'library.cabinet.dragToMoveFlat' : 'library.cabinet.dragToMove', { name: album.name })
            : t('library.cabinet.pullOut', { name: album.name })
        }
      >
        {/* lying down, the spine as it stands turned a quarter to the left */}
        {flat ? <span className="spine-turn">{face}</span> : face}
        <span className="spine-hit" aria-hidden="true" />
      </button>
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
  /** album currently pulled out (its slot stays empty) */
  pulledId?: string | null
  onOpen: (album: Album, el: HTMLElement) => void
  onMove?: (id: string, overId: string) => void
  onToggleFlat?: (id: string) => void
  onEditDivider?: (id: string, el: HTMLElement) => void
}

// the others stay put while dragging; a marker shows where the item would go
const stayPut = () => null

export function Shelf({ entries, arranging = false, pulledId, onOpen, onMove, onToggleFlat, onEditDivider }: ShelfProps) {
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
    <div ref={root} className={'shelf' + (arranging ? ' arranging' : '')}>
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
