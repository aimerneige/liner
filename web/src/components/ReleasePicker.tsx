import { Search } from 'lucide-react'
import { useState } from 'react'
import { api, type Release, type ReleaseCandidate } from '../api/client'
import { useT } from '../i18n'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import './editor.css'

interface Wanted {
  id: string
  name: string
}

/**
 * Finding the MusicBrainz release an album is, and linking it. `find` searches
 * and opens the results; `dialog` has to be rendered.
 */
export function useReleasePicker(onPicked: (album: Wanted, release: Release | null) => void | Promise<void>) {
  const t = useT()
  const [album, setAlbum] = useState<Wanted>()
  const [busy, setBusy] = useState<'search' | 'refetch' | 'save' | null>(null)
  const [found, setFound] = useState<ReleaseCandidate[] | null>(null)
  const [query, setQuery] = useState('')
  /** the text of the results shown */
  const [asked, setAsked] = useState<string>()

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
  const search = (of: Wanted, text?: string) =>
    run('search', async () => {
      setFound(await api.releaseCandidates(of.id, text))
      setAsked(text)
    })
  const find = (of: Wanted) => {
    if (of.id !== album?.id) setQuery('')
    setAlbum(of)
    return search(of)
  }
  const refetch = () =>
    run('refetch', async () => {
      const r = await api.releaseCandidates(album!.id, asked, 1)
      setFound((open) => open && r) // it may have been closed meanwhile
      toast(t('common.actions.refetched'), 'success')
    })
  const pick = (id: string) =>
    run('save', async () => {
      const r = await api.saveRelease(album!.id, id)
      setFound(null)
      await onPicked(album!, r)
    })

  const dialog = (
    <PickDialog
      open={!!found}
      label={t('packaging.release.find')}
      title={t('packaging.release.pickTitle', { name: album?.name ?? '' })}
      subtitle={t('packaging.release.pickSubtitle')}
      onClose={() => setFound(null)}
      onRefetch={() => void refetch()}
      refetching={busy === 'refetch'}
      busy={!!busy}
      head={
        <form
          noValidate
          className="pick-search"
          onSubmit={(e) => {
            e.preventDefault()
            void search(album!, query.trim())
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
        <button key={c.id} type="button" className="rel-row" disabled={!!busy} onClick={() => void pick(c.id)}>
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
  )

  return {
    find,
    dialog,
    busy: !!busy,
    /** the album whose first results are awaited */
    searching: busy === 'search' && !found ? album?.id : undefined,
  }
}
