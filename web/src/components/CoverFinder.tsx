import { Search, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { api, ApiError, COVER_SOURCES, type Asset, type CoverCandidate } from '../api/client'
import { useT } from '../i18n'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'

interface Props {
  albumId: string
  albumName: string
  disabled: boolean
  /** a fetched cover was saved */
  onFetched: (cover: Asset) => Promise<void>
}

/** Editors' buttons that get an album's cover from Deezer or iTunes: the certain match, or one picked by hand. */
export function CoverFinder({ albumId, albumName, disabled, onFetched }: Props) {
  const t = useT()
  const [busy, setBusy] = useState<'auto' | 'search' | 'refetch' | 'pick' | null>(null)
  const [found, setFound] = useState<CoverCandidate[] | null>(null)
  const [query, setQuery] = useState('')
  /** the text of the results shown */
  const [asked, setAsked] = useState('')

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

  // the dialog also opens without results: its search text can be changed
  const search = async (text?: string) => {
    const r = await api.coverCandidates(albumId, text)
    setQuery(r.query)
    setAsked(r.query)
    setFound(r.candidates)
  }
  const refetch = () =>
    run('refetch', async () => {
      const r = await api.coverCandidates(albumId, asked, 1)
      setFound((open) => open && r.candidates) // it may have been closed meanwhile
      toast(t('common.actions.refetched'), 'success')
    })

  const auto = () =>
    run('auto', async () => {
      try {
        const cover = await api.fetchCover(albumId)
        await onFetched(cover)
        toast(t('packaging.covers.fetched', { source: COVER_SOURCES[cover.source!] }), 'success')
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e
        toast(t('packaging.covers.uncertain'), 'info')
        await search()
      }
    })

  const pick = (c: CoverCandidate) =>
    run('pick', async () => {
      await onFetched(await api.fetchCover(albumId, c.picture))
      setFound(null)
      toast(t('packaging.covers.fetched', { source: COVER_SOURCES[c.source] }), 'success')
    })

  const off = disabled || !!busy
  return (
    <span className="cover-finder">
      <button type="button" className="btn ghost sm" disabled={off} onClick={() => void auto()} title={t('packaging.covers.autoTitle')}>
        {busy === 'auto' ? <span className="spinner" /> : <Sparkles size={13} />} {t('packaging.covers.auto')}
      </button>
      <button type="button" className="btn ghost sm" disabled={off} onClick={() => void run('search', () => search())}>
        {busy === 'search' && !found ? <span className="spinner" /> : <Search size={13} />} {t('packaging.covers.pick')}
      </button>
      <PickDialog
        open={!!found}
        square
        label={t('packaging.covers.pick')}
        title={t('packaging.covers.pickTitle', { name: albumName })}
        subtitle={t('packaging.covers.pickSubtitle')}
        onClose={() => setFound(null)}
        onRefetch={() => void refetch()}
        refetching={busy === 'refetch'}
        busy={!!busy}
        head={
          <form noValidate
            className="pick-search"
            onSubmit={(e) => {
              e.preventDefault()
              void run('search', () => search(query))
            }}
          >
            <input className="input" value={query} maxLength={160} onChange={(e) => setQuery(e.target.value)} aria-label={t('packaging.covers.searchText')} />
            <button className="btn" disabled={!!busy || !query.trim()}>
              {busy === 'search' ? <span className="spinner" /> : <Search size={15} />} {t('packaging.covers.search')}
            </button>
          </form>
        }
      >
        {found?.length === 0 && <div className="empty pick-empty">{t('packaging.covers.none')}</div>}
        {found?.map((c) => (
          <button key={c.picture} type="button" className="pick-item" onClick={() => void pick(c)} disabled={!!busy}>
            <img src={c.thumb} alt="" loading="lazy" />
            <b>{c.title}</b>
            <span>{c.artist}</span>
            <span className="faint">
              {[
                COVER_SOURCES[c.source],
                c.year,
                c.tracks && t('packaging.covers.tracks', { count: c.tracks }),
                c.exact && t('packaging.covers.exact'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        ))}
      </PickDialog>
    </span>
  )
}
