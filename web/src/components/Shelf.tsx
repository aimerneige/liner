import { DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { sized, type Album } from '../api/client'
import { useT } from '../i18n'
import { getSpineColor, setSpineColor } from '../lib/cache'
import { extractPalette, mix } from '../lib/color'
import { spineArt } from '../packaging/caseArt'
import { caseColors, packAlbum } from '../packaging/liner'
import { panelBackground } from '../packaging/sheets'
import { usePlayer } from '../store/player'
import { SpinePaper } from './SpinePaper'
import { ShelfLens } from './CabinetControls'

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

interface SpineProps {
  album: Album
  index: number
  arranging: boolean
  pulled: boolean
  onOpen: (album: Album, el: HTMLElement) => void
}

const Spine = memo(function Spine({ album, index, arranging, pulled, onOpen }: SpineProps) {
  const t = useT()
  const ref = useRef<HTMLButtonElement | null>(null)
  const colors = useSpineColor(album, ref)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const sortable = useSortable({ id: album.id, disabled: !arranging })
  // the left spine as on the case: the insert's spine fold (uploaded or generated)
  // and, with an OBI, the strip's middle panel over it
  const art = useMemo(() => spineArt(packAlbum({ ...album, ...colors })), [album, colors])
  // a paper outer case hides the spine fold; an OBI goes around the outer case
  const slip = art.slipcase
  const obi = album.packaging?.obiEnabled ? art.obi : undefined
  const paper = slip ? 1 : art.spinePaper
  const thickMm = art.thicknessMm + (slip ? slip.wallMm * 2 : 0)
  return (
    <motion.div
      className="spine-slot"
      data-case-type={art.caseType}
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
        {...(arranging ? { ...sortable.attributes, ...sortable.listeners } : {})}
        data-spine={album.id}
        data-case-type={art.caseType}
        className={
          'spine' +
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
        onClick={() => !arranging && ref.current && onOpen(album, ref.current)}
        aria-label={arranging ? t('library.cabinet.dragToMove', { name: album.name }) : t('library.cabinet.pullOut', { name: album.name })}
      >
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
        <span className="spine-hit" aria-hidden="true" />
      </button>
    </motion.div>
  )
})

interface ShelfProps {
  albums: Album[]
  arranging?: boolean
  /** album currently pulled out (its slot stays empty) */
  pulledId?: string | null
  onOpen: (album: Album, el: HTMLElement) => void
  onMove?: (id: string, overId: string) => void
}

export function Shelf({ albums, arranging = false, pulledId, onOpen, onMove }: ShelfProps) {
  const root = useRef<HTMLDivElement>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const end = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) onMove?.(String(e.active.id), String(e.over.id))
  }
  return (
    <div ref={root} className={'shelf' + (arranging ? ' arranging' : '')}>
      {!arranging && !pulledId && <ShelfLens root={root} albums={albums} />}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
        <SortableContext items={albums.map((a) => a.id)} strategy={rectSortingStrategy}>
          <div className="shelf-row">
            {albums.map((a, i) => (
              <Spine key={a.id} album={a} index={i} arranging={arranging} pulled={pulledId === a.id} onOpen={onOpen} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  )
}
