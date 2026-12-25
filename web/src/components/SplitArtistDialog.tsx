import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, type Artist } from '../api/client'
import { useT } from '../i18n'
import { springs } from '../lib/motion'
import { toast } from '../store/ui'

interface Props {
  /** the joint credit to take apart; the dialog is open while there is one */
  artist?: Artist
  onClose: () => void
  /** the artists there are now instead */
  onSplit: (artists: Artist[]) => void
}

/** Names the artists of a joint credit ("A × B") that Navidrome has as one. */
export function SplitArtistDialog({ artist, onClose, onSplit }: Props) {
  return createPortal(
    <AnimatePresence>{artist && <Dialog key={artist.id} artist={artist} onClose={onClose} onSplit={onSplit} />}</AnimatePresence>,
    document.body,
  )
}

function Dialog({ artist, onClose, onSplit }: Props & { artist: Artist }) {
  const t = useT()
  const [text, setText] = useState(artist.name)
  const [saving, setSaving] = useState(false)
  const names = text.split('\n').map((n) => n.trim()).filter(Boolean)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || saving) return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, saving])

  const save = async () => {
    // it would make all of the credit's albums the others' too
    if (names.some((n) => n.toLowerCase() === artist.name.trim().toLowerCase())) return toast(t('common.errors.splitNames'), 'error')
    setSaving(true)
    try {
      const artists = await api.splitArtist(artist.id, names)
      toast(t('library.artists.splitInto', { names: names.join(' / ') }), 'success')
      onSplit(artists)
    } catch (e) {
      toast((e as Error).message, 'error')
      setSaving(false)
    }
  }

  return (
    <motion.div className="confirm-wrap split-artist" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
      <div className="scrim" onClick={() => !saving && onClose()} />
      <motion.div
        className="confirm-modal wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-title"
        aria-describedby="split-hint"
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.97, transition: { duration: 0.14 } }}
        transition={springs.pop}
      >
        <h2 id="split-title">{t('library.artists.split')}</h2>
        <p id="split-hint">{t('library.artists.splitHint', { name: artist.name })}</p>
        <textarea
          className="textarea"
          aria-labelledby="split-title"
          rows={Math.min(Math.max(text.split('\n').length, 3), 8)}
          value={text}
          autoFocus
          disabled={saving}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="confirm-actions">
          <button className="btn" disabled={saving} onClick={onClose}>
            {t('common.actions.cancel')}
          </button>
          <button className="btn primary" disabled={saving || names.length < 2} onClick={() => void save()}>
            {saving && <span className="spinner" />} {t('library.artists.splitDo')}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
