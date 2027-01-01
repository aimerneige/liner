import { AnimatePresence, motion, Reorder } from 'motion/react'
import { Check, ChevronLeft, ChevronRight, GripVertical, ImagePlus, Trash2, Type, X } from 'lucide-react'
import { useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { api, sized, type BookletPage, type FromOriginal, type Original, type PagesReply } from '../api/client'
import { useT } from '../i18n'
import { withOriginal } from '../lib/originals'
import { WHOLE_PICTURE } from '../packaging/pictureCut'
import type { Sheet } from '../packaging/sheets'
import type { BookletFormat, BookletOpening } from '../packaging/types'
import { toast } from '../store/ui'
import { AIMark } from './AIMark'
import { confirmDialog } from './ConfirmDialog'
import { Select } from './Select'
import { PickOriginalButton, useOriginalPicker } from './OriginalPicker'
import { useSheetCutter } from './useCropper'

export function OpeningSelect({ value, onChange }: { value: BookletOpening; onChange: (v: BookletOpening) => void }) {
  const t = useT()
  return (
    <Select<BookletOpening>
      aria-label={t('packaging.editor.booklet.opens')}
      value={value}
      onChange={onChange}
      options={(['side', 'top'] as const).map((value) => ({
        value, label: t(value === 'top' ? 'packaging.editor.booklet.opensTop' : 'packaging.editor.booklet.opensSide'),
      }))}
    />
  )
}

/** How the pictures of something folded are put together; nothing for a bound one. */
export function FoldHint({ format, top }: { format: BookletFormat; top: boolean }) {
  const t = useT()
  if (format === 'booklet') return null
  return <p className="faint ed-hint">{t(format === 'sheet' ? 'packaging.editor.booklet.sheetHint' : top ? 'packaging.editor.booklet.accordionHintTop' : 'packaging.editor.booklet.accordionHint')}</p>
}

export interface PagesHandle {
  /** cuts a release's scan into pages and adds them; false when none was */
  add: (scan: Original) => Promise<boolean>
}

interface Props {
  albumId: string
  handle?: RefObject<PagesHandle | null>
  initial: BookletPage[]
  /** how a scan of its pages is cut */
  sheet: Sheet
  stacked: boolean
  /** songs a page can belong to */
  tracks?: { id: string; label: string }[]
  /** pages of text alone can be added */
  textPages?: boolean
  /** pictures can also be added as they are */
  uncut?: boolean
  pageLabel?: (index: number) => string
  emptyHint: string
  add: (page: { title?: string; text?: string; from?: FromOriginal }) => Promise<PagesReply>
  reorder: (ids: number[]) => Promise<PagesReply>
  /** these pages in an answer of the server */
  pick: (reply: PagesReply) => BookletPage[] | undefined
  onPages: (pages: BookletPage[]) => void
}

/** The pages of the booklet or of an extra: adding, ordering, captions, deleting. */
export function PagesEditor({ albumId, handle, initial, sheet, stacked, tracks, textPages, uncut, pageLabel, emptyHint, add, reorder, pick, onPages }: Props) {
  const t = useT()
  const [pages, setPages] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [cropping, setCropping] = useState(true)
  const [cut, cutter] = useSheetCutter()
  const [pickOriginals, picker] = useOriginalPicker(albumId)
  const [editing, setEditing] = useState<number | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const orderTimer = useRef(0)

  const apply = (reply: PagesReply) => {
    const next = pick(reply) ?? []
    setPages(next)
    onPages(next)
  }
  const run = async (fn: () => Promise<PagesReply>) => {
    setBusy(true)
    try {
      apply(await fn())
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const addImages = async (files: (File | Original)[], scan = false) => {
    setBusy(true)
    let added = 0
    try {
      for (const [i, f] of files.entries()) {
        await withOriginal(albumId, f, async (original, source) => {
          let cuts = [WHOLE_PICTURE]
          if (cropping || scan) {
            const res = await cut({ source, name: f.name, sheet, stacked, current: i + 1, total: files.length })
            cuts = res?.cuts ?? []
          }
          for (const c of cuts) {
            apply(await add({ from: { original: original.id, cut: c } }))
            added++
          }
        })
      }
      if (added && !scan) toast(t('packaging.editor.booklet.addedPages', { count: added }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
    return added > 0
  }
  useImperativeHandle(handle, () => ({ add: (scan) => addImages([scan], true) }))

  /** asks first: text and cut are gone for good, though not the original */
  const remove = async (p: BookletPage) => {
    const no = pages.findIndex((x) => x.id === p.id) + 1
    if (!(await confirmDialog(t('packaging.editor.booklet.deleteConfirm', { no }), { danger: true }))) return false
    if (editing === p.id) setEditing(null)
    void run(() => api.deleteBookletPage(p.id))
    return true
  }

  const move = (next: BookletPage[]) => {
    setPages(next)
    clearTimeout(orderTimer.current)
    orderTimer.current = window.setTimeout(
      () =>
        void reorder(next.map((p) => p.id))
          .then((r) => onPages(pick(r) ?? []))
          .catch((e) => toast((e as Error).message, 'error')),
      400,
    )
  }

  return (
    <div>
      <div className="ed-row">
        <button className="btn sm" onClick={() => input.current?.click()} disabled={busy}>
          <ImagePlus size={14} /> {t('packaging.editor.booklet.addImages')}
        </button>
        <PickOriginalButton disabled={busy} onClick={() => void pickOriginals(true).then((list) => list && addImages(list))} />
        {textPages && (
          <button
            className="btn sm"
            onClick={() => void run(() => add({ title: t('packaging.editor.booklet.defaultTitle'), text: t('packaging.editor.booklet.defaultText') }))}
            disabled={busy}
          >
            <Type size={14} /> {t('packaging.editor.booklet.addText')}
          </button>
        )}
        {uncut && (
          <label className="ed-check">
            <input type="checkbox" checked={cropping} disabled={busy} onChange={(e) => setCropping(e.target.checked)} />
            <span>{t('packaging.extras.crop')}</span>
          </label>
        )}
        {busy && <span className="spinner" />}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void addImages(Array.from(e.target.files))
            e.target.value = ''
          }}
        />
      </div>
      {!pages.length && <p className="faint ed-hint">{emptyHint}</p>}
      {cutter}
      {picker}
      <Reorder.Group axis="y" values={pages} onReorder={move} className="ed-pages">
        {pages.map((p, i) => (
          <Reorder.Item key={p.id} value={p} className="ed-page" whileDrag={{ scale: 1.02, boxShadow: '0 16px 40px -10px rgba(0,0,0,.6)' }}>
            <GripVertical size={16} className="ed-grip" />
            <span className="ed-page-no">{i + 1}</span>
            {p.imageUrl ? (
              <button
                type="button"
                className="ed-page-thumb-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setViewing(p.id)}
                aria-label={t('packaging.editor.booklet.viewLarge')}
                title={t('packaging.editor.booklet.viewLarge')}
              >
                <img src={sized(p.imageUrl, 200)} alt="" className="ed-page-thumb" draggable={false} />
              </button>
            ) : (
              <div className="ed-page-thumb text">Aa</div>
            )}
            {editing === p.id ? (
              <PageTextEditor
                page={p}
                onCancel={() => setEditing(null)}
                onSave={(title, text) => {
                  setEditing(null)
                  void run(() => api.updateBookletPage(p.id, { title, text }))
                }}
              />
            ) : (
              <div className="ed-page-meta" onClick={() => setEditing(p.id)}>
                <div className="ed-page-title">{p.title || pageLabel?.(i) || t(p.imageUrl ? 'packaging.editor.booklet.imagePage' : 'packaging.editor.booklet.textPage')} {p.ai && <AIMark icon />}</div>
                <div className="faint ed-page-text">{p.text || t('packaging.editor.booklet.clickToAddText')}</div>
              </div>
            )}
            {!!tracks?.length && editing !== p.id && (
              <span style={{ display: 'contents' }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                <Select
                  className="select ed-page-song"
                  aria-label={t('packaging.editor.booklet.bindSong')}
                  title={t('packaging.editor.booklet.bindSongTitle')}
                  value={p.songId ?? ''}
                  disabled={busy}
                  onChange={(v) => void run(() => api.updateBookletPage(p.id, { songId: v }))}
                  options={[{ value: '', label: t('packaging.editor.booklet.unbound') }, ...tracks.map((tr) => ({ value: tr.id, label: tr.label }))]}
                />
              </span>
            )}
            <button
              className="icon-btn sm ed-page-del"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => void remove(p)}
              disabled={busy}
              aria-label={t('common.actions.delete')}
              title={t('common.actions.delete')}
            >
              <Trash2 size={14} />
            </button>
          </Reorder.Item>
        ))}
      </Reorder.Group>
      <PageLightbox
        pages={pages}
        id={viewing}
        busy={busy}
        onPick={setViewing}
        onClose={() => setViewing(null)}
        onDelete={async (p) => {
          // stay in the viewer on the neighbouring scan
          const images = pages.filter((x) => x.imageUrl)
          const at = images.findIndex((x) => x.id === p.id)
          const near = images[at + 1] ?? images[at - 1]
          if (await remove(p)) setViewing(near?.id ?? null)
        }}
      />
    </div>
  )
}

/** Full-size view of the uploaded scans, with paging and delete. */
function PageLightbox({
  pages,
  id,
  busy,
  onPick,
  onClose,
  onDelete,
}: {
  pages: BookletPage[]
  id: number | null
  busy: boolean
  onPick: (id: number) => void
  onClose: () => void
  onDelete: (p: BookletPage) => void
}) {
  const t = useT()
  const images = pages.filter((p) => p.imageUrl)
  const at = images.findIndex((p) => p.id === id)
  const page = at >= 0 ? images[at] : undefined
  const prev = at > 0 ? images[at - 1] : undefined
  const next = at >= 0 ? images[at + 1] : undefined
  const no = page ? pages.indexOf(page) + 1 : 0

  useEffect(() => {
    if (!page) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft' && prev) onPick(prev.id)
      else if (e.key === 'ArrowRight' && next) onPick(next.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, prev, next, onClose, onPick])

  return createPortal(
    <AnimatePresence>
      {page && (
        <motion.div
          className="ed-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t('packaging.editor.booklet.viewLarge')}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <div className="ed-lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <span className="ed-lightbox-title">
              {t('packaging.editor.booklet.pageOf', { no, total: pages.length })}
              {page.title ? ` · ${page.title}` : ''}
            </span>
            <span className="spacer" />
            <button className="btn sm ghost ed-lightbox-del" onClick={() => onDelete(page)} disabled={busy}>
              <Trash2 size={14} /> {t('common.actions.delete')}
            </button>
            <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.close')} title={t('common.actions.close')}>
              <X size={18} />
            </button>
          </div>
          <motion.img
            key={page.id}
            src={page.imageUrl}
            alt=""
            className="ed-lightbox-img"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
          />
          {prev && (
            <button
              className="icon-btn ed-lightbox-nav prev"
              onClick={(e) => {
                e.stopPropagation()
                onPick(prev.id)
              }}
              aria-label={t('packaging.editor.booklet.prevPage')}
            >
              <ChevronLeft size={22} />
            </button>
          )}
          {next && (
            <button
              className="icon-btn ed-lightbox-nav next"
              onClick={(e) => {
                e.stopPropagation()
                onPick(next.id)
              }}
              aria-label={t('packaging.editor.booklet.nextPage')}
            >
              <ChevronRight size={22} />
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function PageTextEditor({ page, onSave, onCancel }: { page: BookletPage; onSave: (t: string, x: string) => void; onCancel: () => void }) {
  const t = useT()
  const [title, setTitle] = useState(page.title)
  const [text, setText] = useState(page.text)
  return (
    <div className="ed-page-edit" onPointerDown={(e) => e.stopPropagation()}>
      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('packaging.editor.booklet.titlePlaceholder')} />
      <textarea className="textarea" style={{ fontFamily: 'var(--font)', fontSize: 13.5 }} rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="ed-row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn sm ghost" onClick={onCancel}>
          {t('common.actions.cancel')}
        </button>
        <button className="btn sm primary" onClick={() => onSave(title, text)}>
          <Check size={14} /> {t('common.actions.save')}
        </button>
      </div>
    </div>
  )
}
