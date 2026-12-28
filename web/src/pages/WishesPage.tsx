import { Check, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, sized, type Album, type ReleaseCandidate, type Wish } from '../api/client'
import { confirmDialog } from '../components/ConfirmDialog'
import { Cover } from '../components/Cover'
import { MobileBack } from '../components/MobileNavigation'
import { PickDialog } from '../components/PickDialog'
import { SearchField, useSearch } from '../components/SearchResults'
import { useT } from '../i18n'
import { useMobile } from '../lib/mobile'
import { toast, useUI } from '../store/ui'
import '../components/editor.css'
import './wishes.css'

const facts = (w: Pick<Wish, 'catalogNo' | 'date' | 'country' | 'format'>) => [w.catalogNo, w.date, w.country, w.format].filter(Boolean).join(' · ')

/** The records somebody would like to have. */
export default function WishesPage() {
  const t = useT()
  const mobile = useMobile()
  const navigate = useNavigate()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const [list, setList] = useState<Wish[]>()
  const [adding, setAdding] = useState(false)
  /** written by hand: one of the list, or a new one */
  const [form, setForm] = useState<Partial<Wish>>()
  const [bought, setBought] = useState<Wish>()

  const load = () => api.wishes().then(setList, (e) => toast((e as Error).message, 'error'))
  useEffect(() => void load(), [])

  const added = (w: Wish) => {
    setList((l) => [w, ...(l ?? [])])
    toast(t('library.wishes.added'), 'success')
  }
  const remove = async (w: Wish) => {
    if (!(await confirmDialog(t('library.wishes.removeConfirm', { name: w.title }), { danger: true, confirmLabel: t('common.actions.remove') }))) return
    try {
      await api.deleteWish(w.id)
      setList((l) => l?.filter((x) => x.id !== w.id))
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const got = async (w: Wish, album: Album) => {
    try {
      await api.wishBought(w.id, album.id)
      setBought(undefined)
      setList((l) => l?.filter((x) => x.id !== w.id))
      toast(t('library.wishes.boughtDone', { name: album.name }), 'success', {
        label: t('common.actions.edit'),
        run: () => navigate(`/album/${encodeURIComponent(album.id)}/edit`),
      })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <div className="page wishes">
      <div className="page-head">
        {mobile && <MobileBack />}
        <h1 className="page-title">{t('library.wishes.title')}</h1>
        <span className="spacer" />
        {canEdit && (
          <button className="btn primary" onClick={() => setAdding(true)}>
            <Plus size={16} /> {t('library.wishes.add')}
          </button>
        )}
      </div>
      {list?.length === 0 && <div className="empty">{t('library.wishes.empty')}</div>}
      <ul className="wish-list">
        {list?.map((w) => (
          <li key={w.id}>
            <div className="wish-text">
              <b>{w.title}</b>
              <span>{w.artist}</span>
              <span className="faint">{facts(w)}</span>
              {w.note && <p>{w.note}</p>}
            </div>
            {canEdit && (
              <div className="wish-tools">
                <button className="btn sm" onClick={() => setBought(w)}>
                  <Check size={15} /> {t('library.wishes.bought')}
                </button>
                <button className="icon-btn sm" aria-label={t('common.actions.edit')} title={t('common.actions.edit')} onClick={() => setForm(w)}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn sm" aria-label={t('common.actions.remove')} title={t('common.actions.remove')} onClick={() => void remove(w)}>
                  <Trash2 size={15} />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <FindRelease
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={added}
        onManual={(title) => {
          setAdding(false)
          setForm({ title })
        }}
      />
      <PickDialog
        open={!!form}
        label={t('library.wishes.manual')}
        title={form?.id ? t('common.actions.edit') : t('library.wishes.manual')}
        subtitle={t('library.wishes.title')}
        onClose={() => setForm(undefined)}
      >
        {form && (
          <WishForm
            wish={form}
            onSaved={(w) => {
              setForm(undefined)
              if (form.id) setList((l) => l?.map((x) => (x.id === w.id ? w : x)))
              else added(w)
            }}
          />
        )}
      </PickDialog>
      <PickDialog
        open={!!bought}
        label={t('library.wishes.bought')}
        title={t('library.wishes.boughtTitle', { name: bought?.title ?? '' })}
        subtitle={t('library.wishes.boughtHint')}
        onClose={() => setBought(undefined)}
      >
        {bought && <PickAlbum wish={bought} onPick={(a) => void got(bought, a)} />}
      </PickDialog>
    </div>
  )
}

function FindRelease({ open, onClose, onAdded, onManual }: { open: boolean; onClose: () => void; onAdded: (w: Wish) => void; onManual: (title: string) => void }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [asked, setAsked] = useState('')
  const [found, setFound] = useState<ReleaseCandidate[]>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) return
    setQuery('')
    setFound(undefined)
  }, [open])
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
  const search = (e: FormEvent) => {
    e.preventDefault()
    const text = query.trim()
    void run(async () => {
      setFound(await api.wishReleases(text))
      setAsked(text)
    })
  }
  return (
    <PickDialog
      open={open}
      label={t('library.wishes.add')}
      title={t('library.wishes.add')}
      subtitle={t('library.wishes.pickHint')}
      onClose={onClose}
      busy={busy}
      onRefetch={found && (() => void run(async () => setFound(await api.wishReleases(asked, 1))))}
      head={
        <form noValidate className="pick-search" onSubmit={search}>
          <input
            autoFocus
            className="input"
            value={query}
            maxLength={160}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('packaging.release.searchHint')}
            aria-label={t('packaging.covers.searchText')}
          />
          <button className="btn" disabled={busy || !query.trim()}>
            {busy ? <span className="spinner" /> : <Search size={15} />} {t('packaging.covers.search')}
          </button>
        </form>
      }
    >
      {found?.length === 0 && <div className="empty pick-empty">{t('packaging.release.none')}</div>}
      {found?.map((c) => (
        <button
          key={c.id}
          type="button"
          className="rel-row"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              onAdded(await api.addWish({ releaseId: c.id }))
              onClose()
            })
          }
        >
          <span className="rel-text">
            <b>{c.title}</b>
            <span>{c.artist}</span>
            <span className="faint">{facts({ ...c, catalogNo: c.catalogNo.join(', '), format: c.formats.join(' + ') })}</span>
          </span>
        </button>
      ))}
      <button type="button" className="btn ghost wish-manual" onClick={() => onManual(found?.length === 0 ? asked : '')}>
        <Pencil size={15} /> {t('library.wishes.manual')}
      </button>
    </PickDialog>
  )
}

function WishForm({ wish, onSaved }: { wish: Partial<Wish>; onSaved: (w: Wish) => void }) {
  const t = useT()
  const [f, setF] = useState(wish)
  const [busy, setBusy] = useState(false)
  const text = (k: 'title' | 'artist' | 'catalogNo' | 'note') => ({
    name: k,
    className: 'input',
    value: f[k] ?? '',
    onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }),
  })
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      onSaved(await (wish.id ? api.saveWish(f as Wish) : api.addWish(f)))
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
    }
  }
  return (
    <form noValidate className="ed-grid wish-form" onSubmit={(e) => void save(e)}>
      <label className="field span2">
        {t('library.wishes.name')}
        <input autoFocus {...text('title')} maxLength={500} />
      </label>
      <label className="field">
        {t('library.wishes.artist')}
        <input {...text('artist')} maxLength={500} />
      </label>
      <label className="field">
        {t('library.wishes.catalogNo')}
        <input {...text('catalogNo')} maxLength={190} />
      </label>
      <label className="field span2">
        {t('library.collection.note')}
        <textarea {...text('note')} className="textarea" style={{ fontFamily: 'var(--font)', fontSize: 14 }} rows={3} maxLength={5000} />
      </label>
      <div className="span2" style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn primary" disabled={busy}>
          {busy ? <span className="spinner" /> : <Check size={16} />} {t('common.actions.save')}
        </button>
      </div>
    </form>
  )
}

function PickAlbum({ wish, onPick }: { wish: Wish; onPick: (a: Album) => void }) {
  const t = useT()
  const [query, setQuery] = useState(wish.title)
  const { res, loading } = useSearch(query)
  return (
    <div className="wish-pick">
      <SearchField value={query} onChange={setQuery} loading={loading} />
      {res && !res.albums.length && <div className="empty">{t('library.search.empty', { query: query.trim() })}</div>}
      {res?.albums.map((a) => (
        <button key={a.id} type="button" className="rel-row" onClick={() => onPick(a)}>
          <span className="wish-cover">
            <Cover src={sized(a.coverUrl, 200)} alt="" fallback={a.name} />
          </span>
          <span className="rel-text">
            <b>{a.name}</b>
            <span>{a.artist}</span>
            <span className="faint">{[a.year, a.edition].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
