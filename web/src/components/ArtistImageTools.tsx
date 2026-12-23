import { ImagePlus, Search, Sparkles, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, exactCopy, ApiError, sized, type Album, type ArtistCandidate, type ArtistImage, type Artist } from '../api/client'
import { useI18n } from '../i18n'
import { readArtwork } from '../packaging/readArtwork'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import { dataBlob, useCropper } from './useCropper'

interface Props {
  artist: Artist
  /** the artist's albums: their covers can stand in when no catalogue photo fits */
  albums?: Album[]
  onChanged: (img: ArtistImage | null) => void
}

/** Editors' controls for an artist's picture: upload, fetch from Deezer, pick a match or an album cover, remove. */
export function ArtistImageTools({ artist, albums = [], onChanged }: Props) {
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
      onChanged(await api.uploadArtistImage(artist.id, await dataBlob(res.picture())))
      toast(t('library.artists.tools.updated'), 'success')
    })

  // one picture per cover: joint albums can share the same one
  const covers = albums.filter((a, i) => a.coverUrl && albums.findIndex((b) => b.coverUrl === a.coverUrl) === i)

  /** open the picker with Deezer's matches and the album covers; nothing to show: say so */
  const openPicker = (found: ArtistCandidate[]) => {
    if (found.length || covers.length) setPicking(found)
    else toast(t('library.artists.tools.notFoundOnDeezer'), 'info')
  }

  /** Deezer's matches; when the lookup is off or fails, the covers alone are still worth showing */
  const lookup = async () => {
    try {
      return (await api.artistImageCandidates(artist.id)).candidates
    } catch (e) {
      if (!covers.length) throw e
      return []
    }
  }

  const candidates = () => run('pick', async () => openPicker(await lookup()))

  const refetch = () =>
    run('refetch', async () => {
      const { candidates } = await api.artistImageCandidates(artist.id, 1)
      setPicking((open) => open && candidates) // it may have been closed meanwhile
      toast(t('common.actions.refetched'), 'success')
    })

  const auto = () =>
    run('auto', async () => {
      try {
        onChanged(await api.fetchArtistImage(artist.id))
        toast(t('library.artists.tools.fetchedFromDeezer'), 'success')
      } catch (e) {
        // no confident match: let the editor choose
        if (e instanceof ApiError && e.status === 404) return openPicker(await lookup())
        throw e
      }
    })

  const pickCover = (al: Album) =>
    run('pick', async () => {
      const blob = await (// Liner's own cover at its best
      await fetch(al.coverUrl.startsWith('/api/assets/') ? exactCopy(al.coverUrl) : (sized(al.coverUrl, 1200) ?? al.coverUrl), { credentials: 'same-origin' })).blob()
      const source = await new Promise<string>((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result as string)
        r.onerror = () => reject(new Error(t('packaging.cropper.readErrors.readFailed')))
        r.readAsDataURL(blob)
      })
      setPicking(null)
      setBusy(null)
      const res = await crop({ source, name: al.name })
      if (!res) return
      setBusy('pick')
      onChanged(await api.uploadArtistImage(artist.id, await dataBlob(res.picture())))
      toast(t('library.artists.tools.usedCover', { name: al.name }), 'success')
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
          {artist.imageSource !== 'upload' ? t('library.artists.tools.removeFetched') : t('library.artists.tools.removeUploaded')}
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
        subtitle={t(picking?.length ? 'library.artists.tools.pickSubtitle' : 'library.artists.tools.pickCoverSubtitle')}
        onClose={() => setPicking(null)}
        onRefetch={() => void refetch()}
        refetching={busy === 'refetch'}
        busy={!!busy}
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
        {picking && covers.length > 0 && (
          <>
            <div className="pick-section faint">{t('library.artists.tools.fromAlbums')}</div>
            {covers.map((al) => (
              <button key={al.id} className="pick-item square" onClick={() => void pickCover(al)} disabled={!!busy}>
                <img src={sized(al.coverUrl, 256)} alt="" loading="lazy" />
                <b>{al.name}</b>
                {al.year ? <span className="faint">{al.year}</span> : null}
              </button>
            ))}
          </>
        )}
      </PickDialog>
    </div>
  )
}
