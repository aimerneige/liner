import { AnimatePresence, motion } from 'motion/react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, ApiError, sized, type Photo } from '../api/client'
import { useT } from '../i18n'
import { forgetPhotos } from '../store/photos'
import { toast } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import './photos.css'

interface Props {
  owner: 'albums' | 'artists'
  id: string
  photos: Photo[]
  onChanged: (photos: Photo[]) => void
  /** shown above the grid */
  hint?: string
}

/**
 * Editors' list of an album's or an artist's backdrop photos: add several at
 * once (picker or drop), delete one by one. They play behind the lyrics.
 */
export function PhotoManager({ owner, id, photos, onChanged, hint }: Props) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [over, setOver] = useState(false)
  // uploads finish one after another: keep adding to the latest list
  const latest = useRef(photos)
  latest.current = photos
  const changed = useRef(onChanged)
  changed.current = onChanged

  const upload = async (files: File[]) => {
    files = files.filter((f) => f.type.startsWith('image/'))
    if (!files.length || busy) return
    let added = 0
    let lastError = ''
    let failed = 0
    setBusy({ done: 0, total: files.length })
    for (const [i, f] of files.entries()) {
      try {
        const p = await api.uploadPhoto(owner, id, f)
        latest.current = [...latest.current, p]
        changed.current(latest.current)
        added++
      } catch (e) {
        failed++
        lastError = e instanceof ApiError && e.status === 409 ? t('library.photos.full') : (e as Error).message
        if (e instanceof ApiError && e.status === 409) {
          failed += files.length - i - 1
          break
        }
      }
      setBusy({ done: i + 1, total: files.length })
    }
    setBusy(null)
    if (added) forgetPhotos()
    if (added) toast(t('library.photos.uploaded', { count: added }), 'success')
    if (failed) toast(t('library.photos.someFailed', { count: failed, error: lastError }), 'error')
  }

  const remove = async (p: Photo) => {
    if (!(await confirmDialog(t('library.photos.removeConfirm'), { danger: true }))) return
    try {
      await api.deleteAsset(p.id)
      latest.current = latest.current.filter((x) => x.id !== p.id)
      changed.current(latest.current)
      forgetPhotos()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <div
      className={'photos' + (over ? ' over' : '')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setOver(false)
        void upload([...e.dataTransfer.files])
      }}
    >
      {hint && <p className="ed-hint faint">{hint}</p>}
      <div className="photos-bar">
        <button className="btn ghost sm" onClick={() => input.current?.click()} disabled={!!busy}>
          {busy ? <span className="spinner" /> : <ImagePlus size={15} />}{' '}
          {busy ? `${busy.done} / ${busy.total}` : t('library.photos.add')}
        </button>
        {photos.length > 0 && <span className="faint">{t('library.photos.count', { count: photos.length })}</span>}
      </div>
      {photos.length === 0 ? (
        <div className="photos-empty faint">{t('library.photos.empty')}</div>
      ) : (
        <div className="photos-grid">
          <AnimatePresence initial={false}>
            {photos.map((p) => (
              <motion.div
                key={p.id}
                className="photos-item"
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
              >
                <a href={p.url} target="_blank" rel="noreferrer">
                  <img src={sized(p.url, 256)} alt="" loading="lazy" />
                </a>
                <button className="photos-del" title={t('library.photos.remove')} aria-label={t('library.photos.remove')} onClick={() => void remove(p)}>
                  <Trash2 size={14} />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
      {over && <div className="photos-drop">{t('library.photos.drop')}</div>}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const fs = [...(e.target.files ?? [])]
          e.target.value = ''
          void upload(fs)
        }}
      />
    </div>
  )
}
