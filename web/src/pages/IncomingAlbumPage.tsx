import { AlertTriangle, Check, FileMusic, FolderOpen, Import } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, importApi, type AskedTag, type IncomingMatch, type Release, type Wish } from '../api/client'
import { confirmDialog } from '../components/ConfirmDialog'
import { facts } from '../components/FindRelease'
import { Working } from '../components/ImportDialog'
import { MobileBack } from '../components/MobileNavigation'
import { Select } from '../components/Select'
import { serverErrorMessage, useT } from '../i18n'
import { fmtTime } from '../lib/format'
import { bytesOf, chosen, sendFiles, sortPicked, useImport, type Picked, type Sending } from '../lib/importMusic'
import { assign, assignedBy, replaced, tagConflicts, type Assigned } from '../lib/incoming'
import { useLeaveGuard } from '../lib/leaveGuard'
import { useMobile } from '../lib/mobile'
import { toast, useUI } from '../store/ui'
import './incoming.css'

type Step =
  | { at: 'pick' }
  | ({ at: 'reading' } & Sending)
  | { at: 'matching' }
  | { at: 'matched'; match: IncomingMatch; archives: string[] }
  | { at: 'copying'; part: number }

const TAG_LABELS = {
  TITLE: 'tags.fields.TITLE',
  ARTIST: 'tags.fields.ARTIST',
  ALBUM: 'tags.fields.ALBUM',
  ALBUMARTIST: 'tags.fields.ALBUMARTIST',
  ORIGINALDATE: 'library.sort.byYear',
  DATE: 'library.sort.byReleaseDate',
} as const satisfies Record<AskedTag, string>

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** seconds a file may differ from what MusicBrainz says before it is pointed out */
const OFF = 10

