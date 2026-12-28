import { Check, ExternalLink, Link2, Search, Unlink } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, sized, type ReleaseAlbum, type ReleaseLibrary } from '../../api/client'
import { Cover } from '../../components/Cover'
import { useReleasePicker } from '../../components/ReleasePicker'
import { SearchField } from '../../components/SearchResults'
import { useI18n, useT } from '../../i18n'
import { toast } from '../../store/ui'
import { LibraryJobs } from './LibraryJobs'
import { Choice, Group } from './parts'

const PAGE = 50

type Show = 'all' | 'unlinked' | 'linked' | 'fanart'

/** Which albums are linked to their MusicBrainz release, and linking the others. */
export function ReleasesSection() {
  const t = useT()
  const { locale } = useI18n()
  const [lib, setLib] = useState<ReleaseLibrary>()
  const [error, setError] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  /** the album being linked or unlinked from its row */
  const [saving, setSaving] = useState<string>()

  useEffect(() => {
    api.releaseLibrary().then(setLib, (e) => setError((e as Error).message))
  }, [])
  const reload = useCallback(() => void api.releaseLibrary().then(setLib, () => {}), [])

  const setRelease = (id: string, releaseId?: string) =>
    setLib((l) => l && { ...l, albums: l.albums.map((a) => (a.id === id ? { ...a, releaseId, fanart: undefined } : a)) })
  const picker = useReleasePicker((album, release) => {
    setRelease(album.id, release?.id)
    toast(t('settings.library.linked'), 'success')
  })

  const save = async (a: ReleaseAlbum, releaseId: string) => {
    setSaving(a.id)
    try {
      const r = await api.saveRelease(a.id, releaseId)
      setRelease(a.id, r?.id)
      if (r) toast(t('settings.library.linked'), 'success')
      else toast(t('settings.releases.unlinkedDone', { name: a.name }), 'info', { label: t('settings.library.undo'), run: () => void save(a, a.releaseId!) })
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(undefined)
    }
  }

  const sorted = useMemo(() => {
    const { compare } = new Intl.Collator(locale, { numeric: true })
    return lib?.albums.toSorted((a, b) => compare(a.artist, b.artist) || (a.year ?? 0) - (b.year ?? 0) || compare(a.name, b.name))
  }, [lib, locale])
  const text = useDeferredValue(query).trim().toLowerCase()

  if (error) return <div className="empty">{error}</div>
  if (!lib || !sorted) return <div className="skel" style={{ height: 180 }} />

  const linked = sorted.filter((a) => a.releaseId).length
  const artwork = sorted.filter((a) => a.fanart).length
  const matching = sorted.filter(
    (a) => (show === 'all' || (show === 'fanart' ? !!a.fanart : !!a.releaseId === (show === 'linked'))) && (!text || `${a.name}\n${a.artist}`.toLowerCase().includes(text)),
  )
  const busy = picker.busy || !!saving

  return (
    <>
      <p className="set-note set-export-intro">{t('settings.releases.intro')}</p>
      {!lib.enabled && (
        <p className="set-note set-export-intro" role="note">
          {t('common.errors.releaseLookupOff')}
          <Link className="set-link" to="/settings/online">
            {t('settings.online.title')}
          </Link>
        </p>
      )}
      {lib.enabled && <LibraryJobs onFanart={reload} />}
      <div className="set-releases-filter">
        <Choice<Show>
          value={show}
          onChange={(v) => {
            setShow(v)
            setLimit(PAGE)
          }}
          options={[
            ['all', t('settings.releases.all', { count: sorted.length })],
            ['unlinked', t('settings.releases.unlinked', { count: sorted.length - linked })],
            ['linked', t('settings.releases.linked', { count: linked })],
            ...(artwork || show === 'fanart' ? [['fanart', `Fanart.tv ${artwork}`] as [Show, string]] : []),
          ]}
        />
      </div>
      <SearchField
        value={query}
        onChange={(v) => {
          setQuery(v)
          setLimit(PAGE)
        }}
        loading={false}
        placeholder={t('settings.library.searchAlbum')}
        className="library-search set-export-search"
      />
      <Group>
        {matching.slice(0, limit).map((a) => (
          <div className="set-row set-album" key={a.id} data-linked={!!a.releaseId}>
            <Cover src={sized(a.coverUrl, 200)} fallback={a.name.slice(0, 1)} />
            <div className="set-label">
              <Link to={`/album/${encodeURIComponent(a.id)}/edit`}>{a.name}</Link>
              <small>{[a.artist, a.year].filter(Boolean).join(' · ')}</small>
              {a.releaseId && (
                <small className="set-release-linked">
                  <Check size={13} /> {t('settings.library.linked')}
                </small>
              )}
              {a.fanart && (
                <small>
                  {['Fanart.tv', a.fanart.cover && `${t('packaging.sheets.names.cover')} ${a.fanart.cover}`, a.fanart.disc && `${t('packaging.editor.art.slotDisc')} ${a.fanart.disc}`]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )}
              {!a.releaseId && a.taggedReleaseId && <small>{t('settings.releases.tagged')}</small>}
            </div>
            <div className="set-inline">
              {a.releaseId ? (
                <>
                  <a className="btn ghost sm" href={`https://musicbrainz.org/release/${a.releaseId}`} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} /> MusicBrainz
                  </a>
                  <button className="btn ghost sm" disabled={busy} onClick={() => void save(a, '')}>
                    {saving === a.id ? <span className="spinner" /> : <Unlink size={14} />} {t('packaging.release.unlink')}
                  </button>
                </>
              ) : (
                <>
                  {a.taggedReleaseId && (
                    <button className="btn sm" disabled={busy || !lib.enabled} onClick={() => void save(a, a.taggedReleaseId!)}>
                      {saving === a.id ? <span className="spinner" /> : <Link2 size={14} />} {t('settings.library.link')}
                    </button>
                  )}
                  <button className={'btn sm' + (a.taggedReleaseId ? ' ghost' : '')} disabled={busy || !lib.enabled} onClick={() => void picker.find(a)}>
                    {picker.searching === a.id ? <span className="spinner" /> : <Search size={14} />} {t('packaging.release.find')}
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {matching.length === 0 && <div className="empty">{t(sorted.length ? 'settings.library.noResults' : 'settings.library.neverSynced')}</div>}
      </Group>
      {matching.length > limit && (
        <button className="btn" onClick={() => setLimit(limit + PAGE)}>
          {t('settings.export.more')}
        </button>
      )}
      {picker.dialog}
    </>
  )
}
