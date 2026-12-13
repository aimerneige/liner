import { AnimatePresence, motion, Reorder } from 'motion/react'
import { AudioLines, Check, ChevronLeft, ChevronRight, Columns3, Crop, Disc3, GripVertical, ImagePlus, Plus, RotateCcw, RotateCw, Sparkles, Trash2, Type, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, nextDiscNo, sized, type AlbumDetail, type Asset, type BookletPage, type ExtraDisc, type Packaging, type SongKind } from '../api/client'
import { useT } from '../i18n'
import {
  guessAccompaniment,
  isAccompanimentTrack,
  isLikelyAccompaniment,
  sortAccompanimentCandidates,
  sortVocalCandidates,
} from '../lib/accompaniment'
import { markSongKind } from '../lib/songKind'
import { fmtTime } from '../lib/format'
import {
  CASE_TYPES,
  getCaseSpec,
  getCaseThicknessMm,
  getCaseType,
  getSpineHeightMm,
  getSpineWidthMm,
  MAX_CASE_THICKNESS_MM,
  MAX_SPINE_WIDTH_MM,
  MIN_CASE_THICKNESS_MM,
  MIN_SPINE_WIDTH_MM,
  THICKNESS_PRESETS,
} from '../packaging/album'
import { caseArt, DEFAULT_TRAY_COLOR, isTrayColor, resolveTray } from '../packaging/caseArt'
import { readCoverPalette } from '../packaging/coverPalette'
import { getArtworkCrop, type ArtworkCropResult, type ArtworkKind } from '../packaging/cropArtwork'
import { DISC_FORMATS } from '../packaging/disc'
import { artworkPalettes, artworkThemes, getCoverPalettes, getDiscArtwork } from '../packaging/generatedCover'
import {
  getCaseTypeLabel,
  getDiscFormatLabel,
  getPaletteLabel,
  getThemeLabel,
  getThicknessPresetLabel,
} from '../packaging/labels'
import { packAlbum } from '../packaging/liner'
import { getObiDimensions, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import { readArtwork } from '../packaging/readArtwork'
import type { CaseType } from '../packaging/types'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import './editor.css'
import { dataBlob, useCropper } from './useCropper'

export interface EditorSection {
  id: string
  titleKey:
    | 'packaging.editor.sections.meta'
    | 'packaging.editor.sections.art'
    | 'packaging.editor.sections.pack'
    | 'packaging.editor.sections.booklet'
    | 'packaging.editor.sections.lyrics'
    | 'packaging.editor.sections.acc'
    | 'packaging.editor.sections.kinds'
}

export const EDITOR_SECTIONS: EditorSection[] = [
  { id: 'ed-meta', titleKey: 'packaging.editor.sections.meta' },
  { id: 'ed-art', titleKey: 'packaging.editor.sections.art' },
  { id: 'ed-pack', titleKey: 'packaging.editor.sections.pack' },
  { id: 'ed-booklet', titleKey: 'packaging.editor.sections.booklet' },
  { id: 'ed-lyrics', titleKey: 'packaging.editor.sections.lyrics' },
  { id: 'ed-kinds', titleKey: 'packaging.editor.sections.kinds' },
  { id: 'ed-acc', titleKey: 'packaging.editor.sections.acc' },
]

interface Props {
  album: AlbumDetail
  onChanged: (a: AlbumDetail) => void
}

/** every editable part of an album, as sections of the edit page */
export function AlbumEditor({ album, onChanged }: Props) {
  const t = useT()
  const refresh = async () => {
    const fresh = await api.album(album.id)
    usePlayer.getState().syncCovers(fresh.discs.flatMap((d) => d.tracks))
    onChanged(fresh)
  }
  const parts: Record<string, React.ReactNode> = {
    'ed-meta': <MetaForm album={album} onSaved={refresh} />,
    'ed-art': <ArtworkSlots album={album} onChanged={refresh} />,
    'ed-pack': <PackagingForm album={album} onChanged={onChanged} />,
    'ed-booklet': <BookletEditor album={album} onChanged={(booklet) => onChanged({ ...album, booklet })} />,
    'ed-lyrics': <LyricsTools album={album} onChanged={refresh} />,
    'ed-kinds': <KindTools album={album} onChanged={refresh} />,
    'ed-acc': <AccompanimentTools album={album} onChanged={refresh} />,
  }
  return (
    <div className="editor">
      {EDITOR_SECTIONS.map((s) => (
        <section key={s.id} id={s.id} className="ed-card">
          <h2 className="ed-card-title">{t(s.titleKey)}</h2>
          {parts[s.id]}
        </section>
      ))}
    </div>
  )
}

function MetaForm({ album, onSaved }: { album: AlbumDetail; onSaved: () => Promise<void> }) {
  const t = useT()
  const o = album.original
  const [f, setF] = useState({
    title: album.name !== o.name ? album.name : '',
    artist: album.artist !== o.artist ? album.artist : '',
    year: album.year && album.year !== o.year ? String(album.year) : '',
    genre: album.genre && album.genre !== o.genre ? album.genre : '',
    color: album.color ?? '',
    ink: album.ink ?? '',
    notes: album.notes,
    obiText: album.obiText,
  })
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  const save = async () => {
    setSaving(true)
    try {
      await api.saveAlbumMeta(album.id, { ...f, year: Number(f.year) || 0 })
      await onSaved()
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ed-grid">
      <p className="faint ed-hint">{t('packaging.editor.meta.hint')}</p>
      <label className="field span2">
        {t('packaging.editor.meta.albumTitle')}
        <input className="input" value={f.title} onChange={set('title')} placeholder={o.name} />
      </label>
      <label className="field span2">
        {t('packaging.editor.meta.artist')}
        <input className="input" value={f.artist} onChange={set('artist')} placeholder={o.artist} />
      </label>
      <label className="field">
        {t('packaging.editor.meta.year')}
        <input className="input" value={f.year} onChange={set('year')} placeholder={o.year ? String(o.year) : ''} inputMode="numeric" />
      </label>
      <label className="field">
        {t('packaging.editor.meta.genre')}
        <input className="input" value={f.genre} onChange={set('genre')} placeholder={o.genre} />
      </label>
      <label className="field">
        {t('packaging.editor.meta.caseColor')}
        <ColorInput value={f.color} onChange={(v) => setF({ ...f, color: v })} />
      </label>
      <label className="field">
        {t('packaging.editor.meta.spineInk')}
        <ColorInput value={f.ink} onChange={(v) => setF({ ...f, ink: v })} />
      </label>
      <label className="field span2">
        {t('packaging.editor.meta.obiText')}
        <input className="input" value={f.obiText} onChange={set('obiText')} placeholder={t('packaging.editor.meta.obiPlaceholder')} />
      </label>
      <label className="field span2">
        {t('packaging.editor.meta.linerNotes')}
        <textarea className="textarea" style={{ fontFamily: 'var(--font)', fontSize: 14 }} rows={4} value={f.notes} onChange={set('notes')} />
      </label>
      <div className="span2" style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn primary" onClick={() => void save()} disabled={saving}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('packaging.editor.meta.saveInfo')}
        </button>
      </div>
    </div>
  )
}

function ColorInput({ value, onChange, defaultColor }: { value: string; onChange: (v: string) => void; defaultColor?: string }) {
  const t = useT()
  const [draft, setDraft] = useState<string>()
  const change = (v: string) => {
    // Keep partial hex edits local for fields that require an opaque colour.
    if (defaultColor && !isTrayColor(v)) {
      setDraft(v)
      return
    }
    setDraft(undefined)
    onChange(v)
  }
  return (
    <div className="ed-color">
      <input type="color" value={value || '#444444'} onChange={(e) => change(e.target.value)} />
      <input
        className="input"
        value={draft ?? value}
        onChange={(e) => change(e.target.value)}
        onBlur={() => setDraft(undefined)}
        placeholder={defaultColor ?? t('packaging.editor.meta.auto')}
      />
      {value && value !== defaultColor && (
        <button type="button" className="icon-btn sm" onClick={() => change(defaultColor ?? '')} aria-label={t('common.actions.clear')}>
          <X size={14} />
        </button>
      )}
    </div>
  )
}

interface SlotDef {
  key: string
  kind: Asset['kind']
  crop: ArtworkKind
  label: string
  ratio: string
  preview: string
  disc?: number
  round?: boolean
  asset?: Asset
}

function ArtworkSlots({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const [busy, setBusy] = useState<string | null>(null)
  const unfoldedInput = useRef<HTMLInputElement>(null)
  const [crop, cropper] = useCropper()
  const pack = useMemo(() => packAlbum(album), [album])
  const spec = useMemo(() => getCaseSpec(pack), [pack])
  const art = useMemo(() => caseArt(pack), [pack])
  const find = (kind: Asset['kind'], disc?: number) => album.assets.find((a) => a.kind === kind && (disc === undefined || a.discNo === disc))
  const spineRatio = `${getSpineWidthMm(pack)} / ${getSpineHeightMm(pack)}`
  const coverRatio = `${spec.coverAspect[0]} / ${spec.coverAspect[1]}`
  const backRatio = `${spec.backAspect[0]} / ${spec.backAspect[1]}`
  const obi = art.obi

  const defs: Omit<SlotDef, 'asset'>[] = [
    { key: 'cover', kind: 'cover', crop: 'cover', label: t('packaging.editor.art.slotCover'), ratio: coverRatio, preview: sized(album.coverUrl, 400) ?? '' },
    { key: 'booklet_back', kind: 'booklet_back', crop: 'bookletBack', label: t('packaging.editor.art.slotBookletBack'), ratio: '1', preview: art.insideFrontCover },
    { key: 'back', kind: 'back', crop: 'back', label: t('packaging.editor.art.slotBack'), ratio: backRatio, preview: art.backInlay },
    { key: 'back_inside', kind: 'back_inside', crop: 'backInside', label: t('packaging.editor.art.slotBackInside'), ratio: backRatio, preview: art.innerInlay },
    { key: 'spine', kind: 'spine', crop: 'spine', label: t('packaging.editor.art.slotSpine'), ratio: spineRatio, preview: art.spineInlay },
    ...(spec.hasPlasticShell
      ? [{ key: 'spine_right', kind: 'spine_right' as const, crop: 'rightSpine' as const, label: t('packaging.editor.art.slotSpineRight'), ratio: spineRatio, preview: art.rightSpineInlay }]
      : []),
    ...(obi
      ? [
          {
            key: 'obi',
            kind: 'obi' as const,
            crop: 'obi' as const,
            label: t('packaging.editor.art.slotObi'),
            ratio: `${obi.backMm + obi.depthMm + obi.frontMm} / ${obi.heightMm}`,
            preview: obi.url,
          },
        ]
      : []),
    ...(pack.discs ?? []).map((d, i) => {
      const no = album.discs[i]?.no ?? i + 1
      return {
        key: 'disc' + no,
        kind: 'disc' as const,
        crop: 'disc' as const,
        label:
          (album.discs.length > 1 ? t('packaging.editor.art.slotDiscNo', { no }) : t('packaging.editor.art.slotDisc')) +
          (d.format && d.format !== 'cd' ? ` · ${d.format.toUpperCase()}` : ''),
        ratio: '1',
        round: true,
        disc: no,
        preview: getDiscArtwork(pack, d),
      }
    }),
  ]
  const slots: SlotDef[] = defs.map((s) => ({ ...s, asset: find(s.kind, s.disc) }))

  const savePack = (patch: Packaging) => api.savePackaging(album.id, { ...album.packaging, ...patch })
  const isCoverFill = (s: SlotDef) => s.kind === 'disc' && !s.asset && !!album.packaging?.discCoverFill?.[String(s.disc ?? 1)] && !!album.coverUrl
  const setDiscCoverFill = (discNo: number, on: boolean) => {
    const next = { ...album.packaging?.discCoverFill }
    if (on) next[String(discNo)] = true
    else delete next[String(discNo)]
    return savePack({ discCoverFill: Object.keys(next).length ? next : undefined })
  }

  const applyUnfoldedResult = async (res: ArtworkCropResult) => {
    const u = res.unfolded
    if (!u) return
    await api.uploadAsset(album.id, 'back', await dataBlob(u.back))
    await api.uploadAsset(album.id, 'spine', await dataBlob(u.spine))
    if (u.rightSpine) {
      await api.uploadAsset(album.id, 'spine_right', await dataBlob(u.rightSpine))
    }
    const packPatch: Packaging = {
      spineWidthMm: u.spineWidthMm,
      ...(u.caseThicknessMm !== undefined ? { caseThicknessMm: u.caseThicknessMm } : {}),
    }
    if (u.cover) {
      await api.uploadAsset(album.id, 'cover', await dataBlob(u.cover))
      const p = await readCoverPalette(u.cover).catch(() => null)
      if (p) packPatch.coverSwatches = p.swatches
    }
    await savePack(packPatch)
    await onChanged()
    toast(t('packaging.editor.art.unfoldedSuccess'), 'success')
  }

  const uploadUnfoldedSheet = async (file: File) => {
    setBusy('__unfolded__')
    try {
      const source = await readArtwork(file)
      setBusy(null)
      const defaultMode = spec.hasPlasticShell ? 'inlay' : 'jacket'
      const res = await crop({
        source,
        name: file.name,
        profile: getArtworkCrop('back', pack),
        albumContext: pack,
        unfoldedMode: defaultMode,
        allowUnfolded: true,
      })
      if (!res?.unfolded) return
      setBusy('__unfolded__')
      await applyUnfoldedResult(res)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const processSlotSource = async (s: SlotDef, source: string, name: string) => {
    const res = await crop({
      source,
      name,
      kind: s.crop,
      profile: getArtworkCrop(s.crop, pack),
      albumContext: pack,
      resizeWidth: s.kind === 'spine' || s.kind === 'spine_right',
      obi: s.kind === 'obi' ? pack : undefined,
      allowUnfolded: s.kind === 'back' || s.kind === 'spine' || s.kind === 'spine_right' || s.kind === 'cover',
    })
    if (!res) return
    setBusy(s.key)
    if (res.unfolded) {
      await applyUnfoldedResult(res)
      return
    }
    await api.uploadAsset(album.id, s.kind, await dataBlob(res.source), s.disc)
    if (s.kind === 'disc' && album.packaging?.discCoverFill?.[String(s.disc ?? 1)]) {
      await setDiscCoverFill(s.disc ?? 1, false)
    }
    const patch: Packaging = {}
    if (res.spineWidthMm !== undefined) patch.spineWidthMm = res.spineWidthMm
    if (res.caseThicknessMm !== undefined) patch.caseThicknessMm = res.caseThicknessMm
    if (res.obiDimensions !== undefined) patch.obiDimensions = res.obiDimensions
    if (s.kind === 'cover') {
      const p = await readCoverPalette(res.source).catch(() => null)
      if (p) patch.coverSwatches = p.swatches
    }
    if (Object.keys(patch).length) await savePack(patch)
    await onChanged()
  }

  const upload = async (s: SlotDef, file: File) => {
    setBusy(s.key)
    try {
      const source = await readArtwork(file)
      setBusy(null)
      await processSlotSource(s, source, file.name)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const recrop = async (s: SlotDef) => {
    if (!s.asset) return
    setBusy(s.key)
    try {
      const blob = await (await fetch(s.asset.url)).blob()
      const file = new File([blob], `${s.kind}.png`, { type: blob.type || 'image/png' })
      const source = await readArtwork(file)
      setBusy(null)
      await processSlotSource(s, source, t('packaging.editor.art.recropName', { label: s.label }))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const turnCover = async (by: 90 | -90) => {
    setBusy('cover')
    try {
      const next = (((album.packaging?.coverRotation ?? 0) + by + 360) % 360) as NonNullable<Packaging['coverRotation']>
      await savePack({ coverRotation: next || undefined })
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const useCoverForDisc = async (s: SlotDef) => {
    if (s.kind !== 'disc' || !album.coverUrl) return
    setBusy(s.key)
    try {
      if (s.asset) await api.deleteAsset(s.asset.id)
      await setDiscCoverFill(s.disc ?? 1, true)
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const remove = async (s: SlotDef) => {
    if (!s.asset && !isCoverFill(s)) return
    setBusy(s.key)
    try {
      if (s.asset) await api.deleteAsset(s.asset.id)
      else await setDiscCoverFill(s.disc ?? 1, false)
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="ed-art-head">
        <p className="faint ed-hint">{t('packaging.editor.art.hint')}</p>
        <button
          type="button"
          className="btn sm"
          disabled={busy !== null}
          onClick={() => unfoldedInput.current?.click()}
          title={t('packaging.editor.art.unfoldedTitle')}
        >
          {busy === '__unfolded__' ? <span className="spinner" /> : <Columns3 size={14} />} {t('packaging.editor.art.unfoldedBtn')}
        </button>
        <input
          ref={unfoldedInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void uploadUnfoldedSheet(f)
          }}
        />
      </div>
      <div className="ed-slots">
        {slots.map((s) => {
          const coverFill = isCoverFill(s)
          return (
            <Slot
              key={s.key}
              label={s.label}
              ratio={s.ratio}
              round={s.round}
              url={s.preview}
              custom={!!s.asset}
              coverFill={coverFill}
              generated={!s.asset && !coverFill && s.kind !== 'cover'}
              busy={busy === s.key}
              turned={s.kind === 'cover' && !!album.packaging?.coverRotation}
              onTurn={s.kind === 'cover' && album.coverUrl ? (by) => void turnCover(by) : undefined}
              onFile={(f) => void upload(s, f)}
              onRecrop={s.asset ? () => void recrop(s) : undefined}
              onUseCover={s.kind === 'disc' && album.coverUrl && !coverFill ? () => void useCoverForDisc(s) : undefined}
              onRemove={s.asset || coverFill ? () => void remove(s) : undefined}
            />
          )
        })}
      </div>
      {cropper}
    </>
  )
}

function Slot(p: {
  label: string
  ratio: string
  round?: boolean
  url?: string
  custom: boolean
  coverFill?: boolean
  generated: boolean
  busy: boolean
  /** the cover is printed sideways: shown upright except in the cabinet */
  turned?: boolean
  onTurn?: (by: 90 | -90) => void
  onFile: (f: File) => void
  onRecrop?: () => void
  onUseCover?: () => void
  onRemove?: () => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div className="ed-slot">
      <div
        className={'ed-slot-art' + (p.round ? ' round' : '') + (p.coverFill ? ' cover-fill' : '') + (over ? ' over' : '') + (eval1(p.ratio) < 0.6 ? ' tall' : '')}
        style={{ aspectRatio: p.ratio }}
        onClick={() => input.current?.click()}
        title={t('packaging.editor.art.slotTitle')}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files[0]
          if (f) p.onFile(f)
        }}
      >
        {p.url ? <img src={p.url} alt="" /> : <Upload size={18} />}
        <span className="ed-slot-up">
          <Crop size={15} /> {t('packaging.editor.art.uploadAndCrop')}
        </span>
        {p.busy && (
          <div className="ed-slot-busy">
            <span className="spinner" />
          </div>
        )}
      </div>
      <div className="ed-slot-foot">
        <span>{p.label}</span>
        {p.custom && <span className="chip accent">{t('packaging.editor.art.uploaded')}</span>}
        {p.coverFill && <span className="chip accent">{t('packaging.editor.art.usingCover')}</span>}
        {p.generated && <span className="chip">{t('packaging.editor.art.autoGenerated')}</span>}
        {p.onRecrop && (
          <button
            className="icon-btn sm"
            onClick={p.onRecrop}
            aria-label={t('packaging.editor.art.recrop')}
            title={t('packaging.editor.art.recropTitle')}
          >
            <Crop size={13} />
          </button>
        )}
        {p.onRemove && (
          <button
            className="icon-btn sm"
            onClick={p.onRemove}
            aria-label={t('packaging.editor.art.deleteRestore')}
            title={t('packaging.editor.art.deleteRestore')}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
      {p.onTurn && (
        <div className="ed-slot-turn" title={t('packaging.editor.art.uprightTitle')}>
          <button type="button" className="icon-btn sm" onClick={() => p.onTurn?.(-90)} disabled={p.busy} aria-label={t('packaging.editor.art.uprightCcw')}>
            <RotateCcw size={13} />
          </button>
          <span>{t(p.turned ? 'packaging.editor.art.uprightOn' : 'packaging.editor.art.upright')}</span>
          <button type="button" className="icon-btn sm" onClick={() => p.onTurn?.(90)} disabled={p.busy} aria-label={t('packaging.editor.art.uprightCw')}>
            <RotateCw size={13} />
          </button>
        </div>
      )}
      {p.onUseCover && (
        <button
          type="button"
          className="btn ghost sm ed-slot-cover"
          onClick={p.onUseCover}
          disabled={p.busy}
          title={t('packaging.editor.art.useCoverFillTitle')}
        >
          <Disc3 size={13} /> {t('packaging.editor.art.useCoverFill')}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) p.onFile(f)
        }}
      />
    </div>
  )
}

/** "a / b" → a/b */
const eval1 = (ratio: string) => {
  const [a, b = '1'] = ratio.split('/')
  return Number(a) / Number(b)
}

/**
 * Discs in the case that Navidrome has no audio for (a bonus DVD / BD): they
 * get a tray, a label slot under Artwork and a page in the case, but no tracks.
 */
function ExtraDiscs({
  album,
  set,
  onChanged,
}: {
  album: AlbumDetail
  set: (patch: Packaging) => void
  onChanged: (a: AlbumDetail) => void
}) {
  const t = useT()
  const extras = album.packaging?.extraDiscs ?? []
  const audioNos = new Set(album.discs.filter((d) => !d.extra).map((d) => d.no))
  const save = (list: ExtraDisc[]) => set({ extraDiscs: list.length ? list : undefined })
  const patch = (no: number, change: Partial<ExtraDisc>) => save(extras.map((x) => (x.no === no ? { ...x, ...change } : x)))
  const remove = async (no: number) => {
    const label = album.assets.find((a) => a.kind === 'disc' && a.discNo === no)
    save(extras.filter((x) => x.no !== no))
    if (!label) return
    try {
      await api.deleteAsset(label.id)
      const fresh = await api.album(album.id)
      onChanged({ ...fresh, packaging: { ...album.packaging, extraDiscs: extras.filter((x) => x.no !== no) } })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (
    <div className="span2 ed-extra">
      <div className="ed-extra-head">
        {t('packaging.extraDisc.section')}
        <small className="faint">{t('packaging.extraDisc.hint')}</small>
      </div>
      {extras.map((x) => (
        <div key={x.no} className="ed-extra-row">
          <span className="disc-badge">DISC {x.no}</span>
          <select
            className="select"
            value={x.format}
            onChange={(e) => patch(x.no, { format: e.target.value as ExtraDisc['format'] })}
            aria-label={t('packaging.editor.pack.discFormatNo', { no: x.no })}
          >
            {DISC_FORMATS.map((f) => (
              <option key={f} value={f}>
                {getDiscFormatLabel(f, t)}
              </option>
            ))}
          </select>
          <input
            className="input"
            value={x.title ?? ''}
            placeholder={t('packaging.extraDisc.title')}
            onChange={(e) => patch(x.no, { title: e.target.value || undefined })}
          />
          <button className="icon-btn sm" onClick={() => void remove(x.no)} aria-label={t('packaging.extraDisc.remove')} title={t('packaging.extraDisc.remove')}>
            <Trash2 size={14} />
          </button>
          {audioNos.has(x.no) && <small className="ed-extra-warn">{t('packaging.extraDisc.conflict', { no: x.no })}</small>}
        </div>
      ))}
      <div className="ed-extra-add">
        {(['bd', 'dvd'] as const).map((f) => (
          <button key={f} className="btn sm" onClick={() => save([...extras, { no: nextDiscNo(album), format: f }])}>
            <Plus size={13} /> {t('packaging.extraDisc.add', { format: f.toUpperCase() })}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Case type, variable outer thickness, tray material, OBI, spine width, disc formats & generated artwork theme. */
function PackagingForm({ album, onChanged }: { album: AlbumDetail; onChanged: (a: AlbumDetail) => void }) {
  const t = useT()
  const p = album.packaging ?? {}
  const timer = useRef(0)
  const pack = useMemo(() => packAlbum(album), [album])
  const caseType = getCaseType(pack)
  const spec = getCaseSpec(pack)
  const thicknessMm = getCaseThicknessMm(pack)
  const spineMm = getSpineWidthMm(pack)
  const tray = resolveTray(pack)
  const swatches = p.coverSwatches
  const hasObiScan = album.assets.some((a) => a.kind === 'obi')
  const dims = getObiDimensions(pack)

  // update the case at once, save a moment later (sliders send many changes)
  const set = (patch: Packaging) => {
    const next = { ...p, ...patch }
    onChanged({ ...album, packaging: next })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(
      () => void api.savePackaging(album.id, next).catch((e) => toast((e as Error).message, 'error')),
      350,
    )
  }

  const selectCaseType = (nextType: CaseType) => {
    const nextSpec = getCaseSpec({ caseType: nextType })
    // 切换盒型时重置为该盒型的标准默认厚度（保留已上传侧脊的显式宽度，若为纸盒则同步）
    const patch: Packaging = {
      caseType: nextType === 'jewel' ? undefined : nextType,
      caseThicknessMm: undefined,
    }
    if (!nextSpec.hasPlasticShell) {
      patch.spineWidthMm = undefined
    }
    set(patch)
  }

  const changeThickness = (mm: number | undefined) => {
    if (mm === undefined) {
      set({ caseThicknessMm: undefined, ...(!spec.hasPlasticShell ? { spineWidthMm: undefined } : {}) })
      return
    }
    const rounded = Math.round(mm * 10) / 10
    set({
      caseThicknessMm: rounded,
      // 纸盒 / 纸套没有独立塑料外壳，外盒厚度即侧脊宽度
      ...(!spec.hasPlasticShell ? { spineWidthMm: rounded } : {}),
    })
  }

  const palettes = [...getCoverPalettes(swatches), ...artworkPalettes]

  return (
    <div className="ed-pack">
      <div className="field span2">
        {t('packaging.editor.pack.caseType')}
        <div className="ed-case-types">
          {CASE_TYPES.map((ct) => {
            const info = getCaseTypeLabel(ct, t)
            return (
              <button
                key={ct}
                type="button"
                className={'ed-case-type' + (caseType === ct ? ' on' : '')}
                onClick={() => selectCaseType(ct)}
              >
                <b>{info.name}</b>
                <small>{info.desc}</small>
              </button>
            )
          })}
        </div>
      </div>

      <div className="field span2">
        <div className="ed-field-head">
          <span>{t('packaging.editor.pack.caseThickness')}</span>
          <div className="ed-thickness-presets">
            <button
              type="button"
              className={'crop-preset-chip' + (p.caseThicknessMm === undefined ? ' on' : '')}
              onClick={() => changeThickness(undefined)}
              title={t('packaging.editor.pack.caseDefaultTitle')}
            >
              {t('packaging.editor.pack.caseDefault')}
            </button>
            {THICKNESS_PRESETS.map((preset) => {
              const info = getThicknessPresetLabel(preset.id, t)
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={'crop-preset-chip' + (p.caseThicknessMm !== undefined && Math.abs(thicknessMm - preset.mm) < 0.15 ? ' on' : '')}
                  title={info.hint}
                  onClick={() => changeThickness(preset.mm)}
                >
                  {info.label}
                </button>
              )
            })}
          </div>
        </div>
        <MmRange value={thicknessMm} min={MIN_CASE_THICKNESS_MM} max={MAX_CASE_THICKNESS_MM} step={0.1} onChange={(v) => changeThickness(v)} />
      </div>

      {spec.hasPlasticShell && (
        <div className="field span2">
          <div className="ed-field-head">
            <span>{t('packaging.editor.pack.spinePaperWidth')}</span>
            {p.spineWidthMm !== undefined && (
              <button type="button" className="crop-preset-chip" onClick={() => set({ spineWidthMm: undefined })}>
                {t('packaging.editor.pack.autoMm', { mm: spec.defaultSpinePaperMm })}
              </button>
            )}
          </div>
          <MmRange value={spineMm} min={MIN_SPINE_WIDTH_MM} max={MAX_SPINE_WIDTH_MM} step={0.1} onChange={(v) => set({ spineWidthMm: v })} />
        </div>
      )}

      {caseType !== 'sleeve' && (
        <>
          <div className="field">
            {t('packaging.editor.pack.trayType')}
            <div className="seg ed-tray-type" role="group" aria-label={t('packaging.editor.pack.trayType')}>
              {(['clear', 'solid'] as const).map((trayType) => (
                <button
                  key={trayType}
                  type="button"
                  aria-pressed={tray.trayType === trayType}
                  className={tray.trayType === trayType ? 'on' : ''}
                  onClick={() => set({ ...tray, trayType, trayStyle: undefined })}
                >
                  {t(trayType === 'clear' ? 'packaging.editor.pack.trayClear' : 'packaging.editor.pack.traySolid')}
                </button>
              ))}
            </div>
          </div>
          {tray.trayType === 'solid' && (
            <label className="field">
              {t('packaging.editor.pack.trayColor')}
              <ColorInput
                value={tray.trayColor}
                defaultColor={DEFAULT_TRAY_COLOR}
                onChange={(trayColor) => set({ ...tray, trayColor, trayStyle: undefined })}
              />
            </label>
          )}
        </>
      )}

      <div className="field span2">
        {t('packaging.editor.pack.palette')}
        <div className="ed-swatches">
          <button
            className={'ed-swatch' + (!p.artworkPalette ? ' on' : '')}
            onClick={() => set({ artworkPalette: undefined })}
            title={t('packaging.editor.pack.paletteAutoTitle')}
          >
            <span style={{ background: `linear-gradient(135deg, ${pack.color} 55%, ${pack.ink} 55%)` }} />
            {t('packaging.editor.meta.auto')}
          </button>
          {palettes.map((x) => (
            <button key={x.id} className={'ed-swatch' + (p.artworkPalette === x.id ? ' on' : '')} onClick={() => set({ artworkPalette: x.id })}>
              <span style={{ background: `linear-gradient(135deg, ${x.color} 55%, ${x.ink} 55% 75%, ${x.accent} 75%)` }} />
              {getPaletteLabel(x.id, t)}
            </button>
          ))}
          {!swatches?.length && <span className="faint ed-mini">{t('packaging.editor.pack.paletteCoverHint')}</span>}
        </div>
      </div>

      <label className="field">
        {t('packaging.editor.pack.artworkTheme')}
        <select className="select" value={p.artworkTheme ?? ''} onChange={(e) => set({ artworkTheme: e.target.value || undefined })}>
          <option value="">{t('packaging.editor.pack.autoMatch')}</option>
          {artworkThemes.map((th) => (
            <option key={th} value={th}>
              {getThemeLabel(th, t)}
            </option>
          ))}
        </select>
      </label>

      {album.discs.filter((d) => !d.extra).map((d) => (
        <label className="field" key={d.no}>
          {album.discs.length > 1 ? t('packaging.editor.pack.discFormatNo', { no: d.no }) : t('packaging.editor.pack.discFormat')}
          <select
            className="select"
            value={p.discFormats?.[d.no] ?? 'cd'}
            onChange={(e) => {
              const f = { ...p.discFormats }
              if (e.target.value === 'cd') delete f[d.no]
              else f[d.no] = e.target.value
              set({ discFormats: Object.keys(f).length ? f : undefined })
            }}
          >
            {DISC_FORMATS.map((f) => (
              <option key={f} value={f}>
                {getDiscFormatLabel(f, t)}
              </option>
            ))}
          </select>
        </label>
      ))}

      <ExtraDiscs album={album} set={set} onChanged={onChanged} />

      <label className="ed-check span2">
        <input type="checkbox" checked={!!p.obiEnabled} onChange={(e) => set({ obiEnabled: e.target.checked })} />
        <span>
          {t('packaging.editor.pack.obiSash')}
          <small className="faint">{t('packaging.editor.pack.obiDesc', { mm: thicknessMm.toFixed(1) })}</small>
        </span>
      </label>
      {p.obiEnabled && (
        <div className="span2 ed-obi">
          {hasObiScan ? (
            <span className="faint ed-mini">
              {t('packaging.editor.pack.obiScanSummary', {
                front: dims.frontWidthMm.toFixed(1),
                spine: dims.spineWidthMm.toFixed(1),
                back: dims.backWidthMm.toFixed(1),
                height: dims.heightMm.toFixed(1),
              })}
            </span>
          ) : (
            <>
              <div className="field">
                {t('packaging.editor.pack.frontFlap')}
                <MmRange
                  value={dims.frontWidthMm}
                  {...OBI_DIMENSION_LIMITS.frontWidthMm}
                  onChange={(v) => set({ obiDimensions: { ...p.obiDimensions, frontWidthMm: v } })}
                />
              </div>
              <div className="field">
                {t('packaging.editor.pack.backFlap')}
                <MmRange
                  value={dims.backWidthMm}
                  {...OBI_DIMENSION_LIMITS.backWidthMm}
                  onChange={(v) => set({ obiDimensions: { ...p.obiDimensions, backWidthMm: v } })}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function MmRange({
  value,
  min,
  max,
  step = 0.5,
  onChange,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  return (
    <div className="ed-range">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <input
        type="number"
        className="ed-range-num"
        min={min}
        max={max}
        step={step}
        value={Math.round(value * 10) / 10}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)))
        }}
      />
      <small className="faint">mm</small>
    </div>
  )
}

function BookletEditor({ album, onChanged }: { album: AlbumDetail; onChanged: (b: BookletPage[]) => void }) {
  const t = useT()
  const [pages, setPages] = useState(album.booklet)
  const [busy, setBusy] = useState(false)
  const [crop, cropper] = useCropper()
  const [editing, setEditing] = useState<number | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const orderTimer = useRef(0)
  const pack = useMemo(() => packAlbum(album), [album])
  const multiDisc = album.discs.length > 1
  const tracks = useMemo(
    () =>
      album.discs.flatMap((d) =>
        d.tracks.map((t) => ({
          id: t.id,
          label: `${multiDisc ? `${d.no}-` : ''}${t.track}. ${t.title}`,
        })),
      ),
    [album.discs, multiDisc],
  )

  const apply = (b: BookletPage[]) => {
    setPages(b)
    onChanged(b)
  }
  const run = async (fn: () => Promise<{ booklet: BookletPage[] }>) => {
    setBusy(true)
    try {
      apply((await fn()).booklet)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const addImages = async (list: FileList) => {
    const files = Array.from(list)
    setBusy(true)
    try {
      let last: BookletPage[] = pages
      let added = 0
      for (const [i, f] of files.entries()) {
        const res = await crop({
          source: await readArtwork(f),
          name: f.name,
          kind: 'page',
          profile: getArtworkCrop('page', pack),
          albumContext: pack,
          current: i + 1,
          total: files.length,
        })
        if (!res) continue
        last = (await api.addBookletPage(album.id, { file: await dataBlob(res.source) })).booklet
        apply(last)
        added++
      }
      if (added) toast(t('packaging.editor.booklet.addedPages', { count: added }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  /** asks first: an uploaded scan is gone for good once deleted */
  const remove = (p: BookletPage) => {
    const no = pages.findIndex((x) => x.id === p.id) + 1
    if (!confirm(t('packaging.editor.booklet.deleteConfirm', { no }))) return false
    if (editing === p.id) setEditing(null)
    void run(() => api.deleteBookletPage(p.id))
    return true
  }

  const reorder = (next: BookletPage[]) => {
    setPages(next)
    clearTimeout(orderTimer.current)
    orderTimer.current = window.setTimeout(
      () =>
        void api
          .reorderBooklet(
            album.id,
            next.map((p) => p.id),
          )
          .then((r) => onChanged(r.booklet))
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
        <button
          className="btn sm"
          onClick={() =>
            void run(() =>
              api.addBookletPage(album.id, {
                title: t('packaging.editor.booklet.defaultTitle'),
                text: t('packaging.editor.booklet.defaultText'),
              }),
            )
          }
          disabled={busy}
        >
          <Type size={14} /> {t('packaging.editor.booklet.addText')}
        </button>
        {busy && <span className="spinner" />}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void addImages(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {!pages.length && <p className="faint ed-hint">{t('packaging.editor.booklet.emptyHint')}</p>}
      {cropper}
      <Reorder.Group axis="y" values={pages} onReorder={reorder} className="ed-pages">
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
                <img src={p.imageUrl} alt="" className="ed-page-thumb" draggable={false} />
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
                <div className="ed-page-title">{p.title || (p.imageUrl ? t('packaging.editor.booklet.imagePage') : t('packaging.editor.booklet.textPage'))}</div>
                <div className="faint ed-page-text">{p.text || t('packaging.editor.booklet.clickToAddText')}</div>
              </div>
            )}
            {tracks.length > 0 && editing !== p.id && (
              <select
                className="select ed-page-song"
                aria-label={t('packaging.editor.booklet.bindSong')}
                title={t('packaging.editor.booklet.bindSongTitle')}
                value={p.songId ?? ''}
                disabled={busy}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => void run(() => api.updateBookletPage(p.id, { songId: e.target.value }))}
              >
                <option value="">{t('packaging.editor.booklet.unbound')}</option>
                {tracks.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.label}
                  </option>
                ))}
              </select>
            )}
            <button
              className="icon-btn sm ed-page-del"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => remove(p)}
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
        onDelete={(p) => {
          // stay in the viewer on the neighbouring scan
          const images = pages.filter((x) => x.imageUrl)
          const at = images.findIndex((x) => x.id === p.id)
          const near = images[at + 1] ?? images[at - 1]
          if (remove(p)) setViewing(near?.id ?? null)
        }}
      />
    </div>
  )
}

/** Full-size view of the uploaded booklet scans, with paging and delete. */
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

function LyricsTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  // marked accompaniments / instrumentals have no lyrics to match
  const total = album.discs.reduce((n, d) => n + d.tracks.filter((tr) => !tr.kind).length, 0)
  const have = album.discs.reduce((n, d) => n + d.tracks.filter((tr) => tr.hasLyrics).length, 0)
  const run = async (overwrite: boolean) => {
    setBusy(true)
    try {
      const r = await api.autoAlbumLyrics(album.id, overwrite)
      const saved = r.results.filter((x) => x.status === 'saved').length
      toast(t('packaging.editor.lyrics.matchedCount', { count: saved }), saved ? 'success' : 'info')
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <p className="muted" style={{ fontSize: 13.5, margin: '0 0 10px' }}>
        {t('packaging.editor.lyrics.summary', { have, total })}
      </p>
      <div className="ed-row">
        <button className="btn sm" onClick={() => void run(false)} disabled={busy}>
          {busy ? <span className="spinner" /> : <Sparkles size={14} />} {t('packaging.editor.lyrics.matchMissing')}
        </button>
        <button
          className="btn sm ghost"
          onClick={() => confirm(t('packaging.editor.lyrics.rematchConfirm')) && void run(true)}
          disabled={busy}
        >
          <Plus size={14} /> {t('packaging.editor.lyrics.rematchAll')}
        </button>
      </div>
    </div>
  )
}

const KIND_OPTIONS = [
  ['', 'player.songKind.normal'],
  ['accompaniment', 'player.songKind.accompaniment'],
  ['instrumental', 'player.songKind.instrumental'],
] as const

function KindTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const tracks = useMemo(() => album.discs.flatMap((d) => d.tracks), [album])
  const [busyId, setBusyId] = useState<string | null>(null)
  const marked = tracks.filter((tr) => tr.kind).length

  const setKind = async (songId: string, kind: SongKind | '') => {
    setBusyId(songId)
    try {
      if (await markSongKind({ id: songId }, kind)) await onChanged()
    } finally {
      setBusyId(null)
    }
  }

  const suggest = async () => {
    const likely = tracks.filter((tr) => !tr.kind && (tr.isAccompaniment || isLikelyAccompaniment(tr.title)))
    if (!likely.length) {
      toast(t('packaging.editor.kinds.suggestNone'))
      return
    }
    setBusyId('__suggest__')
    try {
      for (const tr of likely) await api.setSongKind(tr.id, 'accompaniment')
      for (const tr of likely) usePlayer.getState().patchSong(tr.id, { kind: 'accompaniment', hasLyrics: false })
      if (likely.some((tr) => tr.id === usePlayer.getState().current()?.id)) await usePlayer.getState().reloadLyrics()
      toast(t('packaging.editor.kinds.suggested', { count: likely.length }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      await onChanged()
      setBusyId(null)
    }
  }

  return (
    <div className="ed-acc">
      <p className="muted" style={{ fontSize: 13.5, margin: '0 0 10px' }}>
        {t('packaging.editor.kinds.summary', { marked, total: tracks.length })}
      </p>
      <div className="ed-row" style={{ marginBottom: 12 }}>
        <button className="btn sm" onClick={() => void suggest()} disabled={busyId !== null}>
          {busyId === '__suggest__' ? <span className="spinner" /> : <Sparkles size={14} />} {t('packaging.editor.kinds.suggest')}
        </button>
      </div>
      <div className="ed-acc-list">
        {tracks.map((tr) => (
          <div key={tr.id} className="ed-acc-row">
            <div className="ed-acc-song">
              <span className="ed-acc-no">{album.discs.length > 1 ? `${tr.discNumber}-${tr.track}` : tr.track}</span>
              <span className="ed-acc-title" title={tr.title}>
                {tr.title}
              </span>
            </div>
            <div className="seg ed-kind-seg" role="radiogroup" aria-label={t('packaging.editor.kinds.groupLabel', { title: tr.title })}>
              {KIND_OPTIONS.map(([k, key]) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={(tr.kind ?? '') === k}
                  className={(tr.kind ?? '') === k ? 'on' : ''}
                  disabled={busyId !== null}
                  onClick={() => (tr.kind ?? '') !== k && void setKind(tr.id, k)}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function AccompanimentTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const tracks = useMemo(() => album.discs.flatMap((d) => d.tracks), [album])
  const [busyId, setBusyId] = useState<string | null>(null)
  const linkedCount = tracks.filter((tr) => tr.accompanimentSongId).length
  const discLabel = (c: { discNumber: number; track: number }) =>
    album.discs.length > 1 ? `[D${c.discNumber}-${c.track}] ` : `${c.track}. `

  const syncPlayingIfNeeded = async (songId: string) => {
    if (usePlayer.getState().current()?.id === songId) {
      await usePlayer.getState().reloadAccompaniment()
    }
  }

  const updateLink = async (songId: string, accId: string) => {
    setBusyId(songId)
    try {
      if (!accId) {
        await api.deleteAccompaniment(songId)
        toast(t('packaging.editor.acc.unlinked'))
      } else {
        await api.saveAccompaniment(songId, { accompanimentSongId: accId, offsetMs: 0 })
        toast(t('packaging.editor.acc.saved'), 'success')
      }
      await onChanged()
      await syncPlayingIfNeeded(songId)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusyId(null)
    }
  }

  const updateVocal = async (accId: string, vocalId: string) => {
    setBusyId(accId)
    try {
      if (!vocalId) {
        await api.deleteVocal(accId)
        toast(t('packaging.editor.acc.vocalUnlinked'))
      } else {
        await api.setVocal(accId, vocalId)
        toast(t('packaging.editor.acc.vocalSaved'), 'success')
      }
      await onChanged()
      await syncPlayingIfNeeded(vocalId)
      if (usePlayer.getState().current()?.id === accId) await usePlayer.getState().reloadLyrics()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusyId(null)
    }
  }

  /** the link is stored on the song; accId is the accompaniment that plays */
  const setShowLyrics = async (vocalId: string, accId: string, on: boolean) => {
    setBusyId(vocalId)
    try {
      await api.setAccompanimentShowLyrics(vocalId, on)
      toast(on ? t('packaging.editor.acc.showLyricsOn') : t('packaging.editor.acc.showLyricsOff'), 'success')
      await onChanged()
      const P = usePlayer.getState()
      P.patchSong(accId, { vocalShowLyrics: on })
      if (P.current()?.id === accId) await Promise.all([P.reloadLyrics(), P.reloadAccompaniment()])
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusyId(null)
    }
  }

  const autoMatch = async () => {
    const pairs = tracks
      .filter((tr) => !tr.accompanimentSongId)
      .map((tr) => ({ vocal: tr, acc: guessAccompaniment(tracks, tr) }))
      .filter((p): p is { vocal: (typeof tracks)[number]; acc: (typeof tracks)[number] } => !!p.acc)
    if (!pairs.length) {
      toast(t('packaging.editor.acc.autoNoneFound'))
      return
    }
    setBusyId('__auto__')
    try {
      for (const p of pairs) {
        await api.saveAccompaniment(p.vocal.id, { accompanimentSongId: p.acc.id, offsetMs: 0 })
      }
      await onChanged()
      const curId = usePlayer.getState().current()?.id
      if (curId && pairs.some((p) => p.vocal.id === curId)) {
        await usePlayer.getState().reloadAccompaniment()
      }
      toast(t('packaging.editor.acc.autoMatched', { count: pairs.length }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="ed-acc">
      <p className="muted" style={{ fontSize: 13.5, margin: '0 0 4px' }}>
        {t('packaging.editor.acc.summary', { linked: linkedCount, total: tracks.length })}
      </p>
      <p className="faint" style={{ fontSize: 12.5, margin: '0 0 10px' }}>
        {t('packaging.editor.acc.bidiHint')}
      </p>
      <div className="ed-row" style={{ marginBottom: 12 }}>
        <button className="btn sm" onClick={() => void autoMatch()} disabled={busyId !== null || tracks.length < 2}>
          {busyId === '__auto__' ? <span className="spinner" /> : <AudioLines size={14} />} {t('packaging.editor.acc.autoMatchBtn')}
        </button>
      </div>
      <div className="ed-acc-list">
        {tracks.map((tr) => {
          const head = (
            <div className="ed-acc-song">
              <span className="ed-acc-no">{album.discs.length > 1 ? `${tr.discNumber}-${tr.track}` : tr.track}</span>
              <span className="ed-acc-title" title={tr.title}>
                {tr.title}
              </span>
              <span className="ed-acc-pill">{t('player.trackList.accompanimentBadge')}</span>
            </div>
          )
          const lyricsSwitch = (vocalId: string, accId: string, on: boolean) => (
            <label className="ed-acc-lyrics">
              <input type="checkbox" checked={on} disabled={busyId !== null} onChange={(e) => void setShowLyrics(vocalId, accId, e.target.checked)} />
              {t('packaging.editor.acc.showLyrics')}
            </label>
          )
          if (isAccompanimentTrack(tr)) {
            const externalVocal = !!tr.vocalSongId && !tracks.some((x) => x.id === tr.vocalSongId)
            return (
              <div key={tr.id} className="ed-acc-row">
                {head}
                <select
                  className="input ed-acc-select"
                  value={tr.vocalSongId ?? ''}
                  disabled={busyId !== null}
                  onChange={(e) => void updateVocal(tr.id, e.target.value)}
                  aria-label={t('packaging.editor.acc.vocalSelectAriaLabel', { title: tr.title })}
                >
                  <option value="">{t('packaging.editor.acc.vocalUnspecified')}</option>
                  {externalVocal && <option value={tr.vocalSongId}>{t('packaging.editor.acc.externalVocal')}</option>}
                  {sortVocalCandidates(tracks, tr).map((c) => (
                    <option key={c.id} value={c.id}>
                      {t('packaging.editor.acc.vocalLabel')} · {discLabel(c)}
                      {c.title} ({fmtTime(c.duration)})
                    </option>
                  ))}
                </select>
                {tr.vocalSongId && lyricsSwitch(tr.vocalSongId, tr.id, !!tr.vocalShowLyrics)}
              </div>
            )
          }
          const options = sortAccompanimentCandidates(tracks, tr)
          const externalLinked = !!tr.accompanimentSongId && !tracks.some((x) => x.id === tr.accompanimentSongId)
          return (
            <div key={tr.id} className="ed-acc-row">
              <div className="ed-acc-song">
                <span className="ed-acc-no">{album.discs.length > 1 ? `${tr.discNumber}-${tr.track}` : tr.track}</span>
                <span className="ed-acc-title" title={tr.title}>
                  {tr.title}
                </span>
              </div>
              <select
                className="input ed-acc-select"
                value={tr.accompanimentSongId ?? ''}
                disabled={busyId !== null}
                onChange={(e) => void updateLink(tr.id, e.target.value)}
                aria-label={t('packaging.editor.acc.selectAriaLabel', { title: tr.title })}
              >
                <option value="">{t('packaging.editor.acc.unspecified')}</option>
                {externalLinked && <option value={tr.accompanimentSongId}>{t('packaging.editor.acc.externalLinked')}</option>}
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {discLabel(c)}
                    {c.title} ({fmtTime(c.duration)})
                  </option>
                ))}
              </select>
              {tr.accompanimentSongId && lyricsSwitch(tr.id, tr.accompanimentSongId, !!tr.accompanimentShowLyrics)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
