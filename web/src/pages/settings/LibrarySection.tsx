import { ArrowRight, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, ApiError, type LibraryLinks, type LinkGroup, type LinkKind, type LinkTarget, type LostAlbum, type LostSong } from '../../api/client'
import { PickDialog } from '../../components/PickDialog'
import { useI18n, useT } from '../../i18n'
import { fmtTime } from '../../lib/format'
import { toast } from '../../store/ui'
import { Group, Row } from './parts'
import { confirmDialog } from '../../components/ConfirmDialog'
import { Disclosure } from '../../components/Disclosure'

/** Lost data a target is being chosen for. */
interface Source {
  kind: LinkKind
  id: string
  name: string
}

type Choose = (from: Source, to: LinkTarget) => void
type Dismiss = (s: Source) => void

export function LibrarySection() {
  const t = useT()
  const { locale } = useI18n()
  const [links, setLinks] = useState<LibraryLinks>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [picking, setPicking] = useState<Source | null>(null)

  useEffect(() => {
    api.libraryLinks().then(setLinks, (e) => setError((e as Error).message))
  }, [])

  if (error) return <div className="empty">{error}</div>
  if (!links) return <div className="skel" style={{ height: 160 }} />

  const run = async (change: () => Promise<LibraryLinks>, done?: string) => {
    setBusy(true)
    try {
      setLinks(await change())
      setPicking(null)
      if (done) toast(done, 'success')
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'notLost' || code === 'noTarget' || code === 'self' || code === 'later' || code === 'occupied')
        toast(t(`settings.library.errors.${code}`), 'error')
      else if (code === 'busy') toast(t('settings.library.busy'), 'info')
      else toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const check = async () => {
    setChecking(true)
    await run(api.checkLibrary)
    setChecking(false)
  }
  const choose: Choose = async (from, to) => {
    if (to.occupied && !(await confirmDialog(t('settings.library.replaceConfirm', { name: to.name })))) return
    void run(() => api.link({ kind: from.kind, from: from.id, to: to.id, replace: to.occupied }), t('settings.library.linked'))
  }
  const dismiss: Dismiss = (s) => void run(() => api.dismissLost({ kind: s.kind, id: s.id }), t('settings.library.deletedDone'))

  const { status, lost, history } = links
  const open = (a: { candidates: LinkTarget[]; songs?: LostSong[] }) => a.candidates.length > 0 || !!a.songs?.some((s) => s.candidates.length)
  const rows = (show: boolean) => [
    ...lost.albums.filter((a) => open(a) === show).map((a) => <AlbumRow key={a.id} album={a} busy={busy} choose={choose} search={setPicking} dismiss={dismiss} />),
    ...lost.artists
      .filter((a) => open(a) === show)
      .map((a) => {
        const source: Source = { kind: 'artist', id: a.id, name: a.name || t('settings.library.unknownArtist') }
        return (
          <div className="set-lost" key={a.id}>
            <div className="set-lost-head">
              <b>{source.name}</b>
              <span className="chip">{t('settings.library.preview.artists')}</span>
            </div>
            <Targets source={source} targets={a.candidates} busy={busy} choose={choose} search={setPicking} dismiss={dismiss} />
          </div>
        )
      }),
  ]
  const review = rows(true)
  const missing = rows(false)

  return (
    <>
      <Group>
        <Row
          label={status.syncedAt ? t('settings.library.syncedAt', { time: new Date(status.syncedAt).toLocaleString(locale) }) : t('settings.library.neverSynced')}
          hint={
            <>
              {status.problem && <span className="set-error">{t('settings.library.problem', { error: status.problem })}</span>}
              {!review.length && !missing.length && !!status.syncedAt && t('settings.library.allGood')}
            </>
          }
        >
          <button className="btn" disabled={busy} onClick={() => void check()}>
            {checking ? <span className="spinner" /> : <RefreshCw size={15} />} {checking ? t('settings.library.checking') : t('settings.library.check')}
          </button>
        </Row>
      </Group>
      {review.length > 0 && <Group title={t('settings.library.review')}>{review}</Group>}
      {missing.length > 0 && (
        <Disclosure className="set-group set-missing" summary={t('settings.library.missing', { count: missing.length })}>
          <p className="set-note">{t('settings.library.missingHint')}</p>
          <div className="set-card">{missing}</div>
        </Disclosure>
      )}
      {history.length > 0 && (
        <Group title={t('settings.library.history')}>
          {history.map((g) => (
            <HistoryRow key={g.id} group={g} busy={busy} undo={() => void run(() => api.unlink(g.id), t('settings.library.undoDone'))} />
          ))}
        </Group>
      )}
      <p className="set-note">{t('settings.library.intro')}</p>
      <TargetPicker source={picking} busy={busy} choose={choose} onClose={() => setPicking(null)} />
    </>
  )
}

function AlbumRow({ album: a, busy, choose, search, dismiss }: { album: LostAlbum; busy: boolean; choose: Choose; search: (s: Source) => void; dismiss: Dismiss }) {
  const t = useT()
  const source: Source = { kind: 'album', id: a.id, name: a.name || t('settings.library.unknownAlbum') }
  return (
    <div className="set-lost">
      <div className="set-lost-head">
        <b>{source.name}</b>
        <span className="faint">{[a.artist, a.year].filter(Boolean).join(' · ')}</span>
        {a.data.details && a.gone && <span className="chip">{t('settings.library.data.details')}</span>}
        {!!a.data.images && a.gone && <span className="chip">{t('settings.library.data.images', { count: a.data.images })}</span>}
        {!!a.data.pages && a.gone && <span className="chip">{t('settings.library.data.pages', { count: a.data.pages })}</span>}
      </div>
      {a.gone && !!a.name && (
        <>
          <small>{a.candidates.length ? t('settings.library.albumGone') : t('settings.library.albumGoneNoHint')}</small>
          <Targets source={source} targets={a.candidates} busy={busy} choose={choose} search={search} dismiss={dismiss} />
        </>
      )}
      {a.gone && !a.name && (a.data.details || a.data.images || a.data.pages) && (
        <Targets source={source} targets={a.candidates} busy={busy} choose={choose} search={search} dismiss={dismiss} />
      )}
      {a.songs.length > 0 && (
        // an album that is gone comes first: linking it usually settles its songs
        <Disclosure defaultOpen={!a.gone || !a.name} summary={t('settings.library.songsLost', { count: a.songs.length })}>
          {a.songs.map((s) => (
            <SongRow key={s.id} song={s} busy={busy} choose={choose} search={search} dismiss={dismiss} />
          ))}
        </Disclosure>
      )}
    </div>
  )
}

function SongRow({ song: s, busy, choose, search, dismiss }: { song: LostSong; busy: boolean; choose: Choose; search: (s: Source) => void; dismiss: Dismiss }) {
  const t = useT()
  const source: Source = { kind: 'song', id: s.id, name: s.name || t('settings.library.unknownSong') }
  const data = (['lyrics', 'title', 'kind', 'accompaniment', 'booklet'] as const).filter((k) => s.data[k])
  return (
    <div className="set-lost-song">
      <div className="set-lost-head">
        <span>
          {s.track > 0 && <span className="faint">{`${s.disc}-${String(s.track).padStart(2, '0')} `}</span>}
          {source.name}
        </span>
        {s.duration > 0 && <span className="faint">{fmtTime(s.duration)}</span>}
        {data.map((k) => (
          <span className="chip" key={k}>
            {t(`settings.library.data.${k}`)}
          </span>
        ))}
      </div>
      <Targets source={source} targets={s.candidates} busy={busy} choose={choose} search={search} dismiss={dismiss} />
    </div>
  )
}

function Targets({
  source,
  targets,
  busy,
  choose,
  search,
  dismiss,
}: {
  source: Source
  targets: LinkTarget[]
  busy: boolean
  choose: Choose
  search: (s: Source) => void
  dismiss: Dismiss
}) {
  const t = useT()
  return (
    <div className="set-targets">
      {targets.map((c) => (
        <div className="set-target" key={c.id}>
          <TargetText kind={source.kind} target={c} />
          <button className="btn sm" disabled={busy} onClick={() => choose(source, c)}>
            {t('settings.library.link')}
          </button>
        </div>
      ))}
      <div className="set-target-more">
        <button className="set-link" disabled={busy} onClick={() => search(source)}>
          {t('settings.library.other')}
        </button>
        <button className="btn ghost sm" disabled={busy} title={t('settings.library.deletedHint')} onClick={() => dismiss(source)}>
          <Trash2 size={14} /> {t('settings.library.deleted')}
        </button>
      </div>
    </div>
  )
}

function TargetText({ kind, target: c }: { kind: LinkKind; target: LinkTarget }) {
  const t = useT()
  const about =
    kind === 'album'
      ? [c.artist, c.year, c.matched ? t('settings.library.matched', { matched: c.matched, songs: c.songs ?? 0 }) : t('settings.library.songCount', { count: c.songs ?? 0 })]
      : [c.artist, c.album, c.track ? `${c.disc}-${String(c.track).padStart(2, '0')}` : '', c.duration ? fmtTime(c.duration) : '']
  return (
    <div className="set-target-text">
      <span>
        {c.name} {c.occupied && <span className="chip accent">{t('settings.library.occupied')}</span>}
      </span>
      {kind !== 'artist' && <small>{about.filter(Boolean).join(' · ')}</small>}
    </div>
  )
}

function TargetPicker({ source, busy, choose, onClose }: { source: Source | null; busy: boolean; choose: Choose; onClose: () => void }) {
  const t = useT()
  const [text, setText] = useState('')
  const [found, setFound] = useState<LinkTarget[]>()

  useEffect(() => {
    setText('')
    setFound(undefined)
  }, [source?.kind, source?.id])
  useEffect(() => {
    const q = text.trim()
    setFound(undefined)
    if (!source || !q) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      api.linkTargets(source.kind, q, abort.signal).then(setFound, (e) => {
        if (!abort.signal.aborted) toast((e as Error).message, 'error')
      })
    }, 250)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [text, source])

  const label = source?.kind === 'song' ? t('settings.library.searchSong') : source?.kind === 'artist' ? t('settings.library.searchArtist') : t('settings.library.searchAlbum')
  return (
    <PickDialog
      open={!!source}
      label={label}
      title={t('settings.library.pickTitle', { name: source?.name ?? '' })}
      subtitle={t('settings.library.pickHint')}
      onClose={onClose}
      head={
        <div className="pick-search">
          <input className="input" autoFocus aria-label={label} placeholder={label} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      }
    >
      <div className="set-found">
        {source &&
          found?.map((c) => (
            <div className="set-target" key={c.id}>
              <TargetText kind={source.kind} target={c} />
              <button className="btn sm" disabled={busy} onClick={() => choose(source, c)}>
                {t('settings.library.link')}
              </button>
            </div>
          ))}
        {found?.length === 0 && <div className="faint">{t('settings.library.noResults')}</div>}
      </div>
    </PickDialog>
  )
}

