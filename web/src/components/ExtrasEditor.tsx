import { ChevronDown, ChevronUp, Eye, Plus, Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import { useRef, useState } from 'react'
import { api, type AlbumDetail, type Extra, type ExtraFormat, type ExtraKind } from '../api/client'
import { useT } from '../i18n'
import { EXTRA_FORMATS, EXTRA_KINDS, extraName, shownExtras, usualFormat } from '../lib/extras'
import { extraSheet } from '../packaging/sheets'
import { toast } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import { ExtrasViewer } from './ExtrasViewer'
import { FoldHint, OpeningSelect, PagesEditor } from './PagesEditor'
import { Select } from './Select'

type Change = Partial<Omit<Extra, 'id' | 'pages'>>

/** What comes with the album besides its booklet: photo books, cards, lottery tickets. */
export function ExtrasEditor({ album, onChanged }: { album: AlbumDetail; onChanged: (a: AlbumDetail) => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<number>()
  const latest = useRef(album)
  latest.current = album
  const { extras } = album

  const apply = (next: Extra[]) => onChanged({ ...latest.current, extras: next })
  const run = async (fn: () => Promise<{ extras: Extra[] }>) => {
    setBusy(true)
    try {
      apply((await fn()).extras)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const move = (from: number, to: number) => {
    const ids = extras.map((x) => x.id)
    ids.splice(to, 0, ...ids.splice(from, 1))
    void run(() => api.reorderExtras(album.id, ids))
  }
  const remove = async (x: Extra) => {
    const sure = !x.pages.length || (await confirmDialog(t('packaging.extras.removeConfirm', { name: extraName(x, t), count: x.pages.length }), { danger: true }))
    if (sure) void run(() => api.deleteExtra(x.id))
  }

  return (
    <div>
      <p className="faint ed-hint">{t('packaging.extras.hint')}</p>
      <div className="ed-extras-add" role="group" aria-label={t('packaging.extras.add')}>
        {EXTRA_KINDS.map((kind) => (
          <button key={kind} type="button" className="btn sm" disabled={busy} onClick={() => void run(() => api.addExtra(album.id, { kind, format: usualFormat(kind) }))}>
            <Plus size={13} /> {t(`packaging.extras.kinds.${kind}`)}
          </button>
        ))}
      </div>
      {extras.map((x, i) => (
        <ExtraCard
          key={x.id}
          albumId={album.id}
          extra={x}
          busy={busy}
          onChange={(change) => void run(() => api.updateExtra(x.id, change))}
          onPages={(pages) => apply(latest.current.extras.map((y) => (y.id === x.id ? { ...y, pages } : y)))}
          onPreview={() => setPreview(x.id)}
          onUp={i > 0 ? () => move(i, i - 1) : undefined}
          onDown={i < extras.length - 1 ? () => move(i, i + 1) : undefined}
          onRemove={() => void remove(x)}
        />
      ))}
      {preview !== undefined && shownExtras(album).length > 0 && <ExtrasViewer album={album} start={preview} onClose={() => setPreview(undefined)} />}
    </div>
  )
}

function ExtraCard({ albumId, extra: x, busy, onChange, onPages, onPreview, onUp, onDown, onRemove }: {
  albumId: string
  extra: Extra
  busy: boolean
  onChange: (change: Change) => void
  onPages: (pages: Extra['pages']) => void
  onPreview: () => void
  onUp?: () => void
  onDown?: () => void
  onRemove: () => void
}) {
  const t = useT()
  const [title, setTitle] = useState(x.title)
  const first = x.pages.find((p) => p.width && p.height)
  const top = x.opens === 'top' && (x.format === 'booklet' || x.format === 'accordion')
  const paired = x.format === 'card' && !x.singleSided
  const saveTitle = () => {
    if (title.trim() !== x.title) onChange({ title })
  }
  const setKind = (kind: ExtraKind) =>
    // the form goes along unless it was chosen by hand
    onChange({ kind, ...(x.format === usualFormat(x.kind) ? { format: usualFormat(kind) } : {}) })

  return (
    // moves as one: without it the rows of pages, which can be dragged, would slide on their own
    <motion.div layout="position" className="ed-extra-item" data-kind={x.kind}>
      <div className="ed-row">
        <Select<ExtraKind>
          aria-label={t('packaging.extras.kind')}
          value={x.kind}
          disabled={busy}
          onChange={setKind}
          options={EXTRA_KINDS.map((value) => ({ value, label: t(`packaging.extras.kinds.${value}`) }))}
        />
        <input
          className="input"
          value={title}
          maxLength={200}
          placeholder={t('packaging.extras.name')}
          aria-label={t('packaging.extras.name')}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => e.key === 'Enter' && saveTitle()}
        />
        <span className="ed-extra-tools">
          <button type="button" className="icon-btn sm" disabled={busy || !onUp} onClick={onUp} aria-label={t('packaging.extras.moveUp')} title={t('packaging.extras.moveUp')}>
            <ChevronUp size={15} />
          </button>
          <button type="button" className="icon-btn sm" disabled={busy || !onDown} onClick={onDown} aria-label={t('packaging.extras.moveDown')} title={t('packaging.extras.moveDown')}>
            <ChevronDown size={15} />
          </button>
          <button type="button" className="icon-btn sm" disabled={busy} onClick={onRemove} aria-label={t('packaging.extras.remove')} title={t('packaging.extras.remove')}>
            <Trash2 size={14} />
          </button>
        </span>
      </div>
      <div className="ed-row">
        <Select<ExtraFormat>
          aria-label={t('packaging.extras.form')}
          value={x.format}
          disabled={busy}
          onChange={(format) => onChange({ format })}
          options={EXTRA_FORMATS.map((value) => ({ value, label: value === 'card' ? t('packaging.extras.card') : t(`packaging.editor.booklet.${value}`) }))}
        />
        {(x.format === 'booklet' || x.format === 'accordion') && <OpeningSelect value={x.opens} onChange={(opens) => onChange({ opens })} />}
        {x.format === 'card' && (
          <label className="ed-check">
            <input type="checkbox" checked={!x.singleSided} disabled={busy} onChange={(e) => onChange({ singleSided: !e.target.checked })} />
            <span>{t('packaging.extras.twoSided')}</span>
          </label>
        )}
        <button type="button" className="btn sm ghost" disabled={!first} onClick={onPreview}>
          <Eye size={14} /> {t('packaging.extras.preview')}
        </button>
      </div>
      {x.format !== 'card' && <FoldHint format={x.format} top={top} />}
      {x.kind === 'ticket' && <p className="faint ed-hint">{t('packaging.extras.ticketHint')}</p>}
      <PagesEditor
        albumId={albumId}
        initial={x.pages}
        sheet={extraSheet(x.format, first && first.width! / first.height!, top)}
        stacked={top}
        uncut
        pageLabel={paired ? (i) => t(i % 2 ? 'packaging.extras.back' : 'packaging.extras.front', { no: Math.floor(i / 2) + 1 }) : undefined}
        emptyHint={t('packaging.extras.empty')}
        add={(page) => api.addExtraPage(x.id, page.from!)}
        reorder={(ids) => api.reorderExtraPages(x.id, ids)}
        pick={(reply) => reply.extras?.find((y) => y.id === x.id)?.pages}
        onPages={onPages}
      />
    </motion.div>
  )
}
