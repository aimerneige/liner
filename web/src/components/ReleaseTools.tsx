import { Check, Download, ExternalLink, FolderOpen, HardDriveDownload, Images, RefreshCw, Search, Square, Unlink } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, scanUrl, sized, type Asset, type AlbumDetail, type Original, type Release, type ReleaseImage } from '../api/client'
import { serverErrorMessage, useT } from '../i18n'
import { filledTargets, guessTarget, onlyDigital, scanTargets, vgmdbUrl, type ScanTarget } from '../lib/release'
import { usePartNames } from '../lib/originals'
import { tellsMore } from '../lib/releaseDate'
import { allTitles } from '../lib/songTitles'
import { UNKNOWN_LANG } from '../lyrics/langs'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import { toast, useUI } from '../store/ui'
import { useScanArchive } from '../lib/useScanArchive'
import { ErrorDetail } from './ErrorDetail'
import { FanartPicker } from './FanartPicker'
import { PickDialog } from './PickDialog'
import { useReleasePicker } from './ReleasePicker'

/** Cuts a scan for a part of the album; false when that was cancelled or failed. */
export type ImportScan = (target: ScanTarget, scan: Original) => Promise<boolean>

/** values corrected in Liner; an empty one means the file's own */
export interface MetaPatch {
  title?: string
  artist?: string
  year?: string
  releaseDate?: string
  /** only released online */
  digital?: boolean
}

interface Props {
  album: AlbumDetail
  onChanged: () => Promise<void>
  /** `lang` is the language of the titles */
  onApply: (meta: MetaPatch, titles: Record<string, string>, lang: string) => Promise<void>
  onFanart: (asset: Asset) => Promise<void>
  onImport: ImportScan
}

