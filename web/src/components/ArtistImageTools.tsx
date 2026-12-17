import { ImagePlus, Search, Sparkles, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, ApiError, type ArtistCandidate, type ArtistImage, type Artist } from '../api/client'
import { useI18n } from '../i18n'
import { readArtwork } from '../packaging/readArtwork'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import { dataBlob, useCropper } from './useCropper'

interface Props {
  artist: Artist
  onChanged: (img: ArtistImage | null) => void
}

/** Editors' controls for an artist's picture: upload, fetch from Deezer, pick a match, remove. */
export function ArtistImageTools({ artist, onChanged }: Props) {
  const { t, locale } = useI18n()
  const usesMyriad = locale.startsWith('zh') || locale === 'ja' || locale === 'ko'
  const fans = (n: number) =>
    n >= 10000
      ? usesMyriad
        ? t('library.artists.tools.fansTenK', { count: (n / 10000).toFixed(n >= 100000 ? 0 : 1) })
        : t('library.artists.tools.fans', { count: new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n) })
      : t('library.artists.tools.fans', { count: new Intl.NumberFormat(locale).format(n) })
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
      const res = await crop({ source, name: file.name })
      if (!res) return
      setBusy('upload')
      onChanged(await api.uploadArtistImage(artist.id, await dataBlob(res)))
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
      <PickDialog
        open={!!picking}
        label={t('library.artists.tools.pickDialogLabel')}
        title={t('library.artists.tools.pickTitle', { name: artist.name })}
        subtitle={t('library.artists.tools.pickSubtitle')}
        onClose={() => setPicking(null)}
      >
        {picking?.map((c) => (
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
      </PickDialog>
    </div>
  )
}