/** An album MusicBrainz knows, without music so far: its tracks, and the files uploaded for them. */
export default function IncomingAlbumPage() {
  const id = Number(useParams().id)
  const t = useT()
  const mobile = useMobile()
  const navigate = useNavigate()
  const canUpload = useImport((s) => s.can)
  const collection = useUI((s) => !!s.me?.collection)
  const [data, setData] = useState<{ album: Wish; release: Omit<Release, 'songs'> }>()
  const [problem, setProblem] = useState('')
  const [step, setStep] = useState<Step>({ at: 'pick' })
  const [assigned, setAssigned] = useState<Assigned>({})
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [owned, setOwned] = useState(false)
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const session = useRef<string>(undefined)
  const stop = useRef(new AbortController())

  useEffect(() => {
    let alive = true
    api.incomingAlbum(id).then(
      (d) => {
        if (!alive) return
        setData(d)
        // what was wanted is the record itself
        setOwned(!d.album.awaiting)
      },
      (e) => alive && setProblem((e as Error).message),
    )
    return () => void (alive = false)
  }, [id])

  const drop = () => {
    stop.current.abort()
    if (session.current) void importApi.cancel(session.current).catch(() => {})
    session.current = undefined
  }
  useEffect(() => () => drop(), [])

  const read = async (picked: Picked[]) => {
    const sorted = sortPicked(picked)
    if (!sorted.take.length) {
      for (const name of sorted.archives) toast(t('library.import.archive', { name }), 'error')
      if (!sorted.archives.length) toast(t('library.import.empty'), 'error')
      return
    }
    drop()
    const { signal } = (stop.current = new AbortController())
    setStep({ at: 'reading', done: 0, total: sorted.take.length, part: 0 })
    try {
      const started = (await importApi.start(bytesOf(sorted.take))).id
      if (signal.aborted) return void importApi.cancel(started).catch(() => {})
      session.current = started
      await sendFiles(started, sorted.take, signal, (p) => setStep({ at: 'reading', ...p }))
      if (signal.aborted) return
      setStep({ at: 'matching' })
      const match = await importApi.match(started, id, signal)
      if (!match.files.length) {
        for (const p of match.problems) toast(t(`library.import.${p.code}`, { name: p.name }), 'error')
        if (!match.problems.length) toast(t('library.import.empty'), 'error')
        drop()
        setStep({ at: 'pick' })
        return
      }
      setAssigned(assignedBy(match))
      setTicked(new Set())
      setStep({ at: 'matched', match, archives: sorted.archives })
    } catch (e) {
      if (signal.aborted) return
      toast((e as Error).message, 'error')
      drop()
      setStep({ at: 'pick' })
    }
  }

  // the whole window takes what is dropped, see ImportHost
  const latest = useRef(read)
  useEffect(() => void (latest.current = read))
  const open = !!data && step.at === 'pick'
  useEffect(() => {
    const take = (dropped: Promise<Picked[]>) => void dropped.then((p) => open && latest.current(p), () => {})
    useImport.setState({ take })
    return () => useImport.setState({ take: undefined })
  }, [open])

  const mayLeave = async () => {
    if (step.at === 'copying') return false
    return confirmDialog(t('library.import.leave'), { confirmLabel: t('library.import.leaveConfirm'), danger: true })
  }
  useLeaveGuard(step.at !== 'pick', mayLeave)
  const giveUp = async () => {
    if (!(await mayLeave())) return
    drop()
    setStep({ at: 'pick' })
  }

  const match = step.at === 'matched' ? step.match : undefined
  const conflicts = useMemo(() => (match ? tagConflicts(match, assigned) : []), [match, assigned])

  const save = async () => {
    const before = step
    setStep({ at: 'copying', part: 0 })
    try {
      const r = await importApi.fill(
        session.current!,
        { album: id, tracks: Object.fromEntries(Object.entries(assigned).map(([track, path]) => [path, track])), replace: replaced(conflicts, ticked), owned: collection && owned },
        (part) => setStep({ at: 'copying', part }),
      )
      session.current = undefined
      if (r.errors.length) toast([t('library.import.failed', { count: r.errors.length }), serverErrorMessage(r.errors[0].code) ?? r.errors[0].error].join('\n'), 'error')
      if (r.skipped) toast(t('library.import.partly', { count: r.skipped }), 'info')
      setStep({ at: 'pick' })
      if (!r.files) return
      toast(t('library.incoming.done', { name: data!.album.title }), 'success')
      useImport.setState((s) => ({ came: s.came + 1 }))
      done.current = true
    } catch (e) {
      toast((e as Error).message, 'error')
      const gone = e instanceof ApiError && e.code === 'importGone'
      if (gone) session.current = undefined
      setStep(gone ? { at: 'pick' } : before)
    }
  }
  // only once the guard above is gone
  const done = useRef(false)
  useEffect(() => {
    if (done.current && step.at === 'pick') navigate('/', { replace: true })
  }, [step, navigate])

  if (!data) return <div className="page">{problem ? <div className="empty">{problem}</div> : <span className="spinner" />}</div>
  const { album, release } = data
  const byPath = new Map(match?.files.map((f) => [f.path, f]))
  const options = [
    { value: '', label: t('library.incoming.noFile') },
    ...(match?.files ?? []).map((f) => ({ value: f.path, label: `${fileName(f.path)}${f.length ? ` · ${fmtTime(f.length)}` : ''}`, text: fileName(f.path) })),
  ]
  const total = release.media.reduce((n, m) => n + m.tracks.length, 0)
  const got = Object.keys(assigned).length
  const unused = match?.files.filter((f) => !Object.values(assigned).includes(f.path)) ?? []
  const all = conflicts.length > 0 && conflicts.every((c) => ticked.has(c.id))
  const notes = step.at === 'matched' ? [...step.archives.map((name) => ({ name, code: 'archive' as const })), ...step.match.problems] : []

  return (
    <div className="page incoming-album">
      <div className="page-head">
        {mobile && <MobileBack />}
        <div>
          <h1 className="page-title">{album.title}</h1>
          <p className="page-sub">{[album.artist, facts(album)].filter(Boolean).join(' · ')}</p>
        </div>
      </div>

      {step.at === 'pick' &&
        (album.uploadedAt ? (
          <p className="faint">{t('library.incoming.uploaded')}</p>
        ) : (
          canUpload && (
            <div className="import-start">
              <Import size={34} strokeWidth={1.6} />
              <p>{t('library.incoming.drop')}</p>
              <div>
                <button className="btn" onClick={() => files.current?.click()}>
                  <FileMusic size={16} /> {t('library.import.pickFiles')}
                </button>
                <button className="btn" onClick={() => folder.current?.click()}>
                  <FolderOpen size={16} /> {t('library.import.pickFolder')}
                </button>
              </div>
            </div>
          )
        ))}
      {step.at === 'reading' && <Working text={t('library.import.reading', { done: step.done, total: step.total })} part={step.part} />}
      {step.at === 'matching' && <Working text={t('library.import.unpacking')} />}
      {step.at === 'copying' && <Working text={t('library.import.copying')} part={step.part} />}

      {notes.length > 0 && (
        <div className="import-note">
          <AlertTriangle size={16} />
          <div>
            {notes.map((p, i) => (
              <div key={i}>{t(`library.import.${p.code}`, { name: p.name })}</div>
            ))}
          </div>
        </div>
      )}
      {match && (
        <p className="incoming-count" role="status">
          {t('library.incoming.matched', { done: got, total })}
          {got > 0 && got < total && <span className="faint">{t('library.incoming.missing')}</span>}
        </p>
      )}

      {release.media.map((m) => (
        <section key={m.no}>
          {release.media.length > 1 && <h2>{[`DISC ${m.no}`, m.title].filter(Boolean).join(' · ')}</h2>}
          <ol className="incoming-tracks">
            {m.tracks.map((x) => {
              const ref = `${m.no}-${x.no}`
              const file = byPath.get(assigned[ref])
              const off = !!file?.length && !!x.length && Math.abs(file.length - x.length) > OFF
              return (
                <li key={x.no} className={match && !file ? 'missing' : undefined}>
                  <span className="incoming-no">{x.no}</span>
                  <span className="incoming-title">
                    {x.title}
                    {x.artist && x.artist !== release.artist && <span className="faint">{x.artist}</span>}
                  </span>
                  <span className="incoming-time">{x.length ? fmtTime(x.length) : ''}</span>
                  {match && (
                    <span className="incoming-file">
                      <Select
                        className="select"
                        value={assigned[ref] ?? ''}
                        options={options}
                        onChange={(path) => setAssigned((a) => assign(a, ref, path))}
                        aria-label={`${x.no}. ${x.title}`}
                      />
                      {off && <span className="incoming-off">{t('library.incoming.lengthOff')}</span>}
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      ))}

      {match && (
        <>
          {unused.length > 0 && (
            <section>
              <h2>{t('library.incoming.unused', { count: unused.length })}</h2>
              <ul className="incoming-unused">
                {unused.map((f) => (
                  <li key={f.path}>{f.path}</li>
                ))}
              </ul>
            </section>
          )}
          {conflicts.length > 0 && (
            <section>
              <h2>{t('library.incoming.conflicts')}</h2>
              <p className="faint">{t('library.incoming.conflictsHint')}</p>
              <label className="incoming-tick">
                <input type="checkbox" checked={all} onChange={() => setTicked(new Set(all ? [] : conflicts.map((c) => c.id)))} />
                <b>{t('library.incoming.useAll')}</b>
              </label>
              <ul className="incoming-conflicts">
                {conflicts.map((c) => (
                  <li key={c.id}>
                    <label className="incoming-tick">
                      <input
                        type="checkbox"
                        checked={ticked.has(c.id)}
                        onChange={(e) => {
                          const next = new Set(ticked)
                          if (e.target.checked) next.add(c.id)
                          else next.delete(c.id)
                          setTicked(next)
                        }}
                      />
                      <span>
                        <span className="faint">
                          {t(TAG_LABELS[c.tag])} · {c.paths.length > 1 ? t('library.incoming.files', { count: c.paths.length }) : fileName(c.paths[0])}
                        </span>
                        <span className="incoming-values">
                          <span className={ticked.has(c.id) ? 'out' : ''}>{c.have}</span> → <span className={ticked.has(c.id) ? '' : 'out'}>{c.want}</span>
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {collection && (
            <label className="incoming-tick">
              <input type="checkbox" checked={owned} onChange={(e) => setOwned(e.target.checked)} />
              {t('library.collection.have')}
            </label>
          )}
          <div className="import-actions">
            <span className="faint">{t(match.cue ? 'library.incoming.keptNames' : 'library.incoming.names')}</span>
            <button className="btn ghost" onClick={() => void giveUp()}>
              {t('common.actions.cancel')}
            </button>
            <button className="btn primary" disabled={!got} onClick={() => void save()}>
              <Check size={16} /> {t('library.incoming.save')}
            </button>
          </div>
        </>
      )}

      {[files, folder].map((ref, i) => (
        <input
          key={i}
          ref={ref}
          type="file"
          hidden
          {...(i ? { webkitdirectory: '' } : { multiple: true })}
          onChange={(e) => {
            void read(chosen(e.target.files!))
            e.target.value = ''
          }}
        />
      ))}
    </div>
  )
}
