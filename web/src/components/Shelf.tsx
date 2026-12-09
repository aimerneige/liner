import { DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { sized, type Album } from '../api/client'
import { getSpineColor, setSpineColor } from '../lib/cache'
import { extractPalette, mix } from '../lib/color'
import { caseArt } from '../packaging/caseArt'
import { caseColors, packAlbum } from '../packaging/liner'
import { usePlayer } from '../store/player'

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
  const ref = useRef<HTMLButtonElement | null>(null)
  const colors = useSpineColor(album, ref)
  const nowAlbum = usePlayer((s) => s.queue[s.index]?.albumId)
  const sortable = useSortable({ id: album.id, disabled: !arranging })
  // vary thickness slightly by track count: singles are slim, box sets thick
  const w = 26 + Math.min(10, Math.max(0, album.songCount - 8) * 0.6)
  // OBI: the strip's middle panel covers the spine
  const obi = useMemo(() => (album.packaging?.obiEnabled ? caseArt(packAlbum({ ...album, ...colors })).obi : undefined), [album, colors])
  return (
    <motion.div
      className="spine-slot"
      style={{ width: w }}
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
        className={
          'spine' +
          (nowAlbum === album.id ? ' playing' : '') +
          (arranging ? ' arranging' : '') +
          (sortable.isDragging ? ' dragging' : '') +
          (pulled ? ' pulled' : '')
        }
        style={
          {
            '--sbg': colors.color,
            '--sink': colors.ink,
            transform: CSS.Translate.toString(sortable.transform),
            transition: sortable.transition,
          } as CSSProperties
        }
        onClick={() => !arranging && ref.current && onOpen(album, ref.current)}
        title={`${album.artist} — ${album.name}`}
        aria-label={arranging ? `拖动以移动 ${album.name}` : `取出 ${album.name}`}
      >
        {album.spineUrl ? (
          <img src={album.spineUrl} alt="" draggable={false} />
        ) : (
          <span className="spine-text">
            <b>{album.name}</b>
            <i>{album.artist}</i>
          </span>
        )}
        {obi && (
          <span
            className="spine-obi"
            style={{
              backgroundImage: `url("${obi.url}")`,
              backgroundSize: `${((obi.backMm + obi.depthMm + obi.frontMm) / obi.depthMm) * 100}% 100%`,
              backgroundPosition: `${(obi.backMm / (obi.backMm + obi.frontMm)) * 100}% 0`,
            }}
          />
        )}
        <span className="spine-gloss" />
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
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const end = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) onMove?.(String(e.active.id), String(e.over.id))
  }
  return (
    <div className={'shelf' + (arranging ? ' arranging' : '')}>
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
