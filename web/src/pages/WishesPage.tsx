import { Check, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, sized, type Album, type Wish } from '../api/client'
import { confirmDialog } from '../components/ConfirmDialog'
import { Cover } from '../components/Cover'
import { facts, FindRelease } from '../components/FindRelease'
import { MobileBack } from '../components/MobileNavigation'
import { PickDialog } from '../components/PickDialog'
import { SearchField, useSearch } from '../components/SearchResults'
import { useT } from '../i18n'
import { useImport } from '../lib/importMusic'
import { useMobile } from '../lib/mobile'
import { toast, useUI } from '../store/ui'
import '../components/editor.css'
import './wishes.css'

/** The records somebody would like to have. */
export default function WishesPage() {
  const t = useT()
  const mobile = useMobile()
  const navigate = useNavigate()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const canUpload = useImport((s) => s.can)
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
              {w.uploadedAt && <span className="faint">{t('library.incoming.uploaded')}</span>}
              {w.note && <p>{w.note}</p>}
            </div>
            {canEdit && (
              <div className="wish-tools">
                {canUpload && w.releaseId && !w.uploadedAt && (
                  <Link className="btn sm" to={`/incoming/${w.id}`}>
                    <Upload size={15} /> {t('library.incoming.upload')}
                  </Link>
                )}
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
        title={t('library.wishes.add')}
        hint={t('library.wishes.pickHint')}
        search={api.wishReleases}
        onClose={() => setAdding(false)}
        onPick={async (id) => added(await api.addWish({ releaseId: id }))}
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
