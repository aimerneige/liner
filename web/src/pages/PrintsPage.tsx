import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, ChevronLeft, ChevronRight, FolderSearch, Maximize, Minimize, Pencil, Replace, Scissors, Sparkles, SquareSplitHorizontal, Trash2, Undo2, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { api, sized, type AlbumDetail, type Original } from '../api/client'
import { AIMark } from '../components/AIMark'
import { confirmDialog } from '../components/ConfirmDialog'
import { FolderPictures } from '../components/FolderPictures'
import { useOriginalPicker } from '../components/OriginalPicker'
import { PickDialog } from '../components/PickDialog'
import { RestoreDialog } from '../components/RestoreDialog'
import { serverErrorMessage, t, useT } from '../i18n'
import { cacheEditedAlbum } from '../lib/discArt'
import { sameShape, usePartNames, withoutOriginal } from '../lib/originals'
import { filledTargets, scanTargets, type ScanTarget } from '../lib/release'
import { getCaseSpec } from '../packaging/album'
import { packAlbum } from '../packaging/liner'
import { checkArtwork } from '../packaging/readArtwork'
import { toast, useUI } from '../store/ui'
import '../components/originals.css'
import './albumedit.css'

/** what the edit page is asked to do when it is opened from here */
export interface CutRequestState {
  cut: { original: Original; target: ScanTarget }
}

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/**
 * The scans of an album as they were uploaded. Nothing here changes one: a part
 * of the case is cut from it on the edit page, beside the case.
 */
export default function PrintsPage() {
  const { id = '' } = useParams()
  const t = useT()
  const navigate = useNavigate()
  const [album, setAlbum] = useState<AlbumDetail>()
  const [originals, setOriginals] = useState<Original[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setAlbum(undefined)
    setOriginals(undefined)
    setError('')
    api
      .album(id)
      .then(async (a) => {
        if (!alive) return
        setAlbum(a)
        if (!a.canEdit) return
        const list = await api.originals(id)
        if (alive) setOriginals(list)
      })
      .catch((e) => alive && setError((e as Error).message))
    return () => {
      alive = false
    }
  }, [id])

  if (error) return <div className="empty">{error}</div>
  if (album && !album.canEdit) return <div className="empty">{t('library.album.noEditPermission')}</div>
  return (
    <div className="page orig-page">
      <header className="edit-head">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label={t('common.actions.back')}>
          <ArrowLeft size={18} />
        </button>
        <div className="edit-titles">
          <div className="kicker">{t('packaging.prints.title')}</div>
          <h1>{album?.name ?? ' '}</h1>
          <div className="edit-artist">{album?.artist}</div>
        </div>
        <span className="spacer" />
        <button className="btn ghost sm" onClick={() => navigate(`/album/${encodeURIComponent(id)}/edit`)}>
          <Pencil size={15} /> {t('library.album.editTitle')}
        </button>
      </header>
      {album && originals ? (
        <Originals
          album={album}
          originals={originals}
          onChanged={setOriginals}
          onSwapped={(a) => {
            setAlbum(a)
            cacheEditedAlbum(a)
          }}
        />
      ) : (
        <div className="skel" style={{ height: 240, borderRadius: 16 }} />
      )}
    </div>
  )
}

/** how often to ask how the image models are getting on */
const RESTORE_POLL = 3000

