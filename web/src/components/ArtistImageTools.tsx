import { AnimatePresence, motion } from 'motion/react'
import { ImagePlus, Search, Sparkles, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, ApiError, type ArtistCandidate, type ArtistImage, type Artist } from '../api/client'
import { useT } from '../i18n'
import { readArtwork } from '../packaging/readArtwork'
import { toast } from '../store/ui'
import { dataBlob, useCropper } from './useCropper'

interface Props {
  artist: Artist
  onChanged: (img: ArtistImage | null) => void
}

/** Editors' controls for an artist's picture: upload, fetch from Deezer, pick a match, remove. */
export function ArtistImageTools({ artist, onChanged }: Props) {
  const t = useT()
  const fans = (n: number) =>
    n >= 10000
      ? t('library.artists.tools.fansTenK', { count: (n / 10000).toFixed(n >= 100000 ? 0 : 1) })
      : t('library.artists.tools.fans', { count: n })
  const [busy, setBusy] = useState<string | null>(null)
  const [picking, setPicking] = useState<ArtistCandidate[] | null>(null)
  const [crop, cropper] = useCropper()
  const input = useRef<HTMLInputElement>(null)

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const upload = (file: File) =>
    run('upload', async () => {
      const source = await readArtwork(file)
      setBusy(null)
      const res = await crop({ source, name: file.name, profile: { width: 1, height: 1, round: false }, lockAspect: true })
      if (!res) return
      setBusy('upload')
      onChanged(await api.uploadArtistImage(artist.id, await dataBlob(res.source)))
      toast(t('library.artists.tools.updated'), 'success')
    })

  const candidates = () =>
    run('pick', async () => {
      const r = await api.artistImageCandidates(artist.id)
      if (!r.candidates.length) toast(t('library.artists.tools.notFoundOnDeezer'), 'info')
      else setPicking(r.candidates)
    })

  const auto = () =>
    run('auto', async () => {
      try {
        onChanged(await api.fetchArtistImage(artist.id))
        toast(t('library.artists.tools.fetchedFromDeezer'), 'success')
      } catch (e) {
        // no confident match: let the editor choose
        if (e instanceof ApiError && e.status === 404) {
          const r = await api.artistImageCandidates(artist.id)
          if (r.candidates.length) setPicking(r.candidates)
          else toast(t('library.artists.tools.notFoundOnDeezer'), 'info')
          return
        }
        throw e
      }
    })

  const pick = (c: ArtistCandidate) =>
    run('pick', async () => {
      onChanged(await api.fetchArtistImage(artist.id, c.picture))
      setPicking(null)
      toast(t('library.artists.tools.usedPhoto', { name: c.name }), 'success')
    })

  const remove = () =>
    run('remove', async () => {
      await api.deleteArtistImage(artist.id)
      onChanged(null)
    })

  const spin = (k: string) => (busy === k ? <span className="spinner" /> : null)

  return (
    <div className="artist-tools">
      <button className="btn ghost sm" onClick={() => input.current?.click()} disabled={!!busy}>
        {spin('upload') ?? <ImagePlus size={15} />} {t('library.artists.tools.upload')}
      </button>
      <button className="btn ghost sm" onClick={() => void auto()} disabled={!!busy}>
        {spin('auto') ?? <Sparkles size={15} />} {t('library.artists.tools.autoFetch')}
      </button>
      <button className="btn ghost sm" onClick={() => void candidates()} disabled={!!busy}>
        {spin('pick') ?? <Search size={15} />} {t('library.artists.tools.pickPhoto')}
      </button>
      {artist.imageSource && (
        <button className="btn ghost sm" onClick={() => void remove()} disabled={!!busy}>
          {spin('remove') ?? <Trash2 size={15} />}{' '}
          {artist.imageSource === 'deezer' ? t('library.artists.tools.removeFetched') : t('library.artists.tools.removeUploaded')}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void upload(f)
        }}
      />
      {cropper}
      {createPortal(
        <AnimatePresence>
          {picking && (
            <motion.div className="pick-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <div className="scrim" onClick={() => setPicking(null)} />
              <motion.div
                className="pick-modal"
                role="dialog"
                aria-label={t('library.artists.tools.pickDialogLabel')}
                initial={{ opacity: 0, y: 20, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 20, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              >
                <div className="pick-head">
                  <div>
                    <h2>{t('library.artists.tools.pickTitle', { name: artist.name })}</h2>
                    <div className="faint">{t('library.artists.tools.pickSubtitle')}</div>
                  </div>
                  <span className="spacer" />
                  <button className="icon-btn sm" onClick={() => setPicking(null)} aria-label={t('common.actions.close')}>
                    <X size={18} />
                  </button>
                </div>
                <div className="pick-grid">
                  {picking.map((c) => (
                    <button key={c.picture} className="pick-item" onClick={() => void pick(c)} disabled={!!busy}>
                      <img src={c.thumb} alt="" referrerPolicy="no-referrer" />
                      <b>{c.name}</b>
                      <span className="faint">
                        {fans(c.fans)}
                        {c.exact
                          ? ` · ${t('library.artists.tools.exactMatch')}`
                          : c.alias
                            ? ` · ${t('library.artists.tools.bestMatch')}`
                            : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  )
}
