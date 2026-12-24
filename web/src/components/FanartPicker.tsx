import { Images, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { api, type AlbumDetail, type ArtistDetail, type ArtistMatch, type Asset, type FanartImage } from '../api/client'
import { useT } from '../i18n'
import { toast, useUI } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import { PickDialog } from './PickDialog'
import { Select } from './Select'

type Props =
  | { album: AlbumDetail; group: string; detail?: never; onSaved: (asset: Asset) => Promise<void> }
  | { detail: ArtistDetail; album?: never; onSaved: () => Promise<void> }

export function FanartPicker(props: Props) {
  const { album, detail } = props
  const enabled = useUI((s) => s.me?.fanart)
  const t = useT()
  const owner = album ?? detail.artist
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState(owner.name)
  const [artists, setArtists] = useState<ArtistMatch[]>([])
  const [artist, setArtist] = useState<ArtistMatch>()
  const [images, setImages] = useState<FanartImage[]>([])
  const [selected, setSelected] = useState<FanartImage>()
  const [disc, setDisc] = useState(1)
  const path = album ? 'album/' + props.group : 'artist/' + (artist?.id ?? '')
  const imagePath = (im: FanartImage) => path + '/' + im.kind + '/' + im.id
  const thumb = (im: FanartImage) => '/api/fanart/' + imagePath(im)
  const labels = {
    artist: t('common.fanart.portrait'),
    background: t('common.fanart.background'),
    logo: 'Logo',
    disc: t('packaging.editor.art.slotDisc'),
    cover: t('packaging.sheets.names.cover'),
  }
  const label = (im: FanartImage) => im.kind === 'disc' && im.disc ? t('packaging.editor.art.slotDiscNo', { no: im.disc }) : labels[im.kind]
  const occupied = selected && (album
    ? album.assets.some((a) => a.kind === selected.kind && (a.kind !== 'disc' || a.discNo === disc))
    : selected.kind === 'artist' ? detail.artist.imageSource : (selected.kind === 'logo' || selected.kind === 'background') && detail.artwork?.[selected.kind])
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const lookup = (match?: ArtistMatch, refetch?: 1) => run(async () => {
    setSelected(undefined)
    if (album || match) {
      setImages(await api.fanartImages(album ? path : 'artist/' + match!.id, refetch))
    } else {
      setArtists(await api.fanartArtists(query.trim(), refetch))
    }
    setArtist(match)
    setOpen(true)
  })
  const save = (im: FanartImage) => run(async () => {
    const asset = await api.importFanart(imagePath(im), owner.id, im.kind === 'disc' ? disc : undefined)
    setOpen(false)
    await props.onSaved(asset)
    toast(t('common.actions.saved'), 'success')
  })
  const visuals = (['logo', 'background'] as const).filter((k) => detail?.artwork?.[k])
  if (!enabled && !visuals.length) return null
  return (
    <div className={album ? 'rel-part' : 'artist-tools'}>
      {enabled && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void lookup()}>
        {busy && !open ? <span className="spinner" /> : <Images size={15} />} Fanart.tv
        {album && ' · ' + labels.disc + ' / ' + labels.cover}
      </button>}
      {visuals.map((k) => (
        <button type="button" className="btn ghost sm" key={k} disabled={busy} onClick={() => void run(async () => {
          if (!await confirmDialog(t('library.photos.removeConfirm'), { title: labels[k], danger: true })) return
          await api.deleteAsset(detail!.artwork![k]!.id)
          if (props.detail) await props.onSaved()
        })}><Trash2 size={14} /> {t('common.actions.remove')} · {labels[k]}</button>
      ))}
      <PickDialog open={open} square label="Fanart.tv" title={'Fanart.tv · ' + (artist?.name ?? owner.name)}
        subtitle={album ? t('common.fanart.editions') : artist ? [artist.country, artist.disambiguation].filter(Boolean).join(' · ') : t('common.fanart.choose')}
        onClose={() => { if (!busy) setOpen(false) }} busy={busy} refetching={busy}
        onRefetch={selected || (!album && !artist && !query.trim()) ? undefined : () => void lookup(artist, 1)}
        head={detail && !artist && <form noValidate className="pick-search" onSubmit={(e) => { e.preventDefault(); void lookup() }}>
          <input className="input" aria-label={t('common.actions.search')} value={query} maxLength={150} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn" disabled={busy || !query.trim()}><Search size={15} /> MusicBrainz</button>
        </form>}>
        {(artist || selected) && <div className="pick-section">
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => selected ? setSelected(undefined) : setArtist(undefined)}>← {t('common.actions.back')}</button>
        </div>}
        {selected ? (
          <div className="fanart-preview">
            <img src={thumb(selected)} alt={label(selected)} />
            <b>{label(selected)}</b>
            {selected.copyright_link?.startsWith('https://') ? (
              <a href={selected.copyright_link} target="_blank" rel="noreferrer">© {selected.copyright || 'Fanart.tv'} ↗</a>
            ) : selected.copyright && <small>© {selected.copyright}</small>}
            {selected.kind === 'disc' && album && <div className="fanart-disc">{t('packaging.release.place')}{' '}
              <Select aria-label={t('packaging.release.place')} value={String(disc)} onChange={(v) => setDisc(Number(v))} disabled={busy}
                options={album.discs.map(({ no }) => ({ value: String(no), label: t('packaging.editor.art.slotDiscNo', { no }) }))} />
            </div>}
            <button type="button" className="btn primary" disabled={busy || (selected.kind === 'disc' && !album?.discs.length)} onClick={() => void save(selected)}>
              {busy && <span className="spinner" />}{occupied ? t('common.fanart.replace') : t('common.actions.import')}
            </button>
          </div>
        ) : album || artist ? (
          images.length ? images.map((im) => (
            <button key={imagePath(im)} className="pick-item fanart-item" type="button" disabled={busy} onClick={() => {
              setDisc(album?.discs.find((d) => d.no === im.disc)?.no ?? album?.discs[0]?.no ?? 1)
              setSelected(im)
            }}>
              <img loading="lazy" src={thumb(im)} alt="" />
              <b>{label(im)}</b>
            </button>
          )) : <div className="empty pick-empty">{t('common.fanart.empty')}</div>
        ) : artists.length ? artists.map((m) => (
          <button type="button" className="rel-row" key={m.id} disabled={busy} onClick={() => void lookup(m)}>
            <span className="rel-text"><b>{m.name}</b><span className="faint">{[m.country, m.disambiguation, m.id.slice(0, 8)].filter(Boolean).join(' · ')}</span></span>
          </button>
        )) : <div className="empty pick-empty">{t('common.errors.notFound')}</div>}
      </PickDialog>
    </div>
  )
}
