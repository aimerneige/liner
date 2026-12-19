import { Check, Download, ExternalLink, Images, RefreshCw, Search, Unlink } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, scanUrl, type AlbumDetail, type Release, type ReleaseCandidate, type ReleaseImage } from '../api/client'
import { useT } from '../i18n'
import { filledTargets, guessTargets, onlyDigital, targetDisc, vgmdbUrl, type ScanTarget } from '../lib/release'
import { tellsMore } from '../lib/releaseDate'
import { allTitles } from '../lib/songTitles'
import { UNKNOWN_LANG } from '../lyrics/langs'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import { Select } from './Select'

/** position of a picture in a series that is cut one after the other */
export interface Batch {
  current: number
  total: number
  /** the dialog was closed rather than the picture skipped: cut no more */
  onStop: () => void
}

/** Cuts a scan and saves it; false when it was skipped. */
export type ImportScan = (target: ScanTarget, file: File, batch: Batch) => Promise<boolean>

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
  onImport: ImportScan
}

/** The album's release in MusicBrainz: finding it, and taking over its details and scans. */
export function ReleaseTools({ album, onChanged, onApply, onImport }: Props) {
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
  const [lists, setLists] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = async (refetch?: 1) => {
    setBusy(true)
    setError('')
    try {
      setImages(await api.releaseScans(release.id, refetch))
      setLists((n) => n + 1)
      if (refetch) toast(t('common.actions.refetched'), 'success')
    } catch (e) {
      if (refetch) toast((e as Error).message, 'error')
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const again = (importing: boolean) => (
    <button type="button" className="btn ghost sm" disabled={busy || importing} onClick={() => void load(1)}>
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
          {again(false)}
        </>
      ) : (
        <ScanPicker key={lists} album={album} release={release} images={images} onImport={onImport} again={again} />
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

/** Says what each scan is for and imports the chosen ones. */
function ScanPicker({
  album,
  release,
  images,
  onImport,
  again,
}: {
  album: AlbumDetail
  release: Release
  images: ReleaseImage[]
  onImport: ImportScan
  /** the button that lists the scans anew */
  again: (importing: boolean) => React.ReactNode
}) {
  const t = useT()
  const plastic = useMemo(() => caseArt(packAlbum(album)).hasPlasticShell, [album])
  const discs = album.discs.map((d) => d.no)
  // the guess is made once: importing fills parts, which must not change it
  const [targets, setTargets] = useState(() => guessTargets(images, { plastic, discs, filled: filledTargets(album) }))
  const [progress, setProgress] = useState<{ current: number; total: number }>()
  const chosen = targets.flatMap((target, i) => (target ? [{ target, i }] : []))

  const label = (target: ScanTarget) => {
    const no = targetDisc(target)
    if (no !== undefined) return discs.length > 1 ? t('packaging.editor.art.slotDiscNo', { no }) : t('packaging.editor.art.slotDisc')
    return t(`packaging.sheets.names.${target as Exclude<ScanTarget, `disc:${number}`>}`)
  }
  const options: ScanTarget[] = [
    'cover',
    ...(plastic ? (['booklet', 'inlay', 'inlayInside'] as const) : (['jacket', 'jacketInside'] as const)),
    'page',
    ...discs.map((no) => `disc:${no}` as const),
    'obi',
    'slipcase',
  ]

  const run = async () => {
    let done = 0
    let stopped = false
    for (const [n, { target, i }] of chosen.entries()) {
      const at = { current: n + 1, total: chosen.length }
      setProgress(at)
      try {
        const res = await fetch(scanUrl(release.id, images[i].file))
        if (!res.ok) throw new Error(t('common.errors.scansFailed'))
        const data = await res.blob()
        const file = new File([data], `${images[i].types.join(', ') || t('packaging.release.scans')} · ${label(target)}`, { type: data.type })
        if (await onImport(target, file, { ...at, onStop: () => (stopped = true) })) {
          done++
          setTargets((list) => list.map((x, k) => (k === i ? undefined : x)))
        }
      } catch (e) {
        toast((e as Error).message, 'error')
      }
      if (stopped) break
    }
    setProgress(undefined)
    if (done) toast(t('packaging.release.imported', { count: done }), 'success')
  }

  return (
    <>
      <p className="faint ed-hint">{t('packaging.release.scansHint')}</p>
      <div className="rel-scans">
        {images.map((im, i) => (
          <div key={im.file} className={'rel-scan' + (targets[i] ? ' on' : '')}>
            <a href={scanUrl(release.id, im.file)} target="_blank" rel="noreferrer">
              <img src={scanUrl(release.id, im.thumb)} alt="" loading="lazy" />
            </a>
            <span className="faint">{[im.types.join(', '), im.comment].filter(Boolean).join(' · ')}</span>
            <Select<ScanTarget | ''>
              aria-label={t('packaging.release.target', { no: i + 1 })}
              value={targets[i] ?? ''}
              disabled={!!progress}
              onChange={(v) => setTargets(targets.map((x, k) => (k === i ? v || undefined : x)))}
              options={[{ value: '' as const, label: t('packaging.release.skip') }, ...options.map((value) => ({ value, label: label(value) }))]}
            />
          </div>
        ))}
      </div>
      <div className="rel-actions">
        <button type="button" className="btn sm primary" disabled={!chosen.length || !!progress} onClick={() => void run()}>
          {progress ? <span className="spinner" /> : <Download size={14} />}{' '}
          {progress ? t('packaging.cropper.batchProgress', progress) : t('packaging.release.import', { count: chosen.length })}
        </button>
        {again(!!progress)}
      </div>
    </>
  )
}