function Originals({ album, originals, onChanged, onSwapped }: {
  album: AlbumDetail
  originals: Original[]
  onChanged: (list: Original[]) => void
  /** parts of the album are cut from another original now */
  onSwapped: (album: AlbumDetail) => void
}) {
  const t = useT()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const names = usePartNames(album)
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [over, setOver] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const hasFolder = useUI((s) => s.me?.musicFolder ?? false)
  const [browsing, setBrowsing] = useState(false)
  const [placing, setPlacing] = useState<Original | null>(null)
  const targets = useMemo(() => scanTargets(getCaseSpec(packAlbum(album)).hasPlasticShell, album.discs.map((d) => d.no)), [album])
  const filled = filledTargets(album)
  const old = withoutOriginal(album)
  const [toRestore, setToRestore] = useState<Original[]>([])
  const [pickScans, scanPicker] = useOriginalPicker(album.id, true)
  const scans = originals.filter((o) => !o.ai && !o.restoring)

  const reload = () =>
    api.originals(album.id).then(onChanged, (e) => toast((e as Error).message, 'error'))
  const working = originals.some((o) => o.restoring)
  useEffect(() => {
    if (!working) return
    let alive = true
    // one that fails is made up for by the next
    const timer = setInterval(() => void api.originals(album.id).then((list) => alive && onChanged(list), () => {}), RESTORE_POLL)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [working, album.id, onChanged])
  const before = useRef(originals)
  useEffect(() => {
    for (const was of before.current) {
      const now = was.restoring && originals.find((o) => o.id === was.id)
      if (!now || now.restoring) continue
      if (now.restoreError) toast(`${now.name}: ${restoreError(now.restoreError)}`, 'error')
      else toast(t('packaging.ai.done', { name: now.name }), 'success')
    }
    before.current = originals
  }, [originals, t])

  const swap = async (from: Original, to: Original) => {
    setBusy({ done: 0, total: 1 })
    try {
      const { count } = await api.swapOriginal(album.id, from.id, to.id)
      const [a, list] = await Promise.all([api.album(album.id), api.originals(album.id)])
      onSwapped(a)
      onChanged(list)
      toast(t('packaging.ai.swapped', { count }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(null)
  }

  /** adds pictures one after another; one that fails does not stop the others */
  const add = async <T extends { name: string }>(files: T[], send: (f: T) => Promise<unknown>, done: 'uploaded' | 'added') => {
    if (!files.length || busy) return
    for (const [i, f] of files.entries()) {
      setBusy({ done: i, total: files.length })
      try {
        await send(f)
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, 'error')
      }
    }
    try {
      const list = await api.originals(album.id)
      onChanged(list)
      // a file that was there already is not kept twice
      const added = list.length - originals.length
      if (added > 0) toast(t(`packaging.prints.${done}`, { count: added }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(null)
  }
  const upload = (files: File[]) =>
    add(
      files,
      async (f) => {
        checkArtwork(f)
        await api.uploadOriginal(album.id, f, f.name)
      },
      'uploaded',
    )

  const remove = async (o: Original) => {
    if (!(await confirmDialog(t('packaging.prints.deleteConfirm', { name: o.name }), { danger: true }))) return
    try {
      await api.deleteAsset(o.id)
      onChanged(originals.filter((x) => x.id !== o.id))
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const addButtons = (
    <div className="ed-row">
      <button type="button" className="btn primary sm" disabled={!!busy} onClick={() => input.current?.click()}>
        {busy ? <span className="spinner" /> : <Upload size={14} />} {busy ? `${busy.done} / ${busy.total}` : t('packaging.prints.upload')}
      </button>
      {hasFolder && (
        <button type="button" className="btn sm" disabled={!!busy} onClick={() => setBrowsing(true)}>
          <FolderSearch size={14} /> {t('packaging.prints.fromFolder')}
        </button>
      )}
      {scans.length > 1 && (
        <button type="button" className="btn sm" disabled={!!busy} onClick={() => void pickScans(true).then((list) => list && setToRestore(list))}>
          <Sparkles size={14} /> {t('packaging.ai.many')}
        </button>
      )}
    </div>
  )

  return (
    <div
      className={'orig-drop' + (over ? ' over' : '')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setOver(false)
        void upload([...e.dataTransfer.files])
      }}
    >
      <p className="orig-hint">
        {t('packaging.prints.hint')}
        {old > 0 && ' ' + t('packaging.prints.old', { count: old })}
      </p>
      {originals.length ? (
        <>
          <div style={{ marginBottom: 14 }}>{addButtons}</div>
          <div className="orig-grid">
            {originals.map((o) => (
              <article key={o.id} className="orig-card" data-original={o.id}>
                <button type="button" className="orig-view" onClick={() => setViewing(o.id)} aria-label={t('packaging.prints.view')} title={t('packaging.prints.view')}>
                  <img src={sized(o.url, 512)} alt="" loading="lazy" />
                  {o.ai && <AIMark />}
                  {o.restoring && (
                    <span className="orig-busy" role="status">
                      <span className="spinner" /> {t('packaging.ai.running')}
                    </span>
                  )}
                </button>
                <div>
                  <div className="orig-name">{o.name}</div>
                  <div className="orig-meta faint">
                    {o.width} × {o.height} · {megabytes(o.size)}
                  </div>
                  {o.ai && (
                    <div className="orig-meta faint">
                      {o.ai.model} · {t(o.ai.upscaled ? 'packaging.ai.upscale' : 'packaging.ai.redraw')}
                    </div>
                  )}
                  {o.restoreError && (
                    <div className="orig-failed" role="alert">
                      {restoreError(o.restoreError)}
                    </div>
                  )}
                </div>
                <div className="orig-uses">
                  {o.uses.length ? (
                    o.uses.map((u, i) => (
                      <span key={i} className="chip accent">
                        {names.use(u)}
                      </span>
                    ))
                  ) : (
                    <span className="chip">{t('packaging.prints.unused')}</span>
                  )}
                </div>
                {o.ai && <SwapButtons original={o} scan={originals.find((x) => x.id === o.ai!.from)} disabled={!!busy} onSwap={(from, to) => void swap(from, to)} />}
                <div className="orig-actions">
                  <button type="button" className="btn sm" onClick={() => setPlacing(o)}>
                    <Scissors size={14} /> {t('packaging.prints.use')}
                  </button>
                  {!o.ai && (
                    <button type="button" className="btn sm" disabled={o.restoring} title={t('packaging.ai.title')} onClick={() => setToRestore([o])}>
                      <Sparkles size={14} /> {t('packaging.ai.run')}
                    </button>
                  )}
                  <span className="spacer" />
                  <button
                    type="button"
                    className="icon-btn sm"
                    disabled={o.uses.length > 0}
                    onClick={() => void remove(o)}
                    aria-label={t('common.actions.delete')}
                    title={t(o.uses.length ? 'common.errors.originalInUse' : 'common.actions.delete')}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <div className="orig-empty">
          <span>{t('packaging.prints.empty')}</span>
          {addButtons}
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          void upload(files)
        }}
      />
      <PickDialog
        open={!!placing}
        label={t('packaging.release.place')}
        title={t('packaging.release.place')}
        subtitle={placing?.name ?? ''}
        onClose={() => setPlacing(null)}
      >
        {targets.map((target) => (
          <button
            key={target}
            type="button"
            className="btn rel-target"
            data-target={target}
            onClick={() => navigate(`/album/${encodeURIComponent(album.id)}/edit`, { state: { cut: { original: placing!, target } } satisfies CutRequestState })}
          >
            <span>{names.target(target)}</span>
            {filled.has(target) && <small>{t('packaging.release.filled')}</small>}
          </button>
        ))}
      </PickDialog>
      <FolderPictures
        albumId={album.id}
        open={browsing}
        onClose={() => setBrowsing(false)}
        onPick={(list) => {
          setBrowsing(false)
          void add(list, (p) => api.addFolderPicture(album.id, p.path), 'added')
        }}
      />
      {scanPicker}
      <RestoreDialog albumId={album.id} scans={toRestore} onClose={() => setToRestore([])} onStarted={() => void reload()} />
      <OriginalViewer originals={originals} id={viewing} onPick={setViewing} />
    </div>
  )
}

/** why an image model made nothing of a scan; what its endpoint answered has no wording of its own */
const restoreError = (e: NonNullable<Original['restoreError']>) => serverErrorMessage(e.code) ?? t('packaging.ai.failed', { error: e.error })

/** Puts what an image model made in the place of its scan, and back. Their cuts only fit both when they have the same shape. */
function SwapButtons({ original, scan, disabled, onSwap }: { original: Original; scan?: Original; disabled: boolean; onSwap: (from: Original, to: Original) => void }) {
  const t = useT()
  if (!scan || !sameShape(scan, original) || !(scan.uses.length || original.uses.length)) return null
  return (
    <div className="ed-row">
      {scan.uses.length > 0 && (
        <button type="button" className="btn sm" disabled={disabled} title={t('packaging.ai.replaceHint')} onClick={() => onSwap(scan, original)}>
          <Replace size={14} /> {t('packaging.ai.replace')}
        </button>
      )}
      {original.uses.length > 0 && (
        <button type="button" className="btn sm" disabled={disabled} title={t('packaging.ai.revertHint')} onClick={() => onSwap(original, scan)}>
          <Undo2 size={14} /> {t('packaging.ai.revert')}
        </button>
      )}
    </div>
  )
}

/** The uploaded file itself, not a copy: fitted to the window, or pixel by pixel. */
function OriginalViewer({ originals, id, onPick }: { originals: Original[]; id: number | null; onPick: (id: number | null) => void }) {
  const t = useT()
  const [actual, setActual] = useState(false)
  const at = originals.findIndex((o) => o.id === id)
  const shown = originals[at]
  // the scan under what was made of it, in the same place, to find what has changed
  const scan = shown?.ai && originals.find((o) => o.id === shown.ai!.from)
  const [compared, setCompared] = useState(false)
  const [scanShown, setScanShown] = useState(false)
  const [prev, next] = at >= 0 ? [originals[at - 1], originals[at + 1]] : []
  useEffect(() => {
    setActual(false)
    setCompared(false)
    setScanShown(false)
  }, [id])
  useEffect(() => {
    if (!shown) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onPick(null)
      else if (e.key === 'ArrowLeft' && prev && !actual) onPick(prev.id)
      else if (e.key === 'ArrowRight' && next && !actual) onPick(next.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown, prev, next, actual, onPick])

  return createPortal(
    <AnimatePresence>
      {shown && (
        <motion.div
          className="orig-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t('packaging.prints.view')}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="orig-bar">
            <span className="orig-bar-title">
              {shown.name} · {shown.width} × {shown.height}
            </span>
            {shown.ai && !scanShown && <AIMark />}
            {scan && (
              <button
                type="button"
                className="btn ghost sm"
                aria-pressed={scanShown}
                onClick={() => {
                  setCompared(true)
                  setScanShown(!scanShown)
                }}
              >
                <SquareSplitHorizontal size={14} /> {t(scanShown ? 'packaging.ai.showResult' : 'packaging.ai.showScan')}
              </button>
            )}
            <button type="button" className="icon-btn sm" disabled={!prev} onClick={() => prev && onPick(prev.id)} aria-label={t('packaging.editor.booklet.prevPage')}>
              <ChevronLeft size={18} />
            </button>
            <button type="button" className="icon-btn sm" disabled={!next} onClick={() => next && onPick(next.id)} aria-label={t('packaging.editor.booklet.nextPage')}>
              <ChevronRight size={18} />
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setActual(!actual)}>
              {actual ? <Minimize size={14} /> : <Maximize size={14} />} {t(actual ? 'packaging.prints.fit' : 'packaging.prints.actual')}
            </button>
            <button type="button" className="icon-btn sm" onClick={() => onPick(null)} aria-label={t('common.actions.close')} title={t('common.actions.close')}>
              <X size={18} />
            </button>
          </div>
          <div className={'orig-stage' + (actual ? ' actual' : '')}>
            {scan ? (
              <div
                key={shown.id}
                className={'orig-pair' + (scanShown ? ' scan' : '')}
                style={{ '--w': `${shown.width}px`, '--ratio': shown.width / shown.height } as CSSProperties}
                onClick={() => setActual(!actual)}
              >
                <img src={shown.url} alt={shown.name} />
                {compared && <img src={scan.url} alt={scan.name} />}
              </div>
            ) : (
              <img key={shown.id} src={shown.url} alt={shown.name} onClick={() => setActual(!actual)} />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
