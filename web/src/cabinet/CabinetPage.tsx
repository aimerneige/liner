// cd-cabinet's App, as a Liner page: the cabinet of the Navidrome library.
// Kept close to the original; the differences are Liner's (no sample
// albums, no adding or deleting recordings, editing for editors only, album
// details fetched before a case is pulled out).
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useCollection } from './store/collectionStore'
import { Shelf } from './components/Shelf/Shelf'
import { ActiveCD } from './components/ActiveCD/ActiveCD'
import type { Origin } from './hooks/useAlbumAnimation'
import type { Album } from './types/album'
import { AlbumEditor } from './components/AlbumEditor/AlbumEditor'
import { useTranslation } from './i18n'
import { LanguageSwitcher } from './components/LanguageSwitcher/LanguageSwitcher'
import { useAudioPlayback } from './hooks/useAudioPlayback'
import { getGenreOptions } from './data/genres'
import { useUI } from '../store/ui'
import './styles/global.css'
import './styles/case.css'
import './styles/obi.css'
import './styles/motion.css'

export default function CabinetPage() {
  const { t } = useTranslation()
  const playback = useAudioPlayback()
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const toast = useUI((s) => s.toast)
  const {
    albums,
    activeAlbumId,
    editMode,
    openAlbum,
    closeAlbum,
    toggleEdit,
    ready,
    saving,
    storageError,
    loadFailed,
    initialize,
    retrySave,
    loadDetail,
  } = useCollection()
  const [editor, setEditor] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const pendingEditor = useRef<string | null>(null)
  useEffect(() => {
    void initialize()
  }, [initialize])
  // leave arranging mode and close the viewer when leaving the page
  useEffect(
    () => () => {
      const s = useCollection.getState()
      if (s.editMode) s.toggleEdit()
      s.closeAlbum()
    },
    [],
  )
  const [query, setQuery] = useState('')
  const [genre, setGenre] = useState('')
  const genreFilters = useMemo(() => {
    const used = new Set(albums.map((album) => album.genre))
    return getGenreOptions([...used]).filter((item) => used.has(item.key))
  }, [albums])
  const [sort, setSort] = useState('shelf')
  const [origin, setOrigin] = useState<Origin | null>(null)
  const shown = useMemo(
    () =>
      albums
        .filter(
          (a) =>
            `${a.title} ${a.artist}`.toLowerCase().includes(query.toLowerCase()) && (!genre || a.genre === genre),
        )
        .sort((a, b) =>
          sort === 'artist'
            ? a.artist.localeCompare(b.artist)
            : sort === 'year'
              ? b.year - a.year
              : Number(a.shelfId.split('-')[1]) - Number(b.shelfId.split('-')[1]) || a.order - b.order,
        ),
    [albums, query, genre, sort],
  )
  const active = albums.find((a) => a.id === activeAlbumId)
  async function handleOpen(album: Album, element: HTMLButtonElement) {
    if (activeAlbumId || opening) return
    const rect = element.getBoundingClientRect()
    try {
      if (!album.liner?.detailed) {
        setOpening(album.id)
        await loadDetail(album.id)
      }
    } catch {
      toast(t('viewer.loadFailed'), 'error')
      return
    } finally {
      setOpening(null)
    }
    setOrigin({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
    openAlbum(album.id)
  }
  function handleEdit() {
    setQuery('')
    setGenre('')
    setSort('shelf')
    toggleEdit()
  }
  const storageErrorMessage = useMemo(() => {
    if (!storageError) return null
    if (storageError.includes('could not be saved')) return t('storage.saveFailed')
    if (storageError.includes('could not be loaded')) return t('storage.loadFailed')
    return storageError
  }, [storageError, t])

  return (
    <div className="cdc">
      <header className="site-header">
        <span className="brand">
          <span className="brand-icon">◉</span> {t('header.brand')}
          <span className="brand-dot">®</span>
        </span>
        <span className="header-note">{t('header.note')}</span>
        <div className="header-right">
          <LanguageSwitcher />
          <span>
            {t('header.est')} <span className="tiny-disc">◎</span>
          </span>
        </div>
      </header>
      <main hidden={!!editor} aria-busy={!!opening}>
        <section className="collection-heading">
          <div>
            <span className="eyebrow">{t('hero.eyebrow')}</span>
            <h1>
              {t('hero.titleLine1')}
              <br />
              <em>{t('hero.titleLine2')}</em>
            </h1>
            <p>
              {t('hero.subtitleLine1')}
              <br />
              {t('hero.subtitleLine2')}
            </p>
          </div>
          <div className="collection-count">
            <strong>{String(albums.length).padStart(2, '0')}</strong>
            <span>{t('hero.countLabel')}</span>
            <i>{t('hero.countQuote')}</i>
          </div>
        </section>
        <div className="collection-toolbar">
          <div className="genre-tabs" aria-label={t('toolbar.filterByGenre')}>
            {[{ key: '', labelKey: 'genres.all' as const }, ...genreFilters].map((item) => (
              <button
                disabled={editMode}
                key={item.key}
                className={genre === item.key ? 'selected' : ''}
                aria-pressed={genre === item.key}
                onClick={() => setGenre(item.key)}
              >
                {item.labelKey ? t(item.labelKey) : item.key}
                {item.key === '' && <sup>{albums.length}</sup>}
              </button>
            ))}
          </div>
          <div className="toolbar-tools">
            <label className="search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="10" cy="10" r="6" />
                <path d="m15 15 5 5" />
              </svg>
              <input
                disabled={editMode}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('toolbar.searchPlaceholder')}
                aria-label={t('toolbar.searchAria')}
              />
            </label>
            <label className="sort-control">
              <span>{t('toolbar.sortLabel')}</span>
              <select
                disabled={editMode}
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label={t('toolbar.sortAria')}
              >
                <option value="shelf">{t('toolbar.sortShelf')}</option>
                <option value="artist">{t('toolbar.sortArtist')}</option>
                <option value="year">{t('toolbar.sortYear')}</option>
              </select>
            </label>
            {canEdit && (
              <button
                className={`edit-button ${editMode ? 'editing' : ''}`}
                disabled={!ready || loadFailed}
                onClick={handleEdit}
              >
                <span aria-hidden="true">{editMode ? '✓' : '↔'}</span>
                {editMode ? t('toolbar.doneArranging') : t('toolbar.editShelf')}
              </button>
            )}
          </div>
        </div>
        <div className="shelf-caption">
          <span>
            <i />
            {editMode ? t('shelf.arrangingTitle') : t('shelf.collectionTitle')}
          </span>
          <span>{editMode ? t('shelf.arrangingHelp') : t('shelf.viewingHelp')}</span>
        </div>
        {ready ? (
          <Shelf albums={shown} onOpen={(album, element) => void handleOpen(album, element)} />
        ) : (
          <div className="cabinet empty-state" role="status">
            {t('shelf.loading')}
          </div>
        )}
        <div className="below-shelf">
          <span>
            <span className="tiny-disc">◎</span> {t('shelf.belowSummary')}
          </span>
          <span>
            {t('shelf.recordingsCount', { shown: shown.length, total: albums.length })} <b>·</b>{' '}
            {t('shelf.shelvesCount', { count: new Set(albums.map((album) => album.shelfId)).size })}
          </span>
        </div>
        <div className="collection-storage-note" role={storageError ? 'alert' : 'status'}>
          <span>{storageErrorMessage ?? (saving ? t('storage.saving') : t('storage.saved'))}</span>
          {storageError && (
            <button disabled={saving} onClick={() => void retrySave().catch(() => undefined)}>
              {t('storage.retry')}
            </button>
          )}
        </div>
        <footer>
          <span>{t('footer.tagline')}</span>
          <span>
            {t('footer.corner')} <i>↗</i>
          </span>
        </footer>
      </main>
      {active &&
        origin &&
        // portal: Liner's scrolling main is a stacking context, and the viewer
        // must cover the whole window (player bar included) like the original
        createPortal(
          <div className="cdc cdc-layer">
            <ActiveCD
          key={active.id}
          album={active}
          origin={origin}
          playback={playback}
          onEdit={
            canEdit
              ? (id) => {
                  pendingEditor.current = id
                }
              : undefined
          }
          onReturned={() => {
            closeAlbum()
            setOrigin(null)
            if (pendingEditor.current) {
              setEditor(pendingEditor.current)
              pendingEditor.current = null
            }
          }}
        />
          </div>,
          document.body,
        )}
      {editor && (
        <AlbumEditor
          key={editor}
          album={albums.find((album) => album.id === editor)}
          onClose={() => {
            setEditor(null)
            setQuery('')
            setGenre('')
          }}
        />
      )}
    </div>
  )
}