function HistoryRow({ group: g, busy, undo }: { group: LinkGroup; busy: boolean; undo: () => void }) {
  const t = useT()
  const { locale } = useI18n()
  const main = g.links.find((l) => l.kind !== 'song')
  const songs = g.links.filter((l) => l.kind === 'song')
  // what a deletion says about the thing is where it was
  const detail = (l: LinkGroup['links'][number]) => (l.deleted ? l.fromDetail : l.toDetail)
  const pair = (from: string, to: string, deleted?: boolean) =>
    deleted ? (
      <>
        {from || '?'} <ArrowRight size={13} aria-label="→" /> {t('settings.library.deleted')}
      </>
    ) : from === to ? (
      to
    ) : (
      <>
        {from || '?'} <ArrowRight size={13} aria-label="→" /> {to}
      </>
    )
  const head = main
    ? pair(main.fromName, main.toName, main.deleted)
    : songs.length === 1
      ? pair(songs[0].fromName, songs[0].toName, songs[0].deleted)
      : pair(t('settings.library.songsOf', { album: (songs[0] && detail(songs[0])) ?? '', count: songs.length }), '', songs[0]?.deleted)
  return (
    <div className={'set-row set-history' + (g.undone ? ' undone' : '')}>
      <div className="set-label">
        <div>{head}</div>
        <small>
          {[(main && detail(main)) || (songs.length === 1 && !main ? detail(songs[0]) : ''), main && songs.length ? t('settings.library.andSongs', { count: songs.length }) : '', new Date(g.at).toLocaleString(locale), g.by || t('settings.library.auto')]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </div>
      {g.undone ? (
        <span className="faint">{t('settings.library.undone')}</span>
      ) : (
        <button className="btn ghost sm" disabled={busy} onClick={undo}>
          <Undo2 size={14} /> {t('settings.library.undo')}
        </button>
      )}
    </div>
  )
}
