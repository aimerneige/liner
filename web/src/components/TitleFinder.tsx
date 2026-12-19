import { ArrowLeft, Download, ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, type AlbumDetail, type TitleDisc, type TitleSet } from '../api/client'
import { useI18n, useT } from '../i18n'
import { fileTitle, TITLE_LANGS, titleLangName } from '../lib/songTitles'
import { UNKNOWN_LANG } from '../lyrics/langs'
import { discTag } from '../packaging/liner'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import { Select } from './Select'

type Source = 'vgmdb' | 'musicbrainz'

const vgmdbPage = (album: string) => `https://vgmdb.net/album/${album}`

/** Looks the album's titles up in other languages. What is ticked goes into the editor, unsaved. */
export function TitleFinder({ album, onFill, onClose }: { album: AlbumDetail; onFill: (sets: TitleSet[]) => void; onClose: () => void }) {
  const t = useT()
  const discs = album.discs.filter((d) => d.tracks.length)
  const [source, setSource] = useState<Source>('vgmdb')
  const [no, setNo] = useState(discs[0]?.no ?? 1)
  const [disc, setDisc] = useState<TitleDisc>()
  const [found, setFound] = useState<TitleDisc[]>()
  const [sets, setSets] = useState<TitleSet[]>()
  const [error, setError] = useState('')
  /** counts the answers: the languages chosen belong to one of them */
  const [answer, setAnswer] = useState(0)
  const [refetching, setRefetching] = useState(false)
  const again = useRef<AbortController>(undefined)

  // every step asks once for what it shows
  useEffect(() => {
    const ctl = new AbortController()
    const run = async () => {
      setError('')
      setSets(undefined)
      if (source === 'musicbrainz') setSets(await api.releaseTitles(album.id, ctl.signal))
      else if (disc) setSets(await api.vgmdbTitles(album.id, no, disc, ctl.signal))
      else {
        setFound(undefined)
        setFound(await api.vgmdbDiscs(album.id, no, ctl.signal))
      }
    }
    run().catch((e) => {
      if (!ctl.signal.aborted) setError((e as Error).message)
    })
    return () => {
      ctl.abort()
      again.current?.abort()
      setRefetching(false)
    }
  }, [album.id, source, no, disc])

  // what is shown stays until the new answer is there
  const refetch = async () => {
    const ctl = (again.current = new AbortController())
    setRefetching(true)
    try {
      if (listing) setFound(await api.vgmdbDiscs(album.id, no, ctl.signal, 1))
      else {
        setSets(disc ? await api.vgmdbTitles(album.id, no, disc, ctl.signal, 1) : await api.releaseTitles(album.id, ctl.signal, 1))
        setAnswer((n) => n + 1)
      }
      setError('')
      toast(t('common.actions.refetched'), 'success')
    } catch (e) {
      if (!ctl.signal.aborted) toast((e as Error).message, 'error')
    } finally {
      if (!ctl.signal.aborted) setRefetching(false)
    }
  }

  const listing = source === 'vgmdb' && !disc
  const busy = !error && (listing ? !found : !sets)
  return (
    <PickDialog
      open
      label={t('packaging.editor.titles.find')}
      title={t('packaging.editor.titles.find')}
      subtitle={t('packaging.editor.titles.finderHint')}
      onClose={onClose}
      onRefetch={() => void refetch()}
      refetching={refetching}
      busy={busy}
      head={
        <div className="tf-head">
          <div className="seg" role="radiogroup">
            {(['vgmdb', 'musicbrainz'] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={s === source}
                className={s === source ? 'on tf-on' : ''}
                onClick={() => {
                  setSource(s)
                  setDisc(undefined)
                }}
              >
                {s === 'vgmdb' ? 'VGMdb' : 'MusicBrainz'}
              </button>
            ))}
          </div>
          {source === 'vgmdb' && discs.length > 1 && (
            <Select
              aria-label={t('packaging.editor.titles.disc')}
              value={String(no)}
              options={discs.map((d) => ({ value: String(d.no), label: discTag(album, d) }))}
              onChange={(v) => {
                setNo(Number(v))
                setDisc(undefined)
              }}
            />
          )}
          {disc && (
            <button type="button" className="btn ghost sm" onClick={() => setDisc(undefined)}>
              <ArrowLeft size={14} /> {t('common.actions.back')}
            </button>
          )}
        </div>
      }
    >
      {refetching && source === 'vgmdb' && <p className="faint pick-empty tf-credit">{t('packaging.editor.titles.slow')}</p>}
      {error && <div className="empty pick-empty">{error}</div>}
      {busy && (
        <div className="empty pick-empty">
          <span className="spinner" />
          {source === 'vgmdb' && <p className="faint">{t('packaging.editor.titles.slow')}</p>}
        </div>
      )}
      {!error && listing && found?.length === 0 && <div className="empty pick-empty">{t('packaging.editor.titles.vgmdbNone')}</div>}
      {listing &&
        found?.map((d) => (
          <div key={d.album + d.disc} className="rel-row tf-row">
            <button type="button" onClick={() => setDisc(d)}>
              <b>{d.title}</b>
              <span className="faint">{d.catalogNo}</span>
            </button>
            {d.named && <span className="rel-match sure">{t('packaging.editor.titles.named')}</span>}
            <a className="icon-btn sm" href={vgmdbPage(d.album)} target="_blank" rel="noreferrer" aria-label={'VGMdb · ' + d.title}>
              <ExternalLink size={14} />
            </a>
          </div>
        ))}
      {!error && sets?.length === 0 && <div className="empty pick-empty">{t('packaging.editor.titles.none')}</div>}
      {!!sets?.length && <Sets key={source + no + disc?.album + answer} album={album} sets={sets} onFill={onFill} />}
      {disc && !!sets?.length && (
        <p className="faint pick-empty tf-credit">
          <a href={vgmdbPage(disc.album)} target="_blank" rel="noreferrer">
            VGMdb · {disc.title} <ExternalLink size={12} />
          </a>
        </p>
      )}
    </PickDialog>
  )
}

