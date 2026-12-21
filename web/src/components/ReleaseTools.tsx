import { Check, ExternalLink, HardDrive, HardDriveDownload, Images, RefreshCw, Search, Square, Unlink } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, scanUrl, type Asset, type AlbumDetail, type Release, type ReleaseCandidate, type ReleaseImage } from '../api/client'
import { serverErrorMessage, useT } from '../i18n'
import { filledTargets, guessTarget, onlyDigital, targetDisc, vgmdbUrl, type ScanTarget } from '../lib/release'
import { tellsMore } from '../lib/releaseDate'
import { allTitles } from '../lib/songTitles'
import { UNKNOWN_LANG } from '../lyrics/langs'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import { toast, useUI } from '../store/ui'
import { useScanArchive } from '../lib/useScanArchive'
import { FanartPicker } from './FanartPicker'
import { PickDialog } from './PickDialog'

/** Cuts a scan and saves it; false when that was cancelled or failed. */
export type ImportScan = (target: ScanTarget, file: File) => Promise<boolean>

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
  const [busy, setBusy] = useState<'search' | 'refetch' | 'save' | null>(null)
  const [found, setFound] = useState<ReleaseCandidate[] | null>(null)
  const [query, setQuery] = useState('')
  /** the text of the results shown */
  const [asked, setAsked] = useState<string>()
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

  const search = (text?: string) =>
    run('search', async () => {
      setFound(await api.releaseCandidates(album.id, text))
      setAsked(text)
    })
  const refetchFound = () =>
    run('refetch', async () => {
      const r = await api.releaseCandidates(album.id, asked, 1)
      setFound((open) => open && r) // it may have been closed meanwhile
      toast(t('common.actions.refetched'), 'success')
    })
  const refetch = () =>
    run('refetch', async () => {
      setRelease(await api.release(album.id, undefined, 1))
      setFetches((n) => n + 1)
      toast(t('common.actions.refetched'), 'success')
    })
  const save = (id: string) =>
    run('save', async () => {
      const r = await api.saveRelease(album.id, id)
      setRelease(r)
      setError('')
      setFound(null)
      await onChanged()
    })

  return (
    <div className="rel">
      {release === undefined ? (
        <span className="spinner" />
      ) : release ? (
        <>
          <ReleaseHead release={release}>
            <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => void refetch()}>
              {busy === 'refetch' && !found ? <span className="spinner" /> : <RefreshCw size={14} />} {t('common.actions.refetch')}
            </button>
            <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => void search()}>
              {busy === 'search' && !found ? <span className="spinner" /> : <Search size={14} />} {t('packaging.release.change')}
            </button>
            <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => void save('')}>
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
          <button type="button" className="btn sm" disabled={!!busy} onClick={() => void search()}>
            {busy === 'search' && !found ? <span className="spinner" /> : <Search size={14} />} {t('packaging.release.find')}
          </button>
        </>
      )}
      <PickDialog
        open={!!found}
        label={t('packaging.release.find')}
        title={t('packaging.release.pickTitle', { name: album.name })}
        subtitle={t('packaging.release.pickSubtitle')}
        onClose={() => setFound(null)}
        onRefetch={() => void refetchFound()}
        refetching={busy === 'refetch'}
        busy={!!busy}
        head={
          <form
            className="pick-search"
            onSubmit={(e) => {
              e.preventDefault()
              void search(query.trim())
            }}
          >
            <input
              className="input"
              value={query}
              maxLength={160}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('packaging.release.searchHint')}
              aria-label={t('packaging.covers.searchText')}
            />
            <button className="btn" disabled={!!busy || !query.trim()}>
              {busy === 'search' ? <span className="spinner" /> : <Search size={15} />} {t('packaging.covers.search')}
            </button>
          </form>
        }
      >
        {found?.length === 0 && <div className="empty pick-empty">{t('packaging.release.none')}</div>}
        {found?.map((c) => (
          <button key={c.id} type="button" className="rel-row" disabled={!!busy} onClick={() => void save(c.id)}>
            <span className="rel-text">
              <b>{c.title}</b>
              <span>{c.artist}</span>
              <span className="faint">
                {[c.catalogNo.join(', '), c.date, c.country, c.formats.join(' + '), t('packaging.covers.tracks', { count: c.tracks })].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="rel-side">
              {c.match && <span className={'rel-match ' + c.match}>{t(`packaging.release.match.${c.match}`)}</span>}
              {c.images > 0 && <span className="faint">{t('packaging.release.scanCount', { count: c.images })}</span>}
            </span>
          </button>
        ))}
      </PickDialog>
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
  const box = (key: string) => <input type="checkbox" checked={!!on[key]} disabled={busy} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} />

  return (
    <div className="rel-part">
      <div className="section-title">{t('packaging.release.details')}</div>
      <p className="faint ed-hint">{t('packaging.release.detailsHint')}</p>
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

/** The release's scans. None are fetched, nor even listed, before somebody asks for them. */
function Scans({ album, release, onImport }: { album: AlbumDetail; release: Release; onImport: ImportScan }) {
  const t = useT()
  const [images, setImages] = useState<ReleaseImage[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const archiveOn = useUI((s) => !!s.me?.scanArchive)

  const load = async (refetch?: 1) => {
    setBusy(true)
    setError('')
    try {
      setImages(await api.releaseScans(release.id, refetch))
      if (refetch) toast(t('common.actions.refetched'), 'success')
    } catch (e) {
      if (refetch) toast((e as Error).message, 'error')
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const again = (
    <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void load(1)}>
      {busy ? <span className="spinner" /> : <RefreshCw size={14} />} {t('common.actions.refetch')}
    </button>
  )

  return (
    <div className="rel-part">
      <div className="section-title">{t('packaging.release.scans')}</div>
      {!images ? (
        <>
          {error ? <p className="rel-error">{error}</p> : <p className="faint ed-hint">{t('packaging.release.scansIdle')}</p>}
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
          <ScanPicker album={album} release={release} images={images} onImport={onImport} showKept={archiveOn} />
          {again}
          {archiveOn && <KeepScans album={album} images={images} onKept={() => void load()} />}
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

/** Keeps all of the release's scans on the server, when an editor asks; by default none are. */
function KeepScans({ album, images, onKept }: { album: AlbumDetail; images: ReleaseImage[]; onKept: () => void }) {
  const t = useT()
  const [starting, setStarting] = useState(false)
  const { status, setJob } = useScanArchive(true, (job) => {
    if (job.scope === 'album' && job.albumId === album.id) onKept()
  })
  const job = status?.job
  const mine = job?.scope === 'album' && job.albumId === album.id
  const otherRunning = !!job?.running && !mine
  const allKept = images.every((im) => im.kept)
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
    </div>
  )
}

/** The scans as thumbnails: clicking one downloads the whole picture, then asks which part it is of. */
function ScanPicker({ album, release, images, onImport, showKept }: {
  album: AlbumDetail
  release: Release
  images: ReleaseImage[]
  onImport: ImportScan
  showKept?: boolean
}) {
  const t = useT()
  const plastic = useMemo(() => caseArt(packAlbum(album)).hasPlasticShell, [album])
  const discs = album.discs.map((d) => d.no)
  const filled = filledTargets(album)
  const [loading, setLoading] = useState<string>()
  const [opened, setOpened] = useState<{ image: ReleaseImage; data: Blob; url: string }>()
  const [importing, setImporting] = useState<ScanTarget>()
  /** where each scan went, by file */
  const [done, setDone] = useState<Record<string, ScanTarget>>({})
  const download = useRef<AbortController>(undefined)
  useEffect(() => () => download.current?.abort(), [])
  useEffect(() => () => void (opened && URL.revokeObjectURL(opened.url)), [opened])

  const label = (target: ScanTarget) => {
    const no = targetDisc(target)
    if (no !== undefined) return discs.length > 1 ? t('packaging.editor.art.slotDiscNo', { no }) : t('packaging.editor.art.slotDisc')
    return t(`packaging.sheets.names.${target as Exclude<ScanTarget, `disc:${number}`>}`)
  }
  const caption = (im: ReleaseImage) => [im.types.join(', '), im.comment].filter(Boolean).join(' · ')
  const options: ScanTarget[] = [
    'cover',
    ...(plastic ? (['booklet', 'inlay', 'inlayInside'] as const) : (['jacket', 'jacketInside'] as const)),
    'page',
    ...discs.map((no) => `disc:${no}` as const),
    'obi',
    'slipcase',
  ]
  const suggested = opened && guessTarget(images, opened.image, { plastic, discs })

  // another scan clicked meanwhile takes the place of the one being downloaded
  const open = async (image: ReleaseImage) => {
    download.current?.abort()
    const ctl = (download.current = new AbortController())
    setLoading(image.file)
    try {
      const res = await fetch(scanUrl(release.id, image.file), { signal: ctl.signal })
      if (!res.ok) throw new Error(t('common.errors.scansFailed'))
      const data = await res.blob()
      setOpened({ image, data, url: URL.createObjectURL(data) })
    } catch (e) {
      if (!ctl.signal.aborted) toast((e as Error).message, 'error')
    } finally {
      if (!ctl.signal.aborted) setLoading(undefined)
    }
  }

  // the question stays open behind the cutter: cancelling there leads back to it
  const place = async (target: ScanTarget) => {
    const { image, data } = opened!
    setImporting(target)
    try {
      const file = new File([data], `${caption(image) || t('packaging.release.scans')} · ${label(target)}`, { type: data.type })
      if (!(await onImport(target, file))) return
      setDone((d) => ({ ...d, [image.file]: target }))
      setOpened(undefined)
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
              <img src={scanUrl(release.id, im.thumb)} alt="" loading="lazy" />
              {showKept && im.kept && (
                <span className="rel-kept" title={t('packaging.release.kept')}>
                  <HardDrive size={12} aria-label={t('packaging.release.kept')} />
                </span>
              )}
              {loading === im.file && (
                <span className="rel-loading" role="status">
                  <span className="spinner" /> {t('packaging.release.downloading')}
                </span>
              )}
            </span>
            <span className="faint">{caption(im) || t('packaging.release.scans')}</span>
            {done[im.file] && (
              <span className="rel-done">
                <Check size={13} /> {label(done[im.file])}
              </span>
            )}
          </button>
        ))}
      </div>
      <PickDialog
        open={!!opened}
        label={t('packaging.release.place')}
        title={t('packaging.release.place')}
        subtitle={(opened && caption(opened.image)) || t('packaging.release.scans')}
        onClose={() => setOpened(undefined)}
        head={
          opened && (
            <a className="rel-full" href={scanUrl(release.id, opened.image.file)} target="_blank" rel="noreferrer">
              <img src={opened.url} alt={caption(opened.image)} />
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
