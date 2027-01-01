import { AudioLines, Check, Disc3, Images, Plus, Scissors, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { api, COVER_SOURCES, nextDiscNo, sized, type AlbumDetail, type Asset, type ExtraDisc, exactCopy, type Original, type Packaging, type SongKind } from '../api/client'
import { DiscLabel } from './DiscLabel'
import { useT } from '../i18n'
import {
  guessAccompaniment,
  isAccompanimentTrack,
  isTitledAccompaniment,
  sortAccompanimentCandidates,
  sortVocalCandidates,
} from '../lib/accompaniment'
import { markSongKind, syncSongKinds } from '../lib/songKind'
import { fmtTime } from '../lib/format'
import { fileTitle, namesOf, tidyNames } from '../lib/songTitles'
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
import { DEFAULT_TRAY_COLOR, isTrayColor, resolveTray, slipcasePaper } from '../packaging/caseArt'
import { readCoverPalette } from '../packaging/coverPalette'
import { DISC_FORMATS } from '../packaging/disc'
import { artworkPalettes, artworkThemes, getCoverPalettes, isCoverPalette } from '../packaging/generatedCover'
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
import { packAlbum } from '../packaging/liner'
import { checkArtwork } from '../packaging/readArtwork'
import { getObiDimensions, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import { cutOut, layDown, linesOf, type PictureCut } from '../packaging/pictureCut'
import { withOriginal } from '../lib/originals'
import {
  composePanels,
  getSheet,
  joinPanels,
  outerSpinePanel,
  panelBackground,
  sheetPackaging,
  type PanelId,
  type Sheet,
  type SheetCut,
  type SheetKind,
  type SlicedPanel,
} from '../packaging/sheets'
import { BookletReader } from './BookletReader'
import { ARTWORK_STYLES, type DiscArtwork, type BookletFormat, type CaseType } from '../packaging/types'
import { bookletBackTurn } from '../packaging/booklet'
import { TurnButtons } from './ArtworkCropper'
import { useCaseArt } from './useCaseArt'
import { artworkScreens } from '../packaging/halftone'
import { artworkPatterns } from '../packaging/washi'
import { usePrintStyle } from '../lib/printStyle'
import { usePlayer } from '../store/player'
import { firstParam, lyricsFirstOptions, pickLyricsFirst, useLyricsFirst } from '../lyrics/first'
import { toast, useUI } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import { AIMark } from './AIMark'
import { AlbumFiles } from './AlbumFiles'
import { CopyForm } from './OwnedCopy'
import { CoverFinder } from './CoverFinder'
import { ExtrasEditor } from './ExtrasEditor'
import { FoldHint, OpeningSelect, PagesEditor, type PagesHandle } from './PagesEditor'
import { PickOriginalButton, useOriginalPicker } from './OriginalPicker'
import { PhotoManager } from './PhotoManager'
import { ReleaseTools, type ImportScan, type MetaPatch } from './ReleaseTools'
import { targetDisc, type ScanTarget } from '../lib/release'
import type { InitialCut } from './SheetCutter'
import './editor.css'
import { Select } from './Select'
import { TitlesEditor } from './TitlesEditor'
import { useCoverSwatches } from './useCoverSwatches'
import { dataBlob, useCropper, useSheetCutter } from './useCropper'
import { SONG_LANGS, isSongLang, type SongLang } from '../lumina/core/songLang'
import { ColorPicker } from './ColorPicker'
import { Range } from './Range'

export interface EditorSection {
  id: string
  titleKey:
    | 'packaging.editor.sections.release'
    | 'packaging.editor.sections.meta'
    | 'packaging.editor.sections.titles'
    | 'packaging.editor.sections.art'
    | 'packaging.editor.sections.pack'
    | 'packaging.editor.sections.booklet'
    | 'packaging.editor.sections.extras'
    | 'packaging.editor.sections.photos'
    | 'packaging.editor.sections.lyrics'
    | 'packaging.editor.sections.acc'
    | 'packaging.editor.sections.kinds'
    | 'packaging.editor.sections.langs'
    | 'library.album.musicFiles'
    | 'library.collection.title'
}

const EDITOR_SECTIONS: EditorSection[] = [
  { id: 'ed-release', titleKey: 'packaging.editor.sections.release' },
  { id: 'ed-meta', titleKey: 'packaging.editor.sections.meta' },
  { id: 'ed-copy', titleKey: 'library.collection.title' },
  { id: 'ed-titles', titleKey: 'packaging.editor.sections.titles' },
  { id: 'ed-langs', titleKey: 'packaging.editor.sections.langs' },
  { id: 'ed-art', titleKey: 'packaging.editor.sections.art' },
  { id: 'ed-pack', titleKey: 'packaging.editor.sections.pack' },
  { id: 'ed-booklet', titleKey: 'packaging.editor.sections.booklet' },
  { id: 'ed-extras', titleKey: 'packaging.editor.sections.extras' },
  { id: 'ed-photos', titleKey: 'packaging.editor.sections.photos' },
  { id: 'ed-lyrics', titleKey: 'packaging.editor.sections.lyrics' },
  { id: 'ed-kinds', titleKey: 'packaging.editor.sections.kinds' },
  { id: 'ed-acc', titleKey: 'packaging.editor.sections.acc' },
  { id: 'ed-files', titleKey: 'library.album.musicFiles' },
]

/** The sections in use: the disc's only while discs are kept track of. */
export function useEditorSections() {
  const collection = useUI((s) => !!s.me?.collection)
  return EDITOR_SECTIONS.filter((s) => collection || s.id !== 'ed-copy')
}

interface Props {
  album: AlbumDetail
  onChanged: (a: AlbumDetail) => void
}

/** every editable part of an album, as sections of the edit page */
export function AlbumEditor({ album, onChanged, onShowCase, request, onRequested }: Props & {
  onShowCase?: (view: 'open') => void
  /** an original to cut at once, chosen on the page of the originals */
  request?: { original: Original; target: ScanTarget }
  onRequested?: () => void
}) {
  const t = useT()
  const sections = useEditorSections()
  const applyAlbum = (fresh: AlbumDetail) => {
    usePlayer.getState().syncSongDetails(fresh.discs.flatMap((d) => d.tracks))
    onChanged(fresh)
  }
  const refresh = async () => applyAlbum(await api.album(album.id))
  const timer = useRef(0)
  // The settings are saved whole, so every save starts from the newest ones and
  // takes the place of one that still waits: it would undo what came after it.
  const newest = useRef({ of: album.packaging, packaging: album.packaging })
  if (newest.current.of !== album.packaging) newest.current = { of: album.packaging, packaging: album.packaging }
  const withPatch = (patch: Packaging) => {
    clearTimeout(timer.current)
    return (newest.current.packaging = { ...newest.current.packaging, ...patch })
  }
  const savePackaging = (patch: Packaging) => api.savePackaging(album.id, withPatch(patch))
  // update the case at once, save a moment later (sliders send many changes)
  const setPackaging = (patch: Packaging) => {
    const next = withPatch(patch)
    onChanged({ ...album, packaging: next })
    const save = () => void api.savePackaging(album.id, next).catch((e) => toast((e as Error).message, 'error'))
    if ('blankPanels' in patch || 'blankDiscs' in patch) save()
    else timer.current = window.setTimeout(save, 350)
  }

  // scans of the MusicBrainz release go through the same cutting as uploads
  const art = useRef<ArtHandle>(null)
  const booklet = useRef<PagesHandle>(null)
  const importScan: ImportScan = async (target, scan) => {
    if (target === 'page') return booklet.current!.add(scan)
    const optional = target === 'obi' || target === 'slipcase' ? target : undefined
    const turnOn = optional && !album.packaging?.[optional === 'obi' ? 'obiEnabled' : 'slipcaseEnabled']
    if (turnOn) {
      await art.current!.toggle(optional, true)
      // cutting needs the part drawn
      await new Promise((r) => setTimeout(r, 50))
    }
    const saved = await art.current!.add(target, scan)
    if (turnOn && !saved) await art.current!.toggle(optional, false)
    return saved
  }
  const asked = useRef<object>(undefined)
  useEffect(() => {
    if (!request || asked.current === request) return
    asked.current = request
    onRequested?.()
    document.getElementById(request.target === 'page' ? 'ed-booklet' : 'ed-art')?.scrollIntoView({ block: 'start' })
    void importScan(request.target, request.original)
  })
  const applyDetails = async (meta: MetaPatch, titles: Record<string, string>, lang: string) => {
    const o = album.original
    const own = { title: o.name, artist: o.artist, year: String(o.year || ''), releaseDate: o.releaseDate ?? '' }
    if (Object.keys(meta).length) {
      const f = { ...metaOverrides(album), ...meta }
      for (const key of ['title', 'artist', 'year', 'releaseDate'] as const) if (meta[key] === own[key]) f[key] = ''
      await saveMeta(album.id, f)
    }
    if (Object.keys(titles).length) {
      const songs = album.discs.flatMap((d) => d.tracks)
      const names = songs.flatMap((s) => {
        if (!titles[s.id]) return []
        const n = namesOf(s)
        return [[s.id, tidyNames({ main: lang, titles: { ...n.titles, [lang]: titles[s.id] } }, fileTitle(s))] as const]
      })
      await api.saveSongTitles(album.id, Object.fromEntries(names))
    }
    await refresh()
  }

  const parts: Record<string, React.ReactNode> = {
    'ed-release': <ReleaseTools album={album} onChanged={refresh} onApply={applyDetails} onImport={importScan} onFanart={(asset) => art.current!.fanart(asset)} />,
    // the form starts over when its values were changed elsewhere
    'ed-meta': <MetaForm key={[album.name, album.artist, album.year, album.releaseDate, album.digital].join('\n')} album={album} onSaved={refresh} />,
    'ed-copy': <CopyForm key={JSON.stringify(album.copy)} album={album} onSaved={refresh} />,
    'ed-titles': <TitlesEditor album={album} onChanged={applyAlbum} />,
    'ed-langs': <LangTools album={album} onChanged={refresh} />,
    'ed-art': <ArtworkSheets handle={art} album={album} set={setPackaging} savePack={savePackaging} onChanged={refresh} onShowCase={onShowCase} />,
    'ed-pack': <PackagingForm set={setPackaging} album={album} onChanged={onChanged} />,
    'ed-booklet': <BookletEditor handle={booklet} album={album} set={setPackaging} onChanged={onChanged} />,
    'ed-extras': <ExtrasEditor album={album} onChanged={onChanged} />,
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
    'ed-files': <AlbumFiles album={album} onChanged={refresh} />,
  }
  return (
    <div className="editor">
      {sections.map((s) => (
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
    releaseDate: album.releaseDate && album.releaseDate !== o.releaseDate ? album.releaseDate : '',
    digital: !!album.digital,
    genre: album.genre && album.genre !== o.genre ? album.genre : '',
    color: album.color ?? '',
    ink: album.ink ?? '',
    notes: album.notes,
    obiText: album.obiText,
  }
}

const saveMeta = (id: string, f: ReturnType<typeof metaOverrides>) => api.saveAlbumMeta(id, { ...f, year: Number(f.year) || 0 })

function MetaForm({ album, onSaved }: { album: AlbumDetail; onSaved: () => Promise<void> }) {
  const t = useT()
  const o = album.original
  const [f, setF] = useState(() => metaOverrides(album))
  const [saving, setSaving] = useState(false)
  const set = (k: Exclude<keyof typeof f, 'digital'>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  const save = async () => {
    setSaving(true)
    try {
      await saveMeta(album.id, f)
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
        <input className="input" name="year" inputMode="numeric" value={f.year} placeholder={o.year ? String(o.year) : 'YYYY'} maxLength={4}
          onChange={(e) => setF({ ...f, year: e.target.value.replace(/\D/g, '') })} />
        <small className="faint">{t('packaging.editor.meta.yearHint')}</small>
      </label>
      <label className="field">
        {t('packaging.editor.meta.releaseDate')}
        <input className="input" name="releaseDate" value={f.releaseDate} onChange={set('releaseDate')} placeholder={o.releaseDate ?? 'YYYY-MM-DD'} maxLength={10} />
        <small className="faint">{t('packaging.editor.meta.releaseDateHint')}</small>
      </label>
      <label className="field span2">
        {t('packaging.editor.meta.genre')}
        <input className="input" value={f.genre} onChange={set('genre')} placeholder={o.genre} />
      </label>
      <label className="ed-check span2">
        <input type="checkbox" name="digital" checked={f.digital} onChange={(e) => setF({ ...f, digital: e.target.checked })} />
        <span>
          {t('library.digital')}
          <small className="faint">{t('packaging.editor.meta.digitalHint')}</small>
        </span>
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
      <ColorPicker aria-label={t('lyrics.lumina.settings.customColor')} value={value || '#444444'} onChange={change} />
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
type CardKind = Exclude<SheetKind, 'page' | 'extra' | SideKind>
/** the outer case's sides above and below: strips on the outer case's card */
type SideKind = 'slipcaseTop' | 'slipcaseBottom'
/** the album cover is not printed on a sheet, but is edited next to them */
type ArtCardKind = CardKind | 'cover'
const PLASTIC_SHEETS: CardKind[] = ['booklet', 'inlay', 'inlayInside']
const PAPER_SHEETS: CardKind[] = ['jacket', 'jacketInside']

interface ArtHandle {
  /** cuts and saves a picture; false when that was cancelled or failed */
  add: ImportScan
  fanart: (asset: Asset) => Promise<void>
  toggle: (key: 'obi' | 'slipcase', on: boolean) => Promise<boolean>
}

function ArtworkSheets({ handle, album, set, savePack, onChanged, onShowCase }: { handle: RefObject<ArtHandle | null>; album: AlbumDetail; set: (patch: Packaging) => void; savePack: (patch: Packaging) => Promise<unknown>; onChanged: () => Promise<void>; onShowCase?: (view: 'open') => void }) {
  const t = useT()
  const [busy, setBusy] = useState<string | null>(null)
  const [crop, cropper] = useCropper()
  const [cut, cutter] = useSheetCutter()
  const [pickOriginals, picker] = useOriginalPicker(album.id)
  const pack = useMemo(() => packAlbum(album), [album])
  const art = useCaseArt(album)
  /** what new pictures are made from; `art` is only shown */
  const originals = useCaseArt(album, 0, true)
  const find = (kind: Asset['kind'], disc?: number) => album.assets.find((a) => a.kind === kind && (disc === undefined || a.discNo === disc))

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
    slipcase_top: art.slipcase?.top ?? '',
    slipcase_bottom: art.slipcase?.bottom ?? '',
  }
  const slipSpine = previews[outerSpinePanel(art.hasPlasticShell, 'left')]

  /**
   * One panel of an OBI or outer case scanned alone takes its place in the
   * unfolded strip; the other panels stay as they are (uploaded or generated).
   */
  const replacePanel = async (kind: 'obi' | 'slipcase', res: SheetCut, source: string): Promise<{ whole: string; patch: Packaging }> => {
    const full = getSheet(kind, pack).layouts[0]
    const at = full.findIndex((p) => p.id === res.layout[0].id)
    const image = new Image()
    image.src = source
    await image.decode()
    const part = { url: cutOut(image, res.whole!, 4096), from: 0, to: 1 }
    if (kind === 'obi') {
      const obi = originals.obi!
      const mm = [obi.backMm, obi.depthMm, obi.frontMm]
      const total = mm[0] + mm[1] + mm[2]
      const lines = [0, mm[0] / total, (mm[0] + mm[1]) / total, 1]
      const keys = ['backWidthMm', 'spineWidthMm', 'frontWidthMm'] as const
      const limits = OBI_DIMENSION_LIMITS[keys[at]]
      mm[at] = Math.round(Math.max(limits.min, Math.min(limits.max, res.widthsMm[0])) * 10) / 10
      const sources = mm.map((_, i) => (i === at ? part : { url: exactCopy(obi.url), from: lines[i], to: lines[i + 1] }))
      const dims = getObiDimensions(pack)
      return {
        whole: await composePanels(sources, mm, obi.heightMm),
        patch: { obiDimensions: { backWidthMm: dims.backWidthMm, spineWidthMm: dims.spineWidthMm, frontWidthMm: dims.frontWidthMm, heightMm: dims.heightMm, [keys[at]]: mm[at] } },
      }
    }
    const slip = originals.slipcase!
    const [a, b] = slip.folds
    const spans = [[0, a], [a, b], [b, 1]]
    const totalMm = full.reduce((sum, p) => sum + p.mm, 0)
    // without a scan the outer case repeats the back, spine and front of the case
    const slipSpineScan = art.hasPlasticShell ? originals.rightSpineInlay : originals.spineInlay
    const same = [originals.backInlay, slipSpineScan, originals.frontCover]
    const sources = spans.map(([from, to], i) => (i === at ? part : slip.url ? { url: exactCopy(slip.url), from, to } : { url: exactCopy(same[i]), from: 0, to: 1 }))
    return {
      whole: await composePanels(sources, spans.map(([from, to]) => (to - from) * totalMm), getSheet('slipcase', pack).heightMm),
      patch: { slipcaseFolds: [a, b] },
    }
  }

  const saveCut = async (kind: SheetKind, res: SheetCut, original: number, source: string) => {
    let patch = sheetPackaging(kind, res, pack)
    // Back above front: the booklet folds over its top, so in the lid, upright
    // in the case, its back shows upside down.
    if (kind === 'booklet' && res.stacked && res.layout.some((p) => p.id === 'booklet_back')) {
      patch = { ...patch, bookletBackTurn: 180 }
      onShowCase?.('open')
    }
    if (res.whole && res.layout.length === 1 && (kind === 'obi' || kind === 'slipcase')) {
      // put together from several pictures: the one kind that is stored itself
      const replaced = await replacePanel(kind, res, source)
      await api.uploadAsset(album.id, kind, await dataBlob(replaced.whole))
      patch = replaced.patch
    } else if (res.whole) await api.cutAsset(album.id, kind as 'obi' | 'slipcase', { original, cut: res.whole })
    for (const [i, c] of res.cuts.entries()) await api.cutAsset(album.id, res.layout[i].id as SlicedPanel, { original, cut: c })
    const remaining = art.blankPanels.filter(id => !res.layout.some(panel => panel.id === id))
    if (remaining.length !== art.blankPanels.length) patch.blankPanels = remaining.length ? remaining : undefined
    if (Object.keys(patch).length) await savePack(patch)
    await onChanged()
  }

  // the cover's colours become choices for the case
  const coverChanged = async (url: string) => {
    const palette = await readCoverPalette(url).catch(() => null)
    if (palette) await savePack({ coverSwatches: palette.swatches })
    await onChanged()
  }
  /** the library's cover is shown again, and the colours of the removed one go with it */
  const removeCover = (asset: Asset) =>
    run('cover', async () => {
      await api.deleteAsset(asset.id)
      const used = isCoverPalette(album.packaging?.artworkPalette)
      const palette = used && album.sourceCoverUrl ? await readCoverPalette(sized(album.sourceCoverUrl, 600)!).catch(() => null) : null
      await savePack({ coverSwatches: palette?.swatches, ...(used && !palette && { artworkPalette: undefined }) })
      await onChanged()
    })

  // A cover is a digital picture, so an uploaded one is kept apart from the
  // scans; it can be cut from one of those too.
  const uploadCover = (from: File | Original) =>
    run('cover', async () => {
      const file = from instanceof File
      if (file) checkArtwork(from)
      const source = file ? URL.createObjectURL(from) : from.url
      try {
        const res = await crop({ source, name: from.name })
        if (!res) return false
        const picture = res.picture()
        if (file) await api.uploadCover(album.id, from, res.cut)
        else await api.cutAsset(album.id, 'cover', { original: from.id, cut: res.cut })
        await coverChanged(picture)
      } finally {
        if (file) URL.revokeObjectURL(source)
      }
    })

  const uploadDisc = (no: number, from: File | Original) =>
    run('disc' + no, () =>
      withOriginal(album.id, from, async (original, source) => {
        const res = await crop({ source, name: from.name, round: true })
        if (!res) return false
        await api.cutAsset(album.id, 'disc', { original: original.id, cut: res.cut }, no)
        if (album.packaging?.discCoverFill?.[String(no)] || pack.blankDiscs?.includes(no)) await setDiscCoverFill(no, false)
        await onChanged()
      }),
    )

  const upload = (kind: SheetKind, from: File | Original) =>
    run(kind, () =>
      withOriginal(album.id, from, async (original, source) => {
        const sheet = getSheet(kind, pack)
        const stacked = kind === 'booklet' && album.packaging?.bookletOpens === 'top' && album.packaging.bookletFormat !== 'sheet'
        const res = await cut({ source, name: from.name, sheet, stacked })
        if (!res) return false
        await saveCut(kind, res, original.id, source)
      }),
    )
  const pickFor = (use: (o: Original) => Promise<boolean>) => void pickOriginals().then((list) => list && use(list[0]))

  /**
   * How a sheet was cut, to do it again: from the original its panels share, or
   * for pictures stored without one, those pictures side by side.
   */
  const lastCut = (sheet: Sheet): { initial: InitialCut; original?: number; join?: string[] } | null => {
    if (sheet.whole) {
      const asset = find(sheet.kind as 'obi' | 'slipcase')
      if (!asset) return null
      let folds = art.slipcase?.folds ?? [0.45, 0.55]
      if (sheet.kind === 'obi') {
        if (!art.obi) return null
        const { backMm, depthMm, frontMm } = art.obi
        const total = backMm + depthMm + frontMm
        folds = [backMm / total, (backMm + depthMm) / total]
      }
      const lines = [0, ...folds, 1]
      if (!asset.original || !asset.cut) return { initial: { layout: 0, lines }, join: [asset.url] }
      const { x, y, w, h, rotation } = asset.cut
      return { initial: { layout: 0, lines: lines.map((v) => x + v * w), top: y, bottom: y + h, rotation }, original: asset.original }
    }
    for (const layout of sheet.layouts.keys()) {
      const parts = sheet.layouts[layout].map((p) => find(p.id as SlicedPanel))
      if (!parts.every((a) => !!a)) continue
      if (parts.every((a) => !a.original)) return { initial: { layout, lines: [] }, join: parts.map((a) => a.url) }
      const original = parts[0].original
      if (!original || !parts.every((a) => a.original === original && a.cut)) continue
      const across = linesOf(parts.map((a) => a.cut!))
      if (across) return { initial: { layout, ...across }, original }
      const below = sheet.stackedLayouts?.[layout].map((p) => layDown(find(p.id as SlicedPanel)!.cut as PictureCut))
      const stacked = below && linesOf(below)
      if (stacked) return { initial: { layout, ...stacked, stacked: true }, original }
    }
    return null
  }

  const recut = (sheet: Sheet) =>
    run(sheet.kind, async () => {
      const last = lastCut(sheet)
      if (!last) return false
      const name = t('packaging.editor.art.recutName', { label: t(`packaging.sheets.names.${sheet.kind}`) })
      if (last.original) {
        const original = (await api.originals(album.id)).find((o) => o.id === last.original)
        if (!original) throw new Error(t('common.errors.notFound'))
        const res = await cut({ source: original.url, name: original.name, sheet, initial: last.initial })
        if (res) await saveCut(sheet.kind, res, original.id, original.url)
        return
      }
      // the best there is becomes the original
      const joined = await joinPanels(last.join!)
      const lines = last.initial.lines.length ? last.initial.lines : joined.lines
      const res = await cut({ source: joined.source, name, sheet, initial: { ...last.initial, lines } })
      if (res) await saveCut(sheet.kind, res, (await api.uploadOriginal(album.id, await dataBlob(joined.source), name)).id, joined.source)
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
    add: (target, from) => {
      const no = targetDisc(target)
      if (no !== undefined) return uploadDisc(no, from)
      return target === 'cover' ? uploadCover(from) : upload(target as SheetKind, from)
    },
    toggle,
    fanart: async (asset) => {
      if (asset.kind === 'cover') return coverChanged(asset.url)
      const no = asset.discNo!
      if (album.packaging?.discCoverFill?.[String(no)] || pack.blankDiscs?.includes(no)) await setDiscCoverFill(no, false)
      await onChanged()
    },
  }))

  const coverFetched = (cover: Asset) => coverChanged(cover.url)

  const setDiscCoverFill = (discNo: number, on: boolean) => {
    const next = { ...album.packaging?.discCoverFill }
    if (on) next[String(discNo)] = true
    else delete next[String(discNo)]
    return savePack({ blankDiscs: pack.blankDiscs?.filter(n => n !== discNo), discCoverFill: Object.keys(next).length ? next : undefined })
  }

  /** the outer case above and below: a scan each, else paper of one colour */
  const slipcaseSides = () => {
    const auto = slipcasePaper(art.color)
    return (
      <div className="ed-slip-sides">
        {(['slipcaseTop', 'slipcaseBottom'] as const).map((kind) => {
          const sheet = getSheet(kind, pack)
          const { id, mm } = sheet.layouts[0][0]
          const asset = find(id as SlicedPanel)
          return (
            <SideStrip
              key={kind}
              kind={kind}
              url={asset?.url}
              ai={asset?.ai}
              color={art.slipcase!.color}
              aspect={mm / sheet.heightMm}
              busy={busy === kind}
              disabled={busy !== null}
              onFile={(f) => void upload(kind, f)}
              onPick={() => pickFor((o) => upload(kind, o))}
              onRemove={asset ? () => void removeAsset(kind, asset) : undefined}
            />
          )
        })}
        <label className="ed-slip-color">
          <span>
            {t('packaging.editor.art.slipcaseColor')}
            <small className="faint">{t('packaging.editor.art.slipcaseColorHint')}</small>
          </span>
          <ColorInput value={art.slipcase!.color} defaultColor={auto} onChange={(v) => set({ slipcaseColor: v === auto ? undefined : v })} />
        </label>
      </div>
    )
  }

  const renderSheet = (kind: CardKind, hidden = false) => {
    const sheet = getSheet(kind, pack)
    const layout = sheet.layouts[0]
    const switchable = kind === 'obi' || kind === 'slipcase'
    const ids = layout.map(p => p.id)
    const removed = ids.every(id => art.blankPanels.includes(id))
    const changePanels = (parts: PanelId[], remove: boolean) => {
      const next = new Set(art.blankPanels)
      for (const id of parts) {
        if (remove) next.add(id)
        else next.delete(id)
      }
      set({ blankPanels: next.size ? [...next] : undefined })
    }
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
      const same = [previews.back, slipSpine, previews.front]
      shown = layout.map((p, i) => ({ ...p, ...(url ? { background: panelBackground(url, spans[i][0], spans[i][1]) } : { url: same[i] }) }))
    } else {
      shown = layout.map((p) => {
        if (art.blankPanels.includes(p.id)) return p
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
        onPick={() => pickFor((o) => upload(kind, o))}
        removed={removed}
        onDelete={switchable ? () => void toggle(kind, false) : () => changePanels(ids, !removed)}
        onRecut={!removed && lastCut(sheet) ? () => void recut(sheet) : undefined}
      >
        {switchable ? (
          <>
            <PanelState label="" uploaded={!!whole} ai={whole?.ai} onRemove={whole ? () => void removeAsset(kind, whole) : undefined} />
            {kind === 'obi' && (
              <label className="ed-check ed-obi-reversed">
                <input
                  type="checkbox"
                  checked={!!pack.obiReversed}
                  disabled={busy !== null}
                  onChange={(e) => set({ obiReversed: e.target.checked || undefined })}
                />
                <span>
                  {t('packaging.editor.pack.obiReversed')}
                  <small className="faint">{t('packaging.editor.pack.obiReversedHint')}</small>
                </span>
              </label>
            )}
          </>
        ) : (
          layout.map((p) => {
            const id = p.id as SlicedPanel
            const asset = find(id)
            const blank = art.blankPanels.includes(id)
            return (
              <PanelState
                key={id}
                blank={blank}
                onBlank={() => changePanels([id], !blank)}
                label={t(`packaging.sheets.panels.${id}`)}
                uploaded={!!asset}
                ai={asset?.ai}
                source={id === 'front' && !asset ? 'cover' : undefined}
                onRemove={asset ? () => void removeAsset(kind, asset) : undefined}
              />
            )
          })
        )}
        {kind === 'slipcase' && art.slipcase && slipcaseSides()}
        {kind === 'booklet' && art.insideFrontCover && (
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
        onPick={() => pickFor(uploadCover)}
      >
        <PanelState
          label={t('packaging.sheets.panels.cover')}
          uploaded={!!asset}
          ai={asset?.ai}
          fetchedFrom={asset?.source && COVER_SOURCES[asset.source]}
          source={asset ? undefined : 'library'}
          onRemove={asset ? () => void removeCover(asset) : undefined}
        />
        {(!asset || asset.source) && <CoverFinder albumId={album.id} albumName={album.name} disabled={busy !== null} onFetched={coverFetched} />}
      </SheetCard>
    )
  }

  return (
    <>
      <p className="faint ed-hint">{t('packaging.editor.art.hint')}</p>
      <Link className="btn ghost sm" to={`/album/${encodeURIComponent(album.id)}/prints`}>
        <Images size={14} /> {t('packaging.prints.title')}
      </Link>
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
          const blank = typeof art.discLabels[i] !== 'string'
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
              blank={blank}
              onBlank={!d.format || d.format === 'cd' ? () => {
                const next = new Set(pack.blankDiscs)
                if (blank) next.delete(no)
                else next.add(no)
                set({ blankDiscs: next.size ? [...next] : undefined })
              } : undefined}
              custom={!!asset}
              ai={asset?.ai}
              coverFill={coverFill}
              busy={busy === key}
              onFile={(file) => void uploadDisc(no, file)}
              onPick={() => pickFor((o) => uploadDisc(no, o))}
              onUseCover={
                album.coverUrl && (!coverFill || blank)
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
      {picker}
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
  onPick: () => void
  removed?: boolean
  onDelete?: () => void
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
            {p.onDelete && <DeletePrint removed={p.removed} disabled={p.disabled} onClick={p.onDelete} />}
            {p.onRecut && (
              <button type="button" className="btn ghost sm" disabled={p.disabled} onClick={p.onRecut}>
                <Scissors size={14} /> {t('packaging.editor.art.recut')}
              </button>
            )}
            <PickOriginalButton disabled={p.disabled} onClick={p.onPick} />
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

/** The outer case seen from above or below, with the front's edge at the bottom of the top side and at the top of the bottom one. */
function SideStrip(p: {
  kind: SideKind
  url?: string
  ai?: boolean
  color: string
  aspect: number
  busy: boolean
  disabled: boolean
  onFile: (f: File) => void
  onPick: () => void
  onRemove?: () => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const pick = () => input.current?.click()
  return (
    <div className="ed-slip-side" data-side={p.kind}>
      <div className="ed-slip-side-head">
        <PanelState label={t(`packaging.sheets.panels.${p.kind === 'slipcaseTop' ? 'slipcase_top' : 'slipcase_bottom'}`)} uploaded={!!p.url} ai={p.ai} source="color" onRemove={p.onRemove} />
        <PickOriginalButton disabled={p.disabled} onClick={p.onPick} />
        <button type="button" className="btn ghost sm" disabled={p.disabled} onClick={pick}>
          {p.busy ? <span className="spinner" /> : <Upload size={14} />} {t('packaging.editor.art.uploadSheet')}
        </button>
      </div>
      <div
        className={'ed-sheet-art' + (over ? ' over' : '')}
        style={{ aspectRatio: p.aspect, background: p.color }}
        title={t('packaging.editor.art.dropTitle')}
        onClick={() => !p.disabled && pick()}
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
        {p.url && <img src={p.url} alt="" />}
      </div>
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

function DeletePrint({ removed, disabled, onClick }: { removed?: boolean; disabled?: boolean; onClick: () => void }) {
  const t = useT()
  return (
    <button type="button" className="btn ghost sm" disabled={disabled} onClick={onClick}>
      {t(removed ? 'common.actions.reset' : 'common.actions.delete')}
    </button>
  )
}

function PanelState({ label, uploaded, ai, fetchedFrom, source, onRemove, blank, onBlank }: {
  blank?: boolean
  onBlank?: () => void
  label: string
  uploaded: boolean
  /** cut from what an image model made of a scan */
  ai?: boolean
  /** name of the catalogue the picture is from, when it was not uploaded */
  fetchedFrom?: string
  /** what is shown when none was uploaded: the library's picture, the album cover, or a plain colour */
  source?: 'library' | 'cover' | 'color'
  onRemove?: () => void
}) {
  const t = useT()
  const remove = t(fetchedFrom ? 'packaging.covers.remove' : 'packaging.editor.art.deleteRestore')
  return (
    <span className="ed-panel-state">
      {label}
      {blank ? <span className="chip">{t('common.actions.deleted')}</span> : ai ? <AIMark /> : <span className={'chip' + (uploaded ? ' accent' : '')}>
        {fetchedFrom
          ? t('packaging.covers.from', { source: fetchedFrom })
          : t(
              uploaded
                ? 'packaging.editor.art.uploaded'
                : source === 'library'
                  ? 'packaging.editor.art.fromLibrary'
                  : source === 'cover'
                    ? 'packaging.editor.art.usingCover'
                    : source === 'color'
                      ? 'packaging.editor.art.plainColor'
                      : 'packaging.editor.art.autoGenerated',
            )}
      </span>}
      {onBlank && <DeletePrint removed={blank} onClick={onBlank} />}
      {!blank && onRemove && (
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
  blank: boolean
  onBlank?: () => void
  url: DiscArtwork
  custom: boolean
  ai?: boolean
  coverFill: boolean
  busy: boolean
  onFile: (f: File) => void
  onPick: () => void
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
        <DiscLabel art={p.url} />
        {p.busy && (
          <div className="ed-slot-busy">
            <span className="spinner" />
          </div>
        )}
      </div>
      <div className="ed-slot-foot">
        <span>{p.label}</span>
        {p.onBlank && <DeletePrint removed={p.blank} disabled={p.busy} onClick={p.onBlank} />}
        {p.blank && <span className="chip">CD-R</span>}
        {!p.blank && p.custom && (p.ai ? <AIMark /> : <span className="chip accent">{t('packaging.editor.art.uploaded')}</span>)}
        {!p.blank && p.coverFill && <span className="chip accent">{t('packaging.editor.art.usingCover')}</span>}
        {!p.blank && !p.custom && !p.coverFill && <span className="chip">{t('packaging.editor.art.autoGenerated')}</span>}
        {!p.blank && p.onRemove && (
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
      <PickOriginalButton disabled={p.busy} onClick={p.onPick} />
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
  // the colours of a cover brought into Liner were saved with it; the library's, which may change, are read here
  const saved = p.coverSwatches?.length && album.assets.some((a) => a.kind === 'cover')
  const read = useCoverSwatches(saved ? undefined : (sized(album.coverUrl, 600) ?? ''))
  const swatches = read ?? p.coverSwatches ?? read // null: there is no cover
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

  const palettes = [...getCoverPalettes(swatches ?? undefined), ...artworkPalettes]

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
            <button key={x.id} className={'ed-swatch' + (p.artworkPalette === x.id ? ' on' : '')} onClick={() => set({ artworkPalette: x.id, ...(isCoverPalette(x.id) && { coverSwatches: swatches ?? undefined }) })}>
              <span style={{ background: `linear-gradient(135deg, ${x.color} 55%, ${x.ink} 55% 75%, ${x.accent} 75%)` }} />
              {getPaletteLabel(x.id, t)}
            </button>
          ))}
          {swatches !== undefined && !swatches?.length && <span className="faint ed-mini">{t('packaging.editor.pack.paletteCoverHint')}</span>}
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
      <Range min={min} max={max} step={step} value={value} onChange={onChange} />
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

function BookletEditor({ handle, album, onChanged, set }: Props & { handle: RefObject<PagesHandle | null>; set: (patch: Packaging) => void }) {
  const format = album.packaging?.bookletFormat ?? 'booklet'
  const opens = album.packaging?.bookletOpens ?? 'side'
  /** pages turn up / panels unfold downward (a poster has no single direction) */
  const top = opens === 'top' && format !== 'sheet'
  const [preview, setPreview] = useState(false)
  const latest = useRef(album)
  latest.current = album
  const t = useT()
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
        {format !== 'sheet' && <OpeningSelect value={opens} onChange={(bookletOpens) => set({ bookletOpens })} />}
        <button className="btn sm ghost" onClick={() => setPreview(true)}>
          {t('packaging.editor.booklet.preview')}
        </button>
      </div>
      <FoldHint format={format} top={top} />
      {preview && <BookletReader album={album} onClose={() => setPreview(false)} />}
      <PagesEditor
        albumId={album.id}
        handle={handle}
        initial={album.booklet}
        sheet={getSheet('page', pack)}
        stacked={top}
        tracks={tracks}
        textPages
        emptyHint={t('packaging.editor.booklet.emptyHint')}
        add={(page) => api.addBookletPage(album.id, page)}
        reorder={(ids) => api.reorderBooklet(album.id, ids)}
        pick={(reply) => reply.booklet}
        onPages={(booklet) => onChanged({ ...latest.current, booklet })}
      />
    </div>
  )
}

function LyricsTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const netease = useUI((s) => !!s.me?.netease) // else there is only one source
  const first = useLyricsFirst()
  // marked accompaniments / instrumentals have no lyrics to match
  const total = album.discs.reduce((n, d) => n + d.tracks.filter((tr) => !tr.kind).length, 0)
  const have = album.discs.reduce((n, d) => n + d.tracks.filter((tr) => tr.hasLyrics).length, 0)
  const run = async (overwrite: boolean) => {
    setBusy(true)
    try {
      const r = await api.autoAlbumLyrics(album.id, overwrite, firstParam(first))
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
        {netease && (
          <Select
            aria-label={t('settings.server.lyricsFirst')}
            value={first}
            disabled={busy}
            onChange={pickLyricsFirst}
            options={lyricsFirstOptions(t)}
          />
        )}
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
    const likely = tracks.filter((tr) => !tr.kind && (tr.isAccompaniment || isTitledAccompaniment(tr)))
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
