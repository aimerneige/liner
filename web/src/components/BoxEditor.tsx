import { motion } from 'motion/react'
import { ChevronDown, ChevronUp, Disc3, PackageOpen, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { printedCover, sized, type Album } from '../api/client'
import { useT } from '../i18n'
import type { BoxEntry } from '../lib/shelf'
import { boxCover } from './BoxPrint'

interface Props {
  box: BoxEntry
  /** the box on the shelf, to sit next to */
  from: DOMRect
  onChange: (patch: Partial<Pick<BoxEntry, 'name' | 'cover' | 'albums'>>) => void
  onClose: () => void
}

const W = 340

/** A card beside a box set: its name, what is in it and in which order, whose cover it has, taking it apart. */
export function BoxEditor({ box, from, onChange, onClose }: Props) {
  const t = useT()
  const card = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // once, or it would select what is being typed
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Element)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', onClose, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onClose)
    }
  }, [onClose])
  const { albums } = box
  const cover = boxCover(box)
  const swap = (i: number, j: number) => {
    const next = [...albums]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange({ albums: next })
  }
  const width = Math.min(W, window.innerWidth - 16)
  const right = from.right + 10 + width < window.innerWidth - 8
  const left = right ? from.right + 10 : Math.max(8, Math.min(window.innerWidth - width - 8, from.left - 10 - width))
  const height = Math.min(460, window.innerHeight - 16)
  const top = Math.max(8, Math.min(window.innerHeight - height - 8, from.top))
  return createPortal(
    <motion.div
      ref={card}
      className="divider-editor bx-editor ui-select-pop"
      role="dialog"
      aria-label={t('library.cabinet.dividerEdit', { name: box.name || t('library.cabinet.box') })}
      style={{ left, top, width, maxHeight: height }}
      initial={{ opacity: 0, x: right ? -6 : 6, scale: 0.98 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
    >
      <label className="field">
        <span className="faint">{t('library.cabinet.boxName')}</span>
        <input
          ref={input}
          className="input"
          value={box.name}
          maxLength={100}
          onChange={(e) => onChange({ name: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && onClose()}
        />
      </label>
      <p className="faint">{t('library.cabinet.boxHint')}</p>
      <ol>
        {albums.map((a, i) => (
          <Row
            key={a.id}
            album={a}
            printed={a === cover}
            onPrint={() => onChange({ cover: a.id })}
            onUp={i > 0 ? () => swap(i, i - 1) : undefined}
            onDown={i < albums.length - 1 ? () => swap(i, i + 1) : undefined}
            onRemove={() => onChange({ albums: albums.filter((x) => x !== a) })}
          />
        ))}
      </ol>
      <button className="btn danger" onClick={() => onChange({ albums: [] })}>
        <PackageOpen size={14} />
        {t('library.cabinet.boxUnpack')}
      </button>
    </motion.div>,
    document.body,
  )
}

function Row({ album, printed, onPrint, onUp, onDown, onRemove }: {
  album: Album
  printed: boolean
  onPrint: () => void
  onUp?: () => void
  onDown?: () => void
  onRemove: () => void
}) {
  const t = useT()
  const src = sized(printedCover(album), 96)
  const print = t('library.cabinet.boxCover', { name: album.name })
  const out = t('library.cabinet.boxTakeOut', { name: album.name })
  return (
    <li>
      <button type="button" className="bx-thumb" aria-pressed={printed} aria-label={print} title={print} onClick={onPrint}>
        {src ? <img src={src} loading="lazy" alt="" /> : <Disc3 size={16} />}
      </button>
      <span title={album.name}>{album.name}</span>
      <button type="button" className="icon-btn sm" disabled={!onUp} onClick={onUp} aria-label={t('library.cabinet.boxUp', { name: album.name })}>
        <ChevronUp size={14} />
      </button>
      <button type="button" className="icon-btn sm" disabled={!onDown} onClick={onDown} aria-label={t('library.cabinet.boxDown', { name: album.name })}>
        <ChevronDown size={14} />
      </button>
      <button type="button" className="icon-btn sm" onClick={onRemove} aria-label={out} title={out}>
        <X size={14} />
      </button>
    </li>
  )
}
