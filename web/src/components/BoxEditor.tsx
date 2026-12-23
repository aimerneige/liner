import { motion } from 'motion/react'
import { ChevronDown, ChevronUp, Crop, Disc3, ImagePlus, PackageOpen, Trash2, X } from 'lucide-react'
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
  /** print a new picture on it, another part of the one it has (true), or none (false) */
  onPicture: (from: File | boolean) => void
  /** the picture is being changed */
  busy: boolean
  onClose: () => void
}

const W = 340

/** A card beside a box set: its name, what is printed on it, what is in it and in which order, taking it apart. */
export function BoxEditor({ box, from, onChange, onPicture, busy, onClose }: Props) {
  const t = useT()
  const card = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)
  // once, or it would select what is being typed
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const el = e.target as Element
      // the cropper and questions are asked on top of it
      if (!card.current?.contains(el) && !el.closest('dialog, .confirm-wrap')) onClose()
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
  const height = Math.min(520, window.innerHeight - 16)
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
      <div className="bx-picture">
        {box.image && <img src={sized(box.image, 256)} alt="" />}
        <button type="button" className="btn sm" disabled={busy} onClick={() => file.current?.click()}>
          <ImagePlus size={14} />
          {t(box.image ? 'library.cabinet.boxPictureChange' : 'library.cabinet.boxPicture')}
        </button>
        {box.image && (
          <>
            <button type="button" className="icon-btn sm" disabled={busy} onClick={() => onPicture(true)} aria-label={t('library.cabinet.boxPictureCut')} title={t('library.cabinet.boxPictureCut')}>
              <Crop size={14} />
            </button>
            <button type="button" className="icon-btn sm" disabled={busy} onClick={() => onPicture(false)} aria-label={t('library.cabinet.boxPictureRemove')} title={t('library.cabinet.boxPictureRemove')}>
              <Trash2 size={14} />
            </button>
          </>
        )}
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) onPicture(f)
          }}
        />
      </div>
      <p className="faint">{t(box.image ? 'library.cabinet.boxPictureHint' : 'library.cabinet.boxHint')}</p>
      <ol>
        {albums.map((a, i) => (
          <Row
            key={a.id}
            album={a}
            printed={!box.image && a === cover}
            onPrint={box.image ? undefined : () => onChange({ cover: a.id })}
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
  onPrint?: () => void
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
      <button type="button" className="bx-thumb" disabled={!onPrint} aria-pressed={printed} aria-label={print} title={onPrint && print} onClick={onPrint}>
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