/** The album's release in MusicBrainz: finding it, and taking over its details and scans. */
export function ReleaseTools({ album, onChanged, onApply, onImport, onFanart }: Props) {
  const t = useT()
  const [release, setRelease] = useState<Release | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'refetch' | 'save' | null>(null)
  /** how often the release was fetched anew: its scans are then listed again */
  const [fetches, setFetches] = useState(0)

  useEffect(() => {
    if (!album.releaseId) {
      setRelease(null)
      return
    }
    const ctl = new AbortController()
    api.release(album.id, ctl.signal).then(setRelease, (e) => {
      if (ctl.signal.aborted) return
      setError((e as Error).message)
      setRelease(null)
    })
    return () => ctl.abort()
    // a newly picked release arrives with the answer to picking it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [album.id])

  const run = async (key: NonNullable<typeof busy>, f: () => Promise<void>) => {
    setBusy(key)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const refetch = () =>
    run('refetch', async () => {
      setRelease(await api.release(album.id, undefined, 1))
      setFetches((n) => n + 1)
      toast(t('common.actions.refetched'), 'success')
    })
  const linked = async (r: Release | null) => {
    setRelease(r)
    setError('')
    await onChanged()
  }
  const picker = useReleasePicker((_, r) => linked(r))
  const unlink = () => run('save', async () => linked(await api.saveRelease(album.id, '')))
  const working = !!busy || picker.busy

  return (
    <div className="rel">
      {release === undefined ? (
        <span className="spinner" />
      ) : release ? (
        <>
          <ReleaseHead release={release}>
            <button type="button" className="btn ghost sm" disabled={working} onClick={() => void refetch()}>
              {busy === 'refetch' ? <span className="spinner" /> : <RefreshCw size={14} />} {t('common.actions.refetch')}
            </button>
            <button type="button" className="btn ghost sm" disabled={working} onClick={() => void picker.find(album)}>
              {picker.searching ? <span className="spinner" /> : <Search size={14} />} {t('packaging.release.change')}
            </button>
            <button type="button" className="btn ghost sm" disabled={working} onClick={() => void unlink()}>
              <Unlink size={14} /> {t('packaging.release.unlink')}
            </button>
          </ReleaseHead>
          <Details key={'d' + release.id} album={album} release={release} onApply={onApply} />
          {release.groupId && <FanartPicker key={release.groupId} album={album} group={release.groupId} onSaved={onFanart} />}
          <Scans key={'s' + release.id + fetches} album={album} release={release} onImport={onImport} />
        </>
      ) : (
        <>
          {error && <p className="rel-error">{error}</p>}
          <p className="faint ed-hint">{t('packaging.release.intro')}</p>
          <button type="button" className="btn sm" disabled={working} onClick={() => void picker.find(album)}>
            {picker.searching ? <span className="spinner" /> : <Search size={14} />} {t('packaging.release.find')}
          </button>
        </>
      )}
      {picker.dialog}
    </div>
  )
}

/** catalogue number, label and so on, as one line */
export const releaseFacts = (r: Release) =>
  [r.catalogNo.join(', '), r.labels.join(', '), r.date, r.country, [...new Set(r.media.map((m) => m.format).filter(Boolean))].join(' + '), r.barcode].filter(Boolean).join(' · ')

function ReleaseHead({ release, children }: { release: Release; children: React.ReactNode }) {
  const t = useT()
  return (
    <div className="rel-head">
      <div className="rel-text">
        <b>{release.title}</b>
        <span>{release.artist}</span>
        <span className="faint">{releaseFacts(release)}</span>
      </div>
      <div className="rel-actions">
        <a className="btn ghost sm" href={`https://musicbrainz.org/release/${release.id}`} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> MusicBrainz
        </a>
        {release.discogs ? (
          <a className="btn ghost sm" href={release.discogs} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Discogs</a>
        ) : (release.barcode || release.catalogNo.length > 0) && (
          <a className="btn ghost sm" href={`https://www.discogs.com/search/?type=release&q=${encodeURIComponent(release.barcode || release.catalogNo[0])}`} target="_blank" rel="noreferrer">
            <Search size={14} /> {t('common.actions.search')} Discogs
          </a>
        )}
        {children}
      </div>
    </div>
  )
}

/** What the release calls things otherwise than the album does; only what is ticked is taken over. */
function Details({ album, release, onApply }: { album: AlbumDetail; release: Release; onApply: Props['onApply'] }) {
  const t = useT()
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const digital = !album.digital && onlyDigital(release)
  const fields = (
    [
      ['title', t('packaging.editor.meta.albumTitle'), album.name, release.title],
      ['artist', t('packaging.editor.meta.artist'), album.artist, release.artist],
      ['year', t('packaging.editor.meta.year'), String(album.year || ''), String(release.firstYear || '')],
      ['releaseDate', t('packaging.editor.meta.releaseDate'), album.releaseDate ?? '', release.date],
    ] as const
  ).filter(([key, , mine, theirs]) => (key === 'releaseDate' ? tellsMore(album, theirs) : theirs && theirs !== mine))
  const songs = album.discs.flatMap((d) => d.tracks).filter((s) => release.songs[s.id]?.title && !allTitles(s).includes(release.songs[s.id].title))
  if (!fields.length && !songs.length && !digital) return null

  const apply = async () => {
    setBusy(true)
    try {
      const meta: MetaPatch = {}
      for (const [key, , , theirs] of fields) if (on[key]) meta[key] = theirs
      if (on.digital) meta.digital = true
      const titles = on.songs ? Object.fromEntries(songs.map((s) => [s.id, release.songs[s.id].title])) : {}
      await onApply(meta, titles, release.lang || UNKNOWN_LANG)
      setOn({})
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const keys = [...fields.map(([key]) => key), ...(digital ? ['digital'] : []), ...(songs.length ? ['songs'] : [])]
  const all = keys.every((key) => on[key])
  const box = (key: string) => <input type="checkbox" checked={!!on[key]} disabled={busy} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} />

  return (
    <div className="rel-part">
      <div className="section-title">{t('packaging.release.details')}</div>
      <p className="faint ed-hint">{t('packaging.release.detailsHint')}</p>
      {keys.length > 1 && (
        <label className="ed-check rel-all">
          <input type="checkbox" checked={all} disabled={busy} onChange={() => setOn(all ? {} : Object.fromEntries(keys.map((key) => [key, true])))} />
          <span>{t('tags.selectAll')}</span>
        </label>
      )}
      {fields.map(([key, label, mine, theirs]) => (
        <label key={key} className="ed-check rel-diff">
          {box(key)}
          <span>
            {label}
            <small>
              {mine && <span className="faint">{mine} → </span>}
              {theirs}
            </small>
          </span>
        </label>
      ))}
      {digital && (
        <label className="ed-check rel-diff">
          {box('digital')}
          <span>
            {t('library.digital')}
            <small>{t('packaging.editor.meta.digitalHint')}</small>
          </span>
        </label>
      )}
      {songs.length > 0 && (
        <>
          <label className="ed-check rel-diff">
            {box('songs')}
            <span>{t('packaging.release.songTitles', { count: songs.length })}</span>
          </label>
          <ol className="rel-songs">
            {songs.map((s) => (
              <li key={s.id}>
                <span className="faint">{s.title}</span> → {release.songs[s.id].title}
              </li>
            ))}
          </ol>
        </>
      )}
      <button type="button" className="btn sm" disabled={busy || !Object.values(on).some(Boolean)} onClick={() => void apply()}>
        {busy ? <span className="spinner" /> : <Check size={14} />} {t('packaging.release.apply')}
      </button>
    </div>
  )
}

/** The release's scans. Those downloaded are originals of the album. None are fetched, nor even listed, before somebody asks for them. */
function Scans({ album, release, onImport }: { album: AlbumDetail; release: Release; onImport: ImportScan }) {
  const t = useT()
  const [images, setImages] = useState<ReleaseImage[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error>()
  const archiveOn = useUI((s) => !!s.me?.scanArchive)

  // after a download or an import: the same list, with the originals as they are now
  const update = async () => {
    try {
      setImages(await api.releaseScans(album.id))
    } catch {
      // the pictures are saved; the list shows it next time
    }
  }
  const load = async (refetch?: 1) => {
    setBusy(true)
    setError(undefined)
    try {
      setImages(await api.releaseScans(album.id, refetch))
      if (refetch) toast(t('common.actions.refetched'), 'success')
    } catch (e) {
      setError(e as Error)
    } finally {
      setBusy(false)
    }
  }

  const again = (
    <>
      {error && <ScanError error={error} />}
      <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void load(1)}>
        {busy ? <span className="spinner" /> : <RefreshCw size={14} />} {t('common.actions.refetch')}
      </button>
    </>
  )

  return (
    <div className="rel-part">
      <div className="section-title">{t('packaging.release.scans')}</div>
      {!images ? (
        <>
          {error ? <ScanError error={error} /> : <p className="faint ed-hint">{t('packaging.release.scansIdle')}</p>}
          <button type="button" className="btn sm" disabled={busy} onClick={() => void load()}>
            {busy ? <span className="spinner" /> : <Images size={14} />} {t('packaging.release.scansLoad')}
          </button>
        </>
      ) : images.length === 0 ? (
        <>
          <p className="faint ed-hint">{t('packaging.release.scansNone')}</p>
          {again}
        </>
      ) : (
        <>
          <ScanPicker album={album} release={release} images={images} onImport={onImport} onChanged={update} />
          {again}
          <Link className="btn ghost sm" to={`/album/${encodeURIComponent(album.id)}/prints`}>
            <FolderOpen size={14} /> {t('packaging.prints.title')}
          </Link>
          {archiveOn && <KeepScans album={album} images={images} onKept={() => void update()} />}
        </>
      )}
      <p className="faint ed-hint rel-vgmdb">
        {t('packaging.release.vgmdbHint')}{' '}
        <a href={vgmdbUrl(release)} target="_blank" rel="noreferrer">
          {t('packaging.release.vgmdb')} <ExternalLink size={12} />
        </a>
      </p>
    </div>
  )
}

/** What could not be fetched, in short; what the server said about it on request. */
function ScanError({ error }: { error: Error }) {
  return (
    <div>
      <p className="rel-error" role="alert">{error.message}</p>
      <ErrorDetail text={error instanceof ApiError ? error.detail : undefined} />
    </div>
  )
}

/** Downloads all of the release's scans, when an editor asks. */
function KeepScans({ album, images, onKept }: { album: AlbumDetail; images: ReleaseImage[]; onKept: () => void }) {
  const t = useT()
  const [starting, setStarting] = useState(false)
  const { status, setJob } = useScanArchive(true, (job) => {
    if (job.scope === 'album' && job.albumId === album.id) onKept()
  })
  const job = status?.job
  const mine = job?.scope === 'album' && job.albumId === album.id
  const otherRunning = !!job?.running && !mine
  const allKept = images.every((im) => im.original)
  const run = async (action: () => Promise<typeof job>) => {
    setStarting(true)
    try {
      setJob((await action()) ?? null)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setStarting(false)
    }
  }
  return (
    <div className="rel-keep">
      {mine && job.running ? (
        <>
          <span className="faint" role="status">
            <span className="spinner" /> {t('packaging.release.keeping', { count: job.saved })}
          </span>
          <button type="button" className="btn ghost sm" disabled={starting} onClick={() => void run(api.stopScanArchive)}>
            <Square size={13} /> {t('packaging.release.keepStop')}
          </button>
        </>
      ) : (
        <button type="button" className="btn sm" disabled={starting || otherRunning} onClick={() => void run(() => api.archiveAlbumScans(album.id))}>
          {starting ? <span className="spinner" /> : <HardDriveDownload size={14} />} {t(allKept ? 'packaging.release.keepAgain' : 'packaging.release.keep')}
        </button>
      )}
      <p className="faint ed-hint">
        {otherRunning
          ? t('packaging.release.keepBusy')
          : mine && !job.running
            ? [
                t('packaging.release.keepResult', { saved: job.saved, failed: job.failed }),
                serverErrorMessage(job.error),
              ].filter(Boolean).join(' ')
            : t('packaging.release.keepHint')}
      </p>
      {mine && !job.running && <ErrorDetail text={job.lastFailure} />}
    </div>
  )
}

/** The scans as thumbnails: clicking one makes it an original of the album, then asks which part it is of. */
function ScanPicker({ album, release, images, onImport, onChanged }: {
  album: AlbumDetail
  release: Release
  images: ReleaseImage[]
  onImport: ImportScan
  /** a scan was downloaded or used */
  onChanged: () => Promise<void>
}) {
  const t = useT()
  const plastic = useMemo(() => caseArt(packAlbum(album)).hasPlasticShell, [album])
  const discs = album.discs.map((d) => d.no)
  const filled = filledTargets(album)
  const [loading, setLoading] = useState<string>()
  const [opened, setOpened] = useState<{ image: ReleaseImage; original: Original }>()
  const [importing, setImporting] = useState<ScanTarget>()
  const [error, setError] = useState<Error>()
  /** the scan clicked last */
  const wanted = useRef<string>(undefined)
  useEffect(() => () => void (wanted.current = undefined), [])

  const { target: label, use } = usePartNames(album)
  const caption = (im: ReleaseImage) => [im.types.join(', '), im.comment].filter(Boolean).join(' · ')
  const options = scanTargets(plastic, discs)
  const suggested = opened && guessTarget(images, opened.image, { plastic, discs })

  // when another scan is clicked meanwhile, this one is still saved but not asked about
  const open = async (image: ReleaseImage) => {
    wanted.current = image.file
    setError(undefined)
    if (image.original) {
      setLoading(undefined)
      setOpened({ image, original: image.original })
      return
    }
    setLoading(image.file)
    try {
      const original = await api.downloadScan(album.id, image.file)
      if (wanted.current === image.file) setOpened({ image, original })
      await onChanged()
    } catch (e) {
      setError(e as Error)
    } finally {
      setLoading((file) => (file === image.file ? undefined : file))
    }
  }

  // the question stays open behind the cutter: cancelling there leads back to it
  const place = async (target: ScanTarget) => {
    setImporting(target)
    try {
      if (!(await onImport(target, opened!.original))) return
      setOpened(undefined)
      await onChanged()
      toast(t('packaging.release.imported', { part: label(target) }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setImporting(undefined)
    }
  }

  return (
    <>
      <p className="faint ed-hint">{t('packaging.release.scansHint')}</p>
      <div className="rel-scans">
        {images.map((im) => (
          <button key={im.file} type="button" className="rel-scan" disabled={!!importing} onClick={() => void open(im)}>
            <span className="rel-thumb">
              <img src={im.original ? sized(im.original.url, 256) : scanUrl(release.id, im.thumb)} alt="" loading="lazy" />
              {im.original && (
                <span className="rel-kept" title={t('packaging.release.kept')}>
                  <Download size={12} aria-label={t('packaging.release.kept')} />
                </span>
              )}
              {loading === im.file && (
                <span className="rel-loading" role="status">
                  <span className="spinner" /> {t('packaging.release.downloading')}
                </span>
              )}
            </span>
            <span className="faint">{caption(im) || t('packaging.release.scans')}</span>
            {!!im.original?.uses.length && (
              <span className="rel-done">
                <Check size={13} /> {[...new Set(im.original.uses.map(use))].join(', ')}
              </span>
            )}
          </button>
        ))}
      </div>
      {error && <ScanError error={error} />}
      <PickDialog
        open={!!opened}
        label={t('packaging.release.place')}
        title={t('packaging.release.place')}
        subtitle={(opened && caption(opened.image)) || t('packaging.release.scans')}
        onClose={() => setOpened(undefined)}
        head={
          opened && (
            <a className="rel-full" href={opened.original.url} target="_blank" rel="noreferrer">
              <img src={sized(opened.original.url, 1024)} alt={caption(opened.image)} />
            </a>
          )
        }
      >
        {options.map((target) => (
          <button
            key={target}
            type="button"
            className={'btn rel-target' + (target === suggested ? ' primary' : '')}
            data-target={target}
            disabled={!!importing}
            onClick={() => void place(target)}
          >
            <span>
              {importing === target && <span className="spinner" />} {label(target)}
            </span>
            {(target === suggested || filled.has(target)) && (
              <small>
                {[target === suggested && t('packaging.release.suggested'), filled.has(target) && t('packaging.release.filled')].filter(Boolean).join(' · ')}
              </small>
            )}
          </button>
        ))}
      </PickDialog>
    </>
  )
}