/** The titles found; the languages can be corrected, for neither catalogue is always right. */
function Sets({ album, sets, onFill }: { album: AlbumDetail; sets: TitleSet[]; onFill: (sets: TitleSet[]) => void }) {
  const t = useT()
  const { locale } = useI18n()
  const songs = album.discs.flatMap((d) => d.tracks)
  const [langs, setLangs] = useState(() => sets.map((s) => s.lang))
  // of several in one language, the first
  const [on, setOn] = useState(() => sets.map((s, i) => sets.findIndex((x) => x.lang === s.lang) === i))
  const options = (own: string) =>
    [...new Set([own, ...TITLE_LANGS, UNKNOWN_LANG])].map((value) => ({ value, label: titleLangName(value, locale) }))
  const chosen = sets.flatMap((s, i) => (on[i] ? [{ ...s, lang: langs[i] }] : []))

  const fill = () => {
    if (new Set(chosen.map((s) => s.lang)).size < chosen.length) toast(t('packaging.editor.titles.twice'), 'error')
    else onFill(chosen)
  }
  return (
    <div className="tf-sets">
      {sets.map((set, i) => (
        <section key={i}>
          <div className="ed-row">
            <label className="ed-check">
              <input type="checkbox" checked={on[i]} onChange={(e) => setOn(on.map((x, k) => (k === i ? e.target.checked : x)))} />
              <span>{set.source ?? t('packaging.editor.titles.count', { count: Object.keys(set.titles).length })}</span>
            </label>
            <span className="spacer" />
            <Select
              className="btn ghost sm"
              aria-label={t('packaging.editor.titles.relabel')}
              value={langs[i]}
              options={options(set.lang)}
              onChange={(l) => setLangs(langs.map((x, k) => (k === i ? l : x)))}
            />
          </div>
          <ol className="rel-songs">
            {songs
              .filter((s) => set.titles[s.id])
              .map((s) => (
                <li key={s.id}>
                  {set.titles[s.id] !== fileTitle(s) && <span className="faint">{fileTitle(s)} → </span>}
                  {set.titles[s.id]}
                </li>
              ))}
          </ol>
        </section>
      ))}
      <button type="button" className="btn primary" disabled={!chosen.length} onClick={fill}>
        <Download size={15} /> {t('packaging.editor.titles.fill')}
      </button>
    </div>
  )
}
