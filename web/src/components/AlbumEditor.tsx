import { AnimatePresence, motion, Reorder } from 'motion/react'
import { AudioLines, Check, ChevronLeft, ChevronRight, Disc3, GripVertical, ImagePlus, Plus, RotateCcw, Scissors, Sparkles, Trash2, Type, Upload, X } from 'lucide-react'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { api, COVER_SOURCES, nextDiscNo, sized, type AlbumDetail, type Asset, type BookletPage, type ExtraDisc, type Packaging, type SongKind } from '../api/client'
import { useT } from '../i18n'
import {
  guessAccompaniment,
  isAccompanimentTrack,
  isLikelyAccompaniment,
  sortAccompanimentCandidates,
  sortVocalCandidates,
} from '../lib/accompaniment'
import { markSongKind, syncSongKinds } from '../lib/songKind'
import { fmtTime } from '../lib/format'
import {
  CASE_TYPES,
  getCaseSpec,
  getCaseThicknessMm,
  getCaseType,
  getSpineWidthMm,
  MAX_CASE_THICKNESS_MM,
  MAX_SPINE_WIDTH_MM,
  MIN_CASE_THICKNESS_MM,
  MIN_SPINE_WIDTH_MM,
  THICKNESS_PRESETS,
} from '../packaging/album'
import { DEFAULT_TRAY_COLOR, isTrayColor, resolveTray } from '../packaging/caseArt'
import { readCoverPalette } from '../packaging/coverPalette'
import { DISC_FORMATS } from '../packaging/disc'
import { artworkPalettes, artworkThemes, getCoverPalettes } from '../packaging/generatedCover'
import {
  getCaseTypeLabel,
  getDiscFormatLabel,
  getArtworkStyleLabel,
  getPaperLabel,
  getScreenLabel,
  getPaletteLabel,
  getThemeLabel,
  getThicknessPresetLabel,
} from '../packaging/labels'
import { discTag, packAlbum } from '../packaging/liner'
import { getObiDimensions, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import { readArtwork } from '../packaging/readArtwork'
import {
  composePanels,
  getSheet,
  joinPanels,
  panelBackground,
  sheetPackaging,
  type PanelId,
  type Sheet,
  type SheetCut,
  type SheetKind,
  type SlicedPanel,
} from '../packaging/sheets'
import { BookletReader } from './BookletReader'
import { ARTWORK_STYLES, type BookletFormat, type BookletOpening, type CaseType } from '../packaging/types'
import { bookletBackTurn } from '../packaging/booklet'
import { TurnButtons } from './ArtworkCropper'
import { useCaseArt } from './useCaseArt'
import { artworkScreens } from '../packaging/halftone'
import { artworkPatterns } from '../packaging/washi'
import { usePrintStyle } from '../lib/printStyle'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import { CoverFinder } from './CoverFinder'
import { PhotoManager } from './PhotoManager'
import { ReleaseTools, type Batch, type ImportScan, type MetaPatch } from './ReleaseTools'
import { targetDisc } from '../lib/release'
import './editor.css'
import { Select } from './Select'
import { dataBlob, useCropper, useSheetCutter } from './useCropper'
import { SONG_LANGS, isSongLang, type SongLang } from '../lumina/core/songLang'

export interface EditorSection {
  id: string
  titleKey:
    | 'packaging.editor.sections.release'
    | 'packaging.editor.sections.meta'
    | 'packaging.editor.sections.titles'
    | 'packaging.editor.sections.art'
    | 'packaging.editor.sections.pack'
    | 'packaging.editor.sections.booklet'
    | 'packaging.editor.sections.photos'
    | 'packaging.editor.sections.lyrics'
    | 'packaging.editor.sections.acc'
    | 'packaging.editor.sections.kinds'
    | 'packaging.editor.sections.langs'
}

export const EDITOR_SECTIONS: EditorSection[] = [
  { id: 'ed-release', titleKey: 'packaging.editor.sections.release' },
  { id: 'ed-meta', titleKey: 'packaging.editor.sections.meta' },
  { id: 'ed-titles', titleKey: 'packaging.editor.sections.titles' },
  { id: 'ed-langs', titleKey: 'packaging.editor.sections.langs' },
  { id: 'ed-art', titleKey: 'packaging.editor.sections.art' },
  { id: 'ed-pack', titleKey: 'packaging.editor.sections.pack' },
  { id: 'ed-booklet', titleKey: 'packaging.editor.sections.booklet' },
  { id: 'ed-photos', titleKey: 'packaging.editor.sections.photos' },
  { id: 'ed-lyrics', titleKey: 'packaging.editor.sections.lyrics' },
  { id: 'ed-kinds', titleKey: 'packaging.editor.sections.kinds' },
  { id: 'ed-acc', titleKey: 'packaging.editor.sections.acc' },
]

interface Props {
  album: AlbumDetail
  onChanged: (a: AlbumDetail) => void
}

/** every editable part of an album, as sections of the edit page */
export function AlbumEditor({ album, onChanged, onShowCase }: Props & { onShowCase?: (view: 'open') => void }) {
  const t = useT()
  const applyAlbum = (fresh: AlbumDetail) => {
    usePlayer.getState().syncSongDetails(fresh.discs.flatMap((d) => d.tracks))
    onChanged(fresh)
  }
  const refresh = async () => applyAlbum(await api.album(album.id))
  const timer = useRef(0)
  // update the case at once, save a moment later (sliders send many changes)
  const setPackaging = (patch: Packaging) => {
    const next = { ...album.packaging, ...patch }
    onChanged({ ...album, packaging: next })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(
      () => void api.savePackaging(album.id, next).catch((e) => toast((e as Error).message, 'error')),
      350,
    )
  }

  // scans of the MusicBrainz release go through the same cutting as uploads
  const art = useRef<ArtHandle>(null)
  const booklet = useRef<BookletHandle>(null)
  const importScan: ImportScan = async (target, file, batch) => {
    if (target === 'page') return booklet.current!.add([file], batch)
    const optional = target === 'obi' || target === 'slipcase' ? target : undefined
    const turnOn = optional && !album.packaging?.[optional === 'obi' ? 'obiEnabled' : 'slipcaseEnabled']
    if (turnOn) {
      await art.current!.toggle(optional, true)
      // cutting needs the part drawn
      await new Promise((r) => setTimeout(r, 50))
    }
    const saved = await art.current!.add(target, file, batch)
    if (turnOn && !saved) await art.current!.toggle(optional, false)
    return saved
  }
  const applyDetails = async (meta: MetaPatch, titles: Record<string, string>) => {
    const o = album.original
    const same = (key: keyof MetaPatch) => meta[key] === String({ title: o.name, artist: o.artist, year: o.year ?? '' }[key])
    if (Object.keys(meta).length) {
      const f = { ...metaOverrides(album), ...meta }
      for (const key of ['title', 'artist', 'year'] as const) if (same(key)) f[key] = ''
      await api.saveAlbumMeta(album.id, { ...f, year: Number(f.year) || 0 })
    }
    if (Object.keys(titles).length) {
      const songs = album.discs.flatMap((d) => d.tracks)
      const original = new Map(songs.map((s) => [s.id, s.originalTitle ?? s.title]))
      await api.saveSongTitles(album.id, Object.fromEntries(Object.entries(titles).map(([id, x]) => [id, x === original.get(id) ? '' : x])))
    }
    await refresh()
  }

  const parts: Record<string, React.ReactNode> = {
    'ed-release': <ReleaseTools album={album} onChanged={refresh} onApply={applyDetails} onImport={importScan} />,
    // the form starts over when its values were changed elsewhere
    'ed-meta': <MetaForm key={`${album.name}\n${album.artist}\n${album.year}`} album={album} onSaved={refresh} />,
    'ed-titles': <SongTitles album={album} onChanged={applyAlbum} />,
    'ed-langs': <LangTools album={album} onChanged={refresh} />,
    'ed-art': <ArtworkSheets handle={art} album={album} onChanged={refresh} onShowCase={onShowCase} />,
    'ed-pack': <PackagingForm set={setPackaging} album={album} onChanged={onChanged} />,
    'ed-booklet': <BookletEditor handle={booklet} album={album} set={setPackaging} onChanged={onChanged} />,
    'ed-photos': (
      <PhotoManager
        owner="albums"
        id={album.id}
        photos={album.photos}
        hint={t('library.photos.albumHint')}
        onChanged={(photos) => onChanged({ ...album, photos })}
      />
    ),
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

/** The details corrected in Liner, '' where the file's own are used. */
const metaOverrides = (album: AlbumDetail) => {
  const o = album.original
  return {
    title: album.name !== o.name ? album.name : '',
    artist: album.artist !== o.artist ? album.artist : '',
    year: album.year && album.year !== o.year ? String(album.year) : '',
    genre: album.genre && album.genre !== o.genre ? album.genre : '',
    color: album.color ?? '',
    ink: album.ink ?? '',
    notes: album.notes,
    obiText: album.obiText,
  }
}

function MetaForm({ album, onSaved }: { album: AlbumDetail; onSaved: () => Promise<void> }) {
  const t = useT()
  const o = album.original
  const [f, setF] = useState(() => metaOverrides(album))
  // the artists the credit names, one per line; undefined until edited
  const [names, setNames] = useState<string>()
  const split = (album.artists ?? []).map((a) => a.name).join('\n')
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  const save = async () => {
    setSaving(true)
    try {
      await api.saveAlbumMeta(album.id, { ...f, year: Number(f.year) || 0 })
      if (names !== undefined) await api.saveAlbumArtists(album.id, names.split('\n'))
      await onSaved()
      setNames(undefined)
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
      <label className="field span2">
        {t('packaging.editor.meta.artistSplit')}
        <textarea
          className="textarea ed-artists"
          rows={Math.min(Math.max((names ?? split).split('\n').length, 2), 8)}
          value={names ?? split}
          onChange={(e) => setNames(e.target.value)}
          readOnly={album.artistsTagged}
        />
        <small className="faint">{t(album.artistsTagged ? 'packaging.editor.meta.artistSplitTagged' : 'packaging.editor.meta.artistSplitHint')}</small>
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

function SongTitles({ album, onChanged }: Props) {
  const t = useT()
  const [drafts, setDrafts] = useState(new Map<string, string>())
  const [saving, setSaving] = useState(false)
  const discs = album.discs.filter((d) => d.tracks.length)
  const change = (id: string, title: string) => setDrafts((prev) => new Map(prev).set(id, title))
  const edits: [string, string][] = []
  for (const disc of discs) {
    for (const song of disc.tracks) {
      const draft = drafts.get(song.id)?.trim()
      if (draft === undefined) continue
      const title = draft === (song.originalTitle ?? song.title) ? '' : draft
      if (title !== (song.originalTitle === undefined ? '' : song.title)) edits.push([song.id, title])
    }
  }

  const save = async () => {
    if (saving || !edits.length) return
    setSaving(true)
    try {
      onChanged(await api.saveSongTitles(album.id, Object.fromEntries(edits)))
      setDrafts(new Map())
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="ed-acc-list"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <p className="muted ed-hint">{t('packaging.editor.titles.hint')}</p>
      {discs.map((disc) => (
        <div key={disc.no} className="ed-acc-list">
          {discs.length > 1 && <strong className="ed-mini">{discTag(album, disc)} {disc.title}</strong>}
          {disc.tracks.map((song, index) => {
            const original = song.originalTitle ?? song.title
            const value = drafts.get(song.id) ?? song.title
            const number = song.track || index + 1
            const reset = t('packaging.editor.titles.reset', { title: original })
            return (
              <div key={song.id} className="ed-title-row">
                <span className="ed-acc-no">{number}</span>
                <input
                  className="input"
                  aria-label={`${discTag(album, disc)} · ${number} · ${original}`}
                  value={value}
                  placeholder={original}
                  maxLength={512}
                  disabled={saving}
                  onChange={(e) => change(song.id, e.target.value)}
                />
                <button
                  type="button"
                  className="icon-btn sm"
                  disabled={saving || !value || (value === original && song.originalTitle === undefined)}
                  title={reset}
                  aria-label={reset}
                  onClick={() => change(song.id, '')}
                >
                  <RotateCcw size={15} />
                </button>
                {value && value !== original && <small className="muted">Navidrome · {original}</small>}
              </div>
            )
          })}
        </div>
      ))}
      <div className="ed-row">
        <span className="spacer" />
        {!!drafts.size && (
          <button type="button" className="btn ghost" disabled={saving} onClick={() => setDrafts(new Map())}>
            {t('common.actions.cancel')}
          </button>
        )}
        <button className="btn primary" disabled={!edits.length || saving}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('packaging.editor.titles.save')}
        </button>
      </div>
    </form>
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

/** the sheets an album is printed on; a paper case replaces the booklet cover and back insert */
type CardKind = Exclude<SheetKind, 'page'>
/** the album cover is not printed on a sheet, but is edited next to them */
type ArtCardKind = CardKind | 'cover'
const PLASTIC_SHEETS: CardKind[] = ['booklet', 'inlay', 'inlayInside']
const PAPER_SHEETS: CardKind[] = ['jacket', 'jacketInside']

interface ArtHandle {
  /** cuts and saves a picture; false when that was cancelled or failed */
  add: ImportScan
  toggle: (key: 'obi' | 'slipcase', on: boolean) => Promise<boolean>
}

function ArtworkSheets({ handle, album, onChanged, onShowCase }: { handle: RefObject<ArtHandle | null>; album: AlbumDetail; onChanged: () => Promise<void>; onShowCase?: (view: 'open') => void }) {
  const t = useT()
  const [busy, setBusy] = useState<string | null>(null)
  const [crop, cropper] = useCropper()
  const [cut, cutter] = useSheetCutter()
  const pack = useMemo(() => packAlbum(album), [album])
  const art = useCaseArt(album)
  const find = (kind: Asset['kind'], disc?: number) => album.assets.find((a) => a.kind === kind && (disc === undefined || a.discNo === disc))

  const savePack = (patch: Packaging) => api.savePackaging(album.id, { ...album.packaging, ...patch })
  /** false when fn says so or failed */
  const run = async (key: string, fn: () => Promise<boolean | void>) => {
    setBusy(key)
    try {
      return (await fn()) !== false
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }

  // without a scan of its own the inside of a spine is plain paper in the case colour
  const plainPaper = `linear-gradient(${art.color}, ${art.color})`
  const previews: Record<SlicedPanel, string> = {
    front: sized(art.frontCover, 400) ?? '',
    booklet_back: art.insideFrontCover,
    back: art.backInlay,
    back_inside: art.innerInlay,
    spine: art.spineInlay,
    spine_right: art.rightSpineInlay,
    spine_inside: art.spineInsideUpload ?? '',
    spine_right_inside: art.spineRightInsideUpload ?? '',
  }

  /**
   * One panel of an OBI or outer case scanned alone takes its place in the
   * unfolded strip; the other panels stay as they are (uploaded or generated).
   */
  const replacePanel = async (kind: 'obi' | 'slipcase', res: SheetCut): Promise<{ whole: string; patch: Packaging }> => {
    const full = getSheet(kind, pack).layouts[0]
    const at = full.findIndex((p) => p.id === res.layout[0].id)
    const part = { url: res.whole!, from: 0, to: 1 }
    if (kind === 'obi') {
      const obi = art.obi!
      const mm = [obi.backMm, obi.depthMm, obi.frontMm]
      const total = mm[0] + mm[1] + mm[2]
      const lines = [0, mm[0] / total, (mm[0] + mm[1]) / total, 1]
      const keys = ['backWidthMm', 'spineWidthMm', 'frontWidthMm'] as const
      const limits = OBI_DIMENSION_LIMITS[keys[at]]
      mm[at] = Math.round(Math.max(limits.min, Math.min(limits.max, res.widthsMm[0])) * 10) / 10
      const sources = mm.map((_, i) => (i === at ? part : { url: obi.url, from: lines[i], to: lines[i + 1] }))
      const dims = getObiDimensions(pack)
      return {
        whole: await composePanels(sources, mm, obi.heightMm),
        patch: { obiDimensions: { backWidthMm: dims.backWidthMm, spineWidthMm: dims.spineWidthMm, frontWidthMm: dims.frontWidthMm, heightMm: dims.heightMm, [keys[at]]: mm[at] } },
      }
    }
    const slip = art.slipcase!
    const [a, b] = slip.folds
    const spans = [[0, a], [a, b], [b, 1]]
    const totalMm = full.reduce((sum, p) => sum + p.mm, 0)
    // without a scan the outer case repeats the back, spine and front of the case
    const same = [art.backInlay, art.spineInlay, art.frontCover]
    const sources = spans.map(([from, to], i) => (i === at ? part : slip.url ? { url: slip.url, from, to } : { url: same[i], from: 0, to: 1 }))
    return {
      whole: await composePanels(sources, spans.map(([from, to]) => (to - from) * totalMm), getSheet('slipcase', pack).heightMm),
      patch: { slipcaseFolds: [a, b] },
    }
  }

  const saveCut = async (kind: SheetKind, res: SheetCut) => {
    let patch = sheetPackaging(kind, res, pack)
    // Back above front: the booklet folds over its top, so in the lid, upright
    // in the case, its back shows upside down.
    if (kind === 'booklet' && res.stacked && res.layout.some((p) => p.id === 'booklet_back')) {
      patch = { ...patch, bookletBackTurn: 180 }
      onShowCase?.('open')
    }
    if (res.whole && res.layout.length === 1 && (kind === 'obi' || kind === 'slipcase')) {
      const replaced = await replacePanel(kind, res)
      res = { ...res, whole: replaced.whole }
      patch = replaced.patch
    }
    if (res.whole) await api.uploadAsset(album.id, kind as 'obi' | 'slipcase', await dataBlob(res.whole))
    for (const [i, part] of res.parts.entries()) {
      await api.uploadAsset(album.id, res.layout[i].id as SlicedPanel, await dataBlob(part))
    }
    if (Object.keys(patch).length) await savePack(patch)
    await onChanged()
  }

  // the cover's colours become choices for the case
  const coverChanged = async (url: string) => {
    const palette = await readCoverPalette(url).catch(() => null)
    if (palette) await savePack({ coverSwatches: palette.swatches })
    await onChanged()
  }

  const uploadCover = (file: File, batch?: Batch) =>
    run('cover', async () => {
      const res = await crop({ source: await readArtwork(file), name: file.name, ...batch })
      if (!res) return false
      await api.uploadAsset(album.id, 'cover', await dataBlob(res))
      await coverChanged(res)
    })

  const uploadDisc = (no: number, file: File, batch?: Batch) =>
    run('disc' + no, async () => {
      const res = await crop({ source: await readArtwork(file), name: file.name, round: true, ...batch })
      if (!res) return false
      await api.uploadAsset(album.id, 'disc', await dataBlob(res), no)
      if (album.packaging?.discCoverFill?.[String(no)]) await setDiscCoverFill(no, false)
      await onChanged()
    })

  const upload = (kind: SheetKind, file: File, batch?: Batch) =>
    run(kind, async () => {
      const source = await readArtwork(file)
      const sheet = getSheet(kind, pack)
      const stacked = kind === 'booklet' && album.packaging?.bookletOpens === 'top' && album.packaging.bookletFormat !== 'sheet'
      const res = await cut({ source, name: file.name, sheet, stacked, ...batch })
      if (!res) return false
      await saveCut(kind, res)
    })

  /** a sheet can be cut again when all panels of one of its layouts were uploaded */
  const uploadedLayout = (sheet: Sheet) =>
    sheet.whole ? (find(sheet.kind as 'obi' | 'slipcase') ? 0 : -1) : sheet.layouts.findIndex((l) => l.every((p) => find(p.id as SlicedPanel)))

  const recut = (sheet: Sheet) =>
    run(sheet.kind, async () => {
      const layout = uploadedLayout(sheet)
      let initial: { source: string; lines: number[] }
      if (sheet.kind === 'obi' && art.obi) {
        const { backMm, depthMm, frontMm } = art.obi
        const total = backMm + depthMm + frontMm
        initial = { source: find('obi')!.url, lines: [0, backMm / total, (backMm + depthMm) / total, 1] }
      } else if (sheet.kind === 'slipcase' && art.slipcase) {
        initial = { source: find('slipcase')!.url, lines: [0, ...art.slipcase.folds, 1] }
      } else {
        initial = await joinPanels(sheet.layouts[layout].map((p) => find(p.id as SlicedPanel)!.url))
      }
      const name = t('packaging.editor.art.recutName', { label: t(`packaging.sheets.names.${sheet.kind}`) })
      const res = await cut({ source: initial.source, name, sheet, initial: { layout, lines: initial.lines } })
      if (res) await saveCut(sheet.kind, res)
    })

  const removeAsset = (key: string, asset: Asset) =>
    run(key, async () => {
      await api.deleteAsset(asset.id)
      await onChanged()
    })

  const toggle = (key: 'obi' | 'slipcase', on: boolean) =>
    run(key, async () => {
      await savePack(key === 'obi' ? { obiEnabled: on } : { slipcaseEnabled: on })
      await onChanged()
    })

  useImperativeHandle(handle, () => ({
    add: (target, file, batch) => {
      const no = targetDisc(target)
      if (no !== undefined) return uploadDisc(no, file, batch)
      return target === 'cover' ? uploadCover(file, batch) : upload(target as SheetKind, file, batch)
    },
    toggle,
  }))

  const coverFetched = (cover: Asset) => coverChanged(cover.url)

  const setDiscCoverFill = (discNo: number, on: boolean) => {
    const next = { ...album.packaging?.discCoverFill }
    if (on) next[String(discNo)] = true
    else delete next[String(discNo)]
    return savePack({ discCoverFill: Object.keys(next).length ? next : undefined })
  }

  const renderSheet = (kind: CardKind, hidden = false) => {
    const sheet = getSheet(kind, pack)
    const layout = sheet.layouts[0]
    const switchable = kind === 'obi' || kind === 'slipcase'
    const whole = switchable ? find(kind) : undefined
    let shown: SheetPanelView[]
    if (kind === 'obi' && art.obi) {
      const { url, backMm, depthMm, frontMm } = art.obi
      const total = backMm + depthMm + frontMm
      const [a, b] = [backMm / total, (backMm + depthMm) / total]
      shown = [
        { id: 'flap_back', mm: backMm, background: panelBackground(url, 0, a) },
        { id: 'flap_spine', mm: depthMm, background: panelBackground(url, a, b) },
        { id: 'flap_front', mm: frontMm, background: panelBackground(url, b, 1) },
      ]
    } else if (kind === 'slipcase') {
      const [a, b] = art.slipcase?.folds ?? [0.45, 0.55]
      const url = art.slipcase?.url
      const spans = [[0, a], [a, b], [b, 1]]
      const same = [previews.back, previews.spine, previews.front]
      shown = layout.map((p, i) => ({ ...p, ...(url ? { background: panelBackground(url, spans[i][0], spans[i][1]) } : { url: same[i] }) }))
    } else {
      shown = layout.map((p) => {
        const url = previews[p.id as SlicedPanel]
        return { ...p, ...(url ? { url } : { background: { backgroundImage: plainPaper } }) }
      })
    }
    return (
      <SheetCard
        key={kind}
        kind={kind}
        heightMm={sheet.heightMm}
        panels={shown}
        busy={busy === kind}
        disabled={busy !== null}
        hidden={hidden}
        onToggle={switchable ? (on) => void toggle(kind, on) : undefined}
        onFile={(f) => void upload(kind, f)}
        onRecut={uploadedLayout(sheet) >= 0 ? () => void recut(sheet) : undefined}
      >
        {switchable ? (
          <PanelState label="" uploaded={!!whole} onRemove={whole ? () => void removeAsset(kind, whole) : undefined} />
        ) : (
          layout.map((p) => {
            const id = p.id as SlicedPanel
            const asset = find(id)
            return (
              <PanelState
                key={id}
                label={t(`packaging.sheets.panels.${id}`)}
                uploaded={!!asset}
                source={id === 'front' && !asset ? 'cover' : undefined}
                onRemove={asset ? () => void removeAsset(kind, asset) : undefined}
              />
            )
          })
        )}
        {kind === 'booklet' && (
          <span className="ed-panel-state ed-back-turn" title={t('packaging.editor.art.backTurnHint')}>
            {t('packaging.editor.art.backTurn')}
            <span className="chip" data-turn={art.insideFrontCoverTurn}>
              {art.insideFrontCoverTurn}°
            </span>
            <TurnButtons
              onTurn={(by) =>
                void run('booklet', async () => {
                  await savePack({ bookletBackTurn: (bookletBackTurn(album.packaging ?? {}) + by + 360) % 360 })
                  await onChanged()
                  // what was turned lies inside the lid: show it there
                  onShowCase?.('open')
                })
              }
            />
          </span>
        )}
      </SheetCard>
    )
  }

  const renderCover = () => {
    const asset = find('cover')
    return (
      <SheetCard
        kind="cover"
        heightMm={1}
        panels={[{ id: 'cover', mm: 1, url: sized(album.coverUrl, 400) }]}
        busy={busy === 'cover'}
        disabled={busy !== null}
        hidden={false}
        onFile={(f) => void uploadCover(f)}
      >
        <PanelState
          label={t('packaging.sheets.panels.cover')}
          uploaded={!!asset}
          fetchedFrom={asset?.source && COVER_SOURCES[asset.source]}
          source={asset ? undefined : 'library'}
          onRemove={asset ? () => void removeAsset('cover', asset) : undefined}
        />
        {(!asset || asset.source) && <CoverFinder albumId={album.id} albumName={album.name} disabled={busy !== null} onFetched={coverFetched} />}
      </SheetCard>
    )
  }

  return (
    <>
      <p className="faint ed-hint">{t('packaging.editor.art.hint')}</p>
      <div className="ed-sheets">
        {renderCover()}
        {(art.hasPlasticShell ? PLASTIC_SHEETS : PAPER_SHEETS).map((kind) => renderSheet(kind))}
        {renderSheet('obi', !album.packaging?.obiEnabled)}
        {renderSheet('slipcase', !album.packaging?.slipcaseEnabled)}
      </div>
      <div className="ed-slots">
        {(pack.discs ?? []).map((d, i) => {
          const no = album.discs[i]?.no ?? i + 1
          const key = 'disc' + no
          const asset = find('disc', no)
          const filled = !!album.packaging?.discCoverFill?.[String(no)]
          const coverFill = !asset && filled && !!album.coverUrl
          return (
            <DiscSlot
              key={key}
              label={
                (album.discs.length > 1 ? t('packaging.editor.art.slotDiscNo', { no }) : t('packaging.editor.art.slotDisc')) +
                (d.format && d.format !== 'cd' ? ` · ${d.format.toUpperCase()}` : '')
              }
              url={art.discLabels[i]}
              custom={!!asset}
              coverFill={coverFill}
              busy={busy === key}
              onFile={(file) => void uploadDisc(no, file)}
              onUseCover={
                album.coverUrl && !coverFill
                  ? () =>
                      void run(key, async () => {
                        if (asset) await api.deleteAsset(asset.id)
                        await setDiscCoverFill(no, true)
                        await onChanged()
                      })
                  : undefined
              }
              onRemove={
                asset || coverFill
                  ? () =>
                      void run(key, async () => {
                        if (asset) await api.deleteAsset(asset.id)
                        else await setDiscCoverFill(no, false)
                        await onChanged()
                      })
                  : undefined
              }
            />
          )
        })}
      </div>
      {cropper}
      {cutter}
    </>
  )
}

interface SheetPanelView {
  id: PanelId | 'cover'
  mm: number
  url?: string
  background?: React.CSSProperties
}

/** One printed sheet: its panels side by side as on the scan, and one button to upload it. */
function SheetCard(p: {
  kind: ArtCardKind
  heightMm: number
  panels: SheetPanelView[]
  busy: boolean
  disabled: boolean
  /** an optional part that is switched off: only the switch is shown */
  hidden: boolean
  onToggle?: (on: boolean) => void
  onFile: (f: File) => void
  onRecut?: () => void
  children: React.ReactNode
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const aspect = p.panels.reduce((sum, x) => sum + x.mm, 0) / p.heightMm
  const name = t(`packaging.sheets.names.${p.kind}`)
  return (
    <div className={'ed-sheet' + (p.hidden ? ' off' : '')} data-sheet={p.kind}>
      <div className="ed-sheet-head">
        {p.onToggle ? (
          <label className="ed-check">
            <input type="checkbox" checked={!p.hidden} disabled={p.disabled} onChange={(e) => p.onToggle?.(e.target.checked)} />
            <span>
              <b>{name}</b>
              <small className="faint">{t(`packaging.sheets.hints.${p.kind}`)}</small>
            </span>
          </label>
        ) : (
          <span>
            <b>{name}</b>
            <small className="faint">{t(`packaging.sheets.hints.${p.kind}`)}</small>
          </span>
        )}
        {!p.hidden && (
          <div className="ed-sheet-actions">
            {p.onRecut && (
              <button type="button" className="btn ghost sm" disabled={p.disabled} onClick={p.onRecut}>
                <Scissors size={14} /> {t('packaging.editor.art.recut')}
              </button>
            )}
            <button type="button" className="btn sm" disabled={p.disabled} onClick={() => input.current?.click()}>
              {p.busy ? <span className="spinner" /> : <Upload size={14} />} {t(p.kind === 'cover' ? 'packaging.editor.art.uploadCover' : 'packaging.editor.art.uploadSheet')}
            </button>
          </div>
        )}
      </div>
      {!p.hidden && (
        <>
          <div
            className={'ed-sheet-art' + (over ? ' over' : '')}
            style={{ aspectRatio: aspect, width: `min(100%, ${Math.round(170 * aspect)}px)` }}
            title={t('packaging.editor.art.dropTitle')}
            onClick={() => !p.disabled && input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              const f = e.dataTransfer.files[0]
              if (f && !p.disabled) p.onFile(f)
            }}
          >
            {p.panels.map((x) => (
              <div key={x.id} className="ed-sheet-panel" data-panel={x.id} style={{ flexGrow: x.mm, ...x.background }}>
                {x.url && <img src={x.url} alt="" />}
              </div>
            ))}
          </div>
          <div className="ed-sheet-foot">{p.children}</div>
        </>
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

function PanelState({ label, uploaded, fetchedFrom, source, onRemove }: {
  label: string
  uploaded: boolean
  /** name of the catalogue the picture is from, when it was not uploaded */
  fetchedFrom?: string
  /** where the picture comes from when none was uploaded: the library, or the album cover */
  source?: 'library' | 'cover'
  onRemove?: () => void
}) {
  const t = useT()
  const remove = t(fetchedFrom ? 'packaging.covers.remove' : 'packaging.editor.art.deleteRestore')
  return (
    <span className="ed-panel-state">
      {label}
      <span className={'chip' + (uploaded ? ' accent' : '')}>
        {fetchedFrom
          ? t('packaging.covers.from', { source: fetchedFrom })
          : t(
              uploaded
                ? 'packaging.editor.art.uploaded'
                : source === 'library'
                  ? 'packaging.editor.art.fromLibrary'
                  : source === 'cover'
                    ? 'packaging.editor.art.usingCover'
                    : 'packaging.editor.art.autoGenerated',
            )}
      </span>
      {onRemove && (
        <button
          type="button"
          className="icon-btn sm"
          onClick={onRemove}
          aria-label={remove}
          title={remove}
        >
          <Trash2 size={13} />
        </button>
      )}
    </span>
  )
}

function DiscSlot(p: {
  label: string
  url: string
  custom: boolean
  coverFill: boolean
  busy: boolean
  onFile: (f: File) => void
  onUseCover?: () => void
  onRemove?: () => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div className="ed-slot">
      <div
        className={'ed-slot-art round' + (p.coverFill ? ' cover-fill' : '') + (over ? ' over' : '')}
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
        <img src={p.url} alt="" />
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
        {!p.custom && !p.coverFill && <span className="chip">{t('packaging.editor.art.autoGenerated')}</span>}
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
          <Select
            value={x.format}
            onChange={(v) => patch(x.no, { format: v as ExtraDisc['format'] })}
            aria-label={t('packaging.editor.pack.discFormatNo', { no: x.no })}
            options={DISC_FORMATS.map((f) => ({ value: f, label: getDiscFormatLabel(f, t) }))}
          />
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
function PackagingForm({ album, onChanged, set }: Props & { set: (patch: Packaging) => void }) {
  const t = useT()
  const p = album.packaging ?? {}
  const pack = useMemo(() => packAlbum(album), [album])
  const caseType = getCaseType(pack)
  const spec = getCaseSpec(pack)
  const thicknessMm = getCaseThicknessMm(pack)
  const spineMm = getSpineWidthMm(pack)
  const tray = resolveTray(pack)
  const swatches = p.coverSwatches
  const defaultStyle = usePrintStyle((s) => s.style)
  const style = pack.artworkStyle ?? defaultStyle
  const hasObiScan = album.assets.some((a) => a.kind === 'obi')
  const dims = getObiDimensions(pack)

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

      <div className="field">
        {t('packaging.editor.pack.artworkStyle')}
        <Select
          aria-label={t('packaging.editor.pack.artworkStyle')}
          value={pack.artworkStyle ?? ''}
          onChange={(v) => set({ artworkStyle: v || undefined })}
          options={[
            { value: '', label: t('packaging.editor.pack.styleDefault', { style: getArtworkStyleLabel(defaultStyle, t) }) },
            ...ARTWORK_STYLES.map((s) => ({ value: s, label: getArtworkStyleLabel(s, t) })),
          ]}
        />
      </div>

      {style === 'halftone' && (
        <div className="field">
          {t('packaging.editor.pack.artworkScreen')}
          <Select
            aria-label={t('packaging.editor.pack.artworkScreen')}
            value={p.artworkScreen ?? ''}
            onChange={(v) => set({ artworkScreen: v || undefined })}
            options={[{ value: '', label: t('packaging.editor.pack.autoMatch') }, ...artworkScreens.map((s) => ({ value: s, label: getScreenLabel(s, t) }))]}
          />
        </div>
      )}
      {style === 'washi' && (
        <div className="field">
          {t('packaging.editor.pack.artworkTheme')}
          <Select
            aria-label={t('packaging.editor.pack.artworkTheme')}
            value={p.artworkPattern ?? ''}
            onChange={(v) => set({ artworkPattern: v || undefined })}
            options={[{ value: '', label: t('packaging.editor.pack.autoMatch') }, ...artworkPatterns.map((x) => ({ value: x, label: getPaperLabel(x, t) }))]}
          />
        </div>
      )}
      {style === 'geometric' && (
        <div className="field">
          {t('packaging.editor.pack.artworkTheme')}
          <Select
            aria-label={t('packaging.editor.pack.artworkTheme')}
            value={p.artworkTheme ?? ''}
            onChange={(v) => set({ artworkTheme: v || undefined })}
            options={[{ value: '', label: t('packaging.editor.pack.autoMatch') }, ...artworkThemes.map((th) => ({ value: th, label: getThemeLabel(th, t) }))]}
          />
        </div>
      )}

      {album.discs.filter((d) => !d.extra).map((d) => (
        <div className="field" key={d.no}>
          {album.discs.length > 1 ? t('packaging.editor.pack.discFormatNo', { no: d.no }) : t('packaging.editor.pack.discFormat')}
          <Select
            aria-label={album.discs.length > 1 ? t('packaging.editor.pack.discFormatNo', { no: d.no }) : t('packaging.editor.pack.discFormat')}
            value={p.discFormats?.[d.no] ?? 'cd'}
            onChange={(v) => {
              const f = { ...p.discFormats }
              if (v === 'cd') delete f[d.no]
              else f[d.no] = v
              set({ discFormats: Object.keys(f).length ? f : undefined })
            }}
            options={DISC_FORMATS.map((f) => ({ value: f, label: getDiscFormatLabel(f, t) }))}
          />
        </div>
      ))}

      <ExtraDiscs album={album} set={set} onChanged={onChanged} />

      {p.obiEnabled && !hasObiScan && (
        <div className="span2 ed-obi">
          {(
            [
              ['frontWidthMm', 'packaging.editor.pack.frontFlap'],
              ['backWidthMm', 'packaging.editor.pack.backFlap'],
            ] as const
          ).map(([key, label]) => (
            <div className="field" key={key}>
              {t(label)}
              <MmRange value={dims[key]} {...OBI_DIMENSION_LIMITS[key]} onChange={(v) => set({ obiDimensions: { ...p.obiDimensions, [key]: v } })} />
            </div>
          ))}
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

interface BookletHandle {
  /** cuts scans into pages and adds them; false when none was */
  add: (files: File[], batch: Batch) => Promise<boolean>
}

function BookletEditor({ handle, album, onChanged, set }: Props & { handle: RefObject<BookletHandle | null>; set: (patch: Packaging) => void }) {
  const format = album.packaging?.bookletFormat ?? 'booklet'
  const opens = album.packaging?.bookletOpens ?? 'side'
  /** pages turn up / panels unfold downward (a poster has no single direction) */
  const top = opens === 'top' && format !== 'sheet'
  const [preview, setPreview] = useState(false)
  const latest = useRef(album)
  latest.current = album
  const t = useT()
  const [pages, setPages] = useState(album.booklet)
  const [busy, setBusy] = useState(false)
  const [cut, cutter] = useSheetCutter()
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
    onChanged({ ...latest.current, booklet: b })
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

  const addImages = async (files: File[], batch?: Batch) => {
    setBusy(true)
    let added = 0
    try {
      let last: BookletPage[] = pages
      for (const [i, f] of files.entries()) {
        const res = await cut({
          source: await readArtwork(f),
          name: f.name,
          sheet: getSheet('page', pack),
          stacked: top,
          current: i + 1,
          total: files.length,
          ...batch,
        })
        for (const part of res?.parts ?? []) {
          last = (await api.addBookletPage(album.id, { file: await dataBlob(part) })).booklet
          apply(last)
          added++
        }
      }
      if (added && !batch) toast(t('packaging.editor.booklet.addedPages', { count: added }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
    return added > 0
  }
  useImperativeHandle(handle, () => ({ add: addImages }))

  /** asks first: an uploaded scan is gone for good once deleted */
  const remove = async (p: BookletPage) => {
    const no = pages.findIndex((x) => x.id === p.id) + 1
    if (!(await confirmDialog(t('packaging.editor.booklet.deleteConfirm', { no }), { danger: true }))) return false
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
          .then((r) => onChanged({ ...latest.current, booklet: r.booklet }))
          .catch((e) => toast((e as Error).message, 'error')),
      400,
    )
  }

  return (
    <div>
      <div className="ed-row" style={{ marginBottom: 12 }}>
        <span>{t('packaging.editor.booklet.binding')}</span>
        <Select<BookletFormat>
          aria-label={t('packaging.editor.booklet.binding')}
          value={format}
          onChange={(bookletFormat) => set({ bookletFormat })}
          options={(['booklet', 'accordion', 'sheet'] as const).map((value) => ({
            value, label: t(`packaging.editor.booklet.${value}`),
          }))}
        />
        {format !== 'sheet' && (
          <Select<BookletOpening>
            aria-label={t('packaging.editor.booklet.opens')}
            value={opens}
            onChange={(bookletOpens) => set({ bookletOpens })}
            options={(['side', 'top'] as const).map((value) => ({
              value, label: t(value === 'top' ? 'packaging.editor.booklet.opensTop' : 'packaging.editor.booklet.opensSide'),
            }))}
          />
        )}
        <button className="btn sm ghost" onClick={() => setPreview(true)} disabled={busy}>
          {t('packaging.editor.booklet.preview')}
        </button>
      </div>
      {format !== 'booklet' && <p className="faint ed-hint">{t(format === 'sheet' ? 'packaging.editor.booklet.sheetHint' : top ? 'packaging.editor.booklet.accordionHintTop' : 'packaging.editor.booklet.accordionHint')}</p>}
      {preview && <BookletReader album={{ ...album, booklet: pages }} onClose={() => setPreview(false)} />}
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
            if (e.target.files?.length) void addImages(Array.from(e.target.files))
            e.target.value = ''
          }}
        />
      </div>
      {!pages.length && <p className="faint ed-hint">{t('packaging.editor.booklet.emptyHint')}</p>}
      {cutter}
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
                <div className="ed-page-title">{p.title || (p.imageUrl ? t('packaging.editor.booklet.imagePage') : t('packaging.editor.booklet.textPage'))}</div>
                <div className="faint ed-page-text">{p.text || t('packaging.editor.booklet.clickToAddText')}</div>
              </div>
            )}
            {tracks.length > 0 && editing !== p.id && (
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
          onClick={async () => (await confirmDialog(t('packaging.editor.lyrics.rematchConfirm'))) && void run(true)}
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

/** the language of the album and of each song: picks the glyph forms of the lyric fonts */
function LangTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const tracks = useMemo(() => album.discs.flatMap((d) => d.tracks), [album])
  const [busy, setBusy] = useState<string | null>(null)
  const name = (l: SongLang) => t(`lyrics.lumina.settings.songLangName.${l}`)
  const albumLang = isSongLang(album.language) ? album.language : ''
  const langOptions = SONG_LANGS.map((l) => ({ value: l, label: name(l) }))

  const run = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)
    try {
      await work()
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const setAlbum = (lang: SongLang | '') =>
    run('__album__', async () => {
      await api.setAlbumLanguage(album.id, lang)
      // songs without their own mark follow the album
      for (const tr of tracks)
        if (tr.languageSource !== 'song') usePlayer.getState().patchSong(tr.id, lang ? { language: lang, languageSource: 'album' } : { language: undefined, languageSource: undefined })
      toast(t('common.actions.saved'), 'success')
    })
  const setSong = (id: string, lang: SongLang | '') =>
    run(id, async () => {
      await api.setSongLanguage(id, lang)
      usePlayer
        .getState()
        .patchSong(id, lang ? { language: lang, languageSource: 'song' } : albumLang ? { language: albumLang, languageSource: 'album' } : { language: undefined, languageSource: undefined })
    })

  return (
    <div className="ed-acc">
      <p className="muted ed-hint">{t('packaging.editor.langs.hint')}</p>
      <div className="ed-acc-row ed-lang-album">
        <div className="ed-acc-song">
          <strong>{t('packaging.editor.langs.album')}</strong>
        </div>
        <Select<SongLang | ''>
          aria-label={t('packaging.editor.langs.album')}
          value={albumLang}
          disabled={busy !== null}
          options={[{ value: '', label: t('packaging.editor.langs.albumAuto') }, ...langOptions]}
          onChange={(v) => void setAlbum(v)}
        />
      </div>
      <div className="ed-acc-list">
        {tracks.map((tr) => {
          const own = tr.languageSource === 'song' && isSongLang(tr.language) ? tr.language : ''
          return (
            <div key={tr.id} className="ed-acc-row">
              <div className="ed-acc-song">
                <span className="ed-acc-no">{album.discs.length > 1 ? `${tr.discNumber}-${tr.track}` : tr.track}</span>
                <span className="ed-acc-title" title={tr.title}>
                  {tr.title}
                </span>
              </div>
              <Select<SongLang | ''>
                aria-label={t('packaging.editor.langs.songLabel', { title: tr.title })}
                value={own}
                disabled={busy !== null}
                options={[
                  { value: '', label: albumLang ? t('packaging.editor.langs.followAlbum', { lang: name(albumLang) }) : t('packaging.editor.langs.songAuto') },
                  ...langOptions,
                ]}
                onChange={(v) => void setSong(tr.id, v)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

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
        await syncSongKinds((await api.deleteAccompaniment(songId)).kinds)
        toast(t('packaging.editor.acc.unlinked'))
      } else {
        await syncSongKinds((await api.saveAccompaniment(songId, { accompanimentSongId: accId, offsetMs: 0 })).kinds)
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
        await syncSongKinds((await api.deleteVocal(accId)).kinds)
        toast(t('packaging.editor.acc.vocalUnlinked'))
      } else {
        await syncSongKinds((await api.setVocal(accId, vocalId)).kinds)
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
        await syncSongKinds((await api.saveAccompaniment(p.vocal.id, { accompanimentSongId: p.acc.id, offsetMs: 0 })).kinds)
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
                <Select
                  className="select ed-acc-select"
                  value={tr.vocalSongId ?? ''}
                  disabled={busyId !== null}
                  onChange={(v) => void updateVocal(tr.id, v)}
                  aria-label={t('packaging.editor.acc.vocalSelectAriaLabel', { title: tr.title })}
                  options={[
                    { value: '', label: t('packaging.editor.acc.vocalUnspecified') },
                    ...(externalVocal ? [{ value: tr.vocalSongId!, label: t('packaging.editor.acc.externalVocal') }] : []),
                    ...sortVocalCandidates(tracks, tr).map((c) => ({
                      value: c.id,
                      text: c.title,
                      label: `${t('packaging.editor.acc.vocalLabel')} · ${discLabel(c)}${c.title} (${fmtTime(c.duration)})`,
                    })),
                  ]}
                />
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
              <Select
                className="select ed-acc-select"
                value={tr.accompanimentSongId ?? ''}
                disabled={busyId !== null}
                onChange={(v) => void updateLink(tr.id, v)}
                aria-label={t('packaging.editor.acc.selectAriaLabel', { title: tr.title })}
                options={[
                  { value: '', label: t('packaging.editor.acc.unspecified') },
                  ...(externalLinked ? [{ value: tr.accompanimentSongId!, label: t('packaging.editor.acc.externalLinked') }] : []),
                  ...options.map((c) => ({ value: c.id, text: c.title, label: `${discLabel(c)}${c.title} (${fmtTime(c.duration)})` })),
                ]}
              />
              {/* a linked accompaniment in this album has the switch on its own row */}
              {tr.accompanimentSongId && externalLinked && lyricsSwitch(tr.id, tr.accompanimentSongId, !!tr.accompanimentShowLyrics)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
