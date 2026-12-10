import { Reorder } from 'motion/react'
import { AudioLines, Check, Crop, Disc3, GripVertical, ImagePlus, Plus, Sparkles, Trash2, Type, Upload, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { api, sized, type AlbumDetail, type Asset, type BookletPage, type Packaging } from '../api/client'
import { guessAccompaniment, sortAccompanimentCandidates } from '../lib/accompaniment'
import { fmtTime } from '../lib/format'
import { usePlayer } from '../store/player'
import { getSpineWidthMm, MAX_SPINE_WIDTH_MM, MIN_SPINE_WIDTH_MM, SPINE_HEIGHT_MM } from '../packaging/album'
import { caseArt } from '../packaging/caseArt'
import { readCoverPalette } from '../packaging/coverPalette'
import { getArtworkCrop, type ArtworkKind } from '../packaging/cropArtwork'
import { DISC_FORMATS } from '../packaging/disc'
import { artworkPalettes, artworkThemes, getCoverPalettes, getDiscArtwork } from '../packaging/generatedCover'
import { DISC_FORMAT_LABELS, PALETTE_LABELS, THEME_LABELS } from '../packaging/labels'
import { packAlbum } from '../packaging/liner'
import { getObiDimensions, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import { readArtwork } from '../packaging/readArtwork'
import { dataBlob, useCropper } from './useCropper'
import { toast } from '../store/ui'
import './editor.css'

export interface EditorSection {
  id: string
  title: string
}

export const EDITOR_SECTIONS: EditorSection[] = [
  { id: 'ed-meta', title: '基本信息' },
  { id: 'ed-art', title: '封面与包装' },
  { id: 'ed-pack', title: '包装设置' },
  { id: 'ed-booklet', title: '歌词本' },
  { id: 'ed-lyrics', title: '歌词' },
  { id: 'ed-acc', title: '伴奏关联' },
]

interface Props {
  album: AlbumDetail
  onChanged: (a: AlbumDetail) => void
}

/** every editable part of an album, as sections of the edit page */
export function AlbumEditor({ album, onChanged }: Props) {
  const refresh = async () => onChanged(await api.album(album.id))
  const parts: Record<string, React.ReactNode> = {
    'ed-meta': <MetaForm album={album} onSaved={refresh} />,
    'ed-art': <ArtworkSlots album={album} onChanged={refresh} />,
    'ed-pack': <PackagingForm album={album} onChanged={onChanged} />,
    'ed-booklet': <BookletEditor album={album} onChanged={(booklet) => onChanged({ ...album, booklet })} />,
    'ed-lyrics': <LyricsTools album={album} onChanged={refresh} />,
    'ed-acc': <AccompanimentTools album={album} onChanged={refresh} />,
  }
  return (
    <div className="editor">
      {EDITOR_SECTIONS.map((s) => (
        <section key={s.id} id={s.id} className="ed-card">
          <h2 className="ed-card-title">{s.title}</h2>
          {parts[s.id]}
        </section>
      ))}
    </div>
  )
}

function MetaForm({ album, onSaved }: { album: AlbumDetail; onSaved: () => Promise<void> }) {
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
      toast('已保存', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ed-grid">
      <p className="faint ed-hint">留空表示使用 Navidrome 中的标签。这些修改只保存在 Liner，不会改动音乐文件。</p>
      <label className="field span2">
        专辑名
        <input className="input" value={f.title} onChange={set('title')} placeholder={o.name} />
      </label>
      <label className="field span2">
        艺术家
        <input className="input" value={f.artist} onChange={set('artist')} placeholder={o.artist} />
      </label>
      <label className="field">
        年份
        <input className="input" value={f.year} onChange={set('year')} placeholder={o.year ? String(o.year) : ''} inputMode="numeric" />
      </label>
      <label className="field">
        流派
        <input className="input" value={f.genre} onChange={set('genre')} placeholder={o.genre} />
      </label>
      <label className="field">
        盒身颜色
        <ColorInput value={f.color} onChange={(v) => setF({ ...f, color: v })} />
      </label>
      <label className="field">
        侧脊文字颜色
        <ColorInput value={f.ink} onChange={(v) => setF({ ...f, ink: v })} />
      </label>
      <label className="field span2">
        OBI 文字
        <input className="input" value={f.obiText} onChange={set('obiText')} placeholder="例如：初回限定盤" />
      </label>
      <label className="field span2">
        Liner notes
        <textarea className="textarea" style={{ fontFamily: 'var(--font)', fontSize: 14 }} rows={4} value={f.notes} onChange={set('notes')} />
      </label>
      <div className="span2" style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn primary" onClick={() => void save()} disabled={saving}>
          {saving ? <span className="spinner" /> : <Check size={16} />} 保存信息
        </button>
      </div>
    </div>
  )
}

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="ed-color">
      <input type="color" value={value || '#444444'} onChange={(e) => onChange(e.target.value)} />
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder="自动" />
      {value && (
        <button className="icon-btn sm" onClick={() => onChange('')} aria-label="清除">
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
  const [busy, setBusy] = useState<string | null>(null)
  const [crop, cropper] = useCropper()
  const pack = useMemo(() => packAlbum(album), [album])
  const art = useMemo(() => caseArt(pack), [pack])
  const find = (kind: Asset['kind'], disc?: number) => album.assets.find((a) => a.kind === kind && (disc === undefined || a.discNo === disc))
  const spineRatio = `${getSpineWidthMm(pack)} / ${SPINE_HEIGHT_MM}`
  const obi = art.obi

  const defs: Omit<SlotDef, 'asset'>[] = [
    { key: 'cover', kind: 'cover', crop: 'cover', label: '封面', ratio: '1', preview: sized(album.coverUrl, 400) ?? '' },
    { key: 'booklet_back', kind: 'booklet_back', crop: 'bookletBack', label: '歌词本背面', ratio: '1', preview: art.bookletBack },
    { key: 'back', kind: 'back', crop: 'back', label: '背面', ratio: '138 / 118', preview: art.back },
    { key: 'back_inside', kind: 'back_inside', crop: 'backInside', label: '盒内', ratio: '138 / 118', preview: art.backInside },
    { key: 'spine', kind: 'spine', crop: 'spine', label: '左侧脊', ratio: spineRatio, preview: art.spine },
    { key: 'spine_right', kind: 'spine_right', crop: 'rightSpine', label: '右侧脊', ratio: spineRatio, preview: art.spineRight },
    ...(obi
      ? [{ key: 'obi', kind: 'obi' as const, crop: 'obi' as const, label: 'OBI', ratio: `${obi.backMm + obi.depthMm + obi.frontMm} / ${obi.heightMm}`, preview: obi.url }]
      : []),
    ...(pack.discs ?? []).map((d, i) => {
      const no = album.discs[i]?.no ?? i + 1
      return {
        key: 'disc' + no,
        kind: 'disc' as const,
        crop: 'disc' as const,
        label: album.discs.length > 1 ? `碟面 ${no}` : '碟面',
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

  const upload = async (s: SlotDef, file: File) => {
    setBusy(s.key)
    try {
      const source = await readArtwork(file)
      setBusy(null)
      const res = await crop({
        source,
        name: file.name,
        profile: getArtworkCrop(s.crop, pack),
        resizeWidth: s.kind === 'spine' || s.kind === 'spine_right',
        obi: s.kind === 'obi' ? pack : undefined,
      })
      if (!res) return
      setBusy(s.key)
      await api.uploadAsset(album.id, s.kind, await dataBlob(res.source), s.disc)
      if (s.kind === 'disc' && album.packaging?.discCoverFill?.[String(s.disc ?? 1)]) {
        await setDiscCoverFill(s.disc ?? 1, false)
      }
      if (res.spineWidthMm) await savePack({ spineWidthMm: res.spineWidthMm })
      if (res.obiDimensions) await savePack({ obiDimensions: res.obiDimensions })
      if (s.kind === 'cover') {
        // the cover's colours feed the 封面浅色 / 封面深色 palettes
        const p = await readCoverPalette(res.source).catch(() => null)
        if (p) await savePack({ coverSwatches: p.swatches })
      }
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
      <p className="faint ed-hint">没有上传的部分会按专辑配色自动生成，碟面也可直接用封面填充。上传后按实物尺寸裁剪：封面 1:1、背面 138 × 118 mm、侧脊可调宽度、碟面只印在 Ø23–116 mm 之间。</p>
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
              onFile={(f) => void upload(s, f)}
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
  onFile: (f: File) => void
  onUseCover?: () => void
  onRemove?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div className="ed-slot">
      <div
        className={'ed-slot-art' + (p.round ? ' round' : '') + (p.coverFill ? ' cover-fill' : '') + (over ? ' over' : '') + (eval1(p.ratio) < 0.6 ? ' tall' : '')}
        style={{ aspectRatio: p.ratio }}
        onClick={() => input.current?.click()}
        title="点击或拖入图片上传并裁剪"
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
          <Crop size={15} /> 上传并裁剪
        </span>
        {p.busy && (
          <div className="ed-slot-busy">
            <span className="spinner" />
          </div>
        )}
      </div>
      <div className="ed-slot-foot">
        <span>{p.label}</span>
        {p.custom && <span className="chip accent">已上传</span>}
        {p.coverFill && <span className="chip accent">使用封面</span>}
        {p.generated && <span className="chip">自动生成</span>}
        {p.onRemove && (
          <button className="icon-btn sm" onClick={p.onRemove} aria-label="恢复自动生成" title="恢复自动生成">
            <Trash2 size={13} />
          </button>
        )}
      </div>
      {p.onUseCover && (
        <button type="button" className="btn ghost sm ed-slot-cover" onClick={p.onUseCover} disabled={p.busy} title="直接使用专辑封面填充光盘盘面">
          <Disc3 size={13} /> 用封面填充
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

/** OBI, spine width, disc types and the style of the generated artwork. */
function PackagingForm({ album, onChanged }: { album: AlbumDetail; onChanged: (a: AlbumDetail) => void }) {
  const p = album.packaging ?? {}
  const timer = useRef(0)
  const pack = useMemo(() => packAlbum(album), [album])
  const swatches = p.coverSwatches
  const hasObiScan = album.assets.some((a) => a.kind === 'obi')
  const hasSpineScan = album.assets.some((a) => a.kind === 'spine' || a.kind === 'spine_right')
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
  const palettes = [...getCoverPalettes(swatches), ...artworkPalettes]

  return (
    <div className="ed-pack">
      <div className="field">
        配色
        <div className="ed-swatches">
          <button className={'ed-swatch' + (!p.artworkPalette ? ' on' : '')} onClick={() => set({ artworkPalette: undefined })} title="使用盒身颜色（或封面取色）">
            <span style={{ background: `linear-gradient(135deg, ${pack.color} 55%, ${pack.ink} 55%)` }} />
            自动
          </button>
          {palettes.map((x) => (
            <button key={x.id} className={'ed-swatch' + (p.artworkPalette === x.id ? ' on' : '')} onClick={() => set({ artworkPalette: x.id })}>
              <span style={{ background: `linear-gradient(135deg, ${x.color} 55%, ${x.ink} 55% 75%, ${x.accent} 75%)` }} />
              {PALETTE_LABELS[x.id]}
            </button>
          ))}
          {!swatches?.length && <span className="faint ed-mini">上传封面后可用封面浅色 / 深色</span>}
        </div>
      </div>
      <label className="field">
        生成图案
        <select className="select" value={p.artworkTheme ?? ''} onChange={(e) => set({ artworkTheme: e.target.value || undefined })}>
          <option value="">自动匹配</option>
          {artworkThemes.map((t) => (
            <option key={t} value={t}>
              {THEME_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        侧脊宽度
        {hasSpineScan ? (
          <span className="faint ed-mini">{getSpineWidthMm(pack).toFixed(1)} mm，由上传的侧脊裁剪决定</span>
        ) : (
          <MmRange value={getSpineWidthMm(pack)} min={MIN_SPINE_WIDTH_MM} max={MAX_SPINE_WIDTH_MM} onChange={(v) => set({ spineWidthMm: v })} />
        )}
      </div>
      {album.discs.map((d) => (
        <label className="field" key={d.no}>
          {album.discs.length > 1 ? `DISC ${d.no} 类型` : '光盘类型'}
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
                {DISC_FORMAT_LABELS[f]}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label className="ed-check span2">
        <input type="checkbox" checked={!!p.obiEnabled} onChange={(e) => set({ obiEnabled: e.target.checked })} />
        <span>
          OBI 侧封纸带
          <small className="faint">日版唱片包在盒子左侧的纸带。没有扫描图时自动生成。</small>
        </span>
      </label>
      {p.obiEnabled && (
        <div className="span2 ed-obi">
          {hasObiScan ? (
            <span className="faint ed-mini">
              正面 {dims.frontWidthMm} mm · 背面 {dims.backWidthMm} mm，由上传的 OBI 裁剪决定；重新上传可调整。
            </span>
          ) : (
            <>
              <div className="field">
                正面折页
                <MmRange
                  value={dims.frontWidthMm}
                  {...OBI_DIMENSION_LIMITS.frontWidthMm}
                  onChange={(v) => set({ obiDimensions: { ...dims, frontWidthMm: v } })}
                />
              </div>
              <div className="field">
                背面折页
                <MmRange
                  value={dims.backWidthMm}
                  {...OBI_DIMENSION_LIMITS.backWidthMm}
                  onChange={(v) => set({ obiDimensions: { ...dims, backWidthMm: v } })}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function MmRange({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="ed-range">
      <input type="range" min={min} max={max} step={0.5} value={value} onChange={(e) => onChange(+e.target.value)} />
      <span>{value.toFixed(1)} mm</span>
    </div>
  )
}

function BookletEditor({ album, onChanged }: { album: AlbumDetail; onChanged: (b: BookletPage[]) => void }) {
  const [pages, setPages] = useState(album.booklet)
  const [busy, setBusy] = useState(false)
  const [crop, cropper] = useCropper()
  const [editing, setEditing] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const orderTimer = useRef(0)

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
        const res = await crop({ source: await readArtwork(f), name: f.name, profile: getArtworkCrop('page', {}), current: i + 1, total: files.length })
        if (!res) continue
        last = (await api.addBookletPage(album.id, { file: await dataBlob(res.source) })).booklet
        apply(last)
        added++
      }
      if (added) toast(`已添加 ${added} 页`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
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
          <ImagePlus size={14} /> 添加图片页
        </button>
        <button className="btn sm" onClick={() => void run(() => api.addBookletPage(album.id, { title: '歌词', text: '在这里输入文字…' }))} disabled={busy}>
          <Type size={14} /> 添加文字页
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
      {!pages.length && <p className="faint ed-hint">扫描的歌词本可一次选择多张，逐张裁剪成方形页面；之后可拖动调整页序。</p>}
      {cropper}
      <Reorder.Group axis="y" values={pages} onReorder={reorder} className="ed-pages">
        {pages.map((p, i) => (
          <Reorder.Item key={p.id} value={p} className="ed-page" whileDrag={{ scale: 1.02, boxShadow: '0 16px 40px -10px rgba(0,0,0,.6)' }}>
            <GripVertical size={16} className="ed-grip" />
            <span className="ed-page-no">{i + 1}</span>
            {p.imageUrl ? <img src={p.imageUrl} alt="" className="ed-page-thumb" /> : <div className="ed-page-thumb text">Aa</div>}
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
                <div className="ed-page-title">{p.title || (p.imageUrl ? '图片页' : '文字页')}</div>
                <div className="faint ed-page-text">{p.text || '点击添加文字'}</div>
              </div>
            )}
            <button className="icon-btn sm" onClick={() => void run(() => api.deleteBookletPage(p.id))} aria-label="删除">
              <Trash2 size={14} />
            </button>
          </Reorder.Item>
        ))}
      </Reorder.Group>
    </div>
  )
}

function PageTextEditor({ page, onSave, onCancel }: { page: BookletPage; onSave: (t: string, x: string) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(page.title)
  const [text, setText] = useState(page.text)
  return (
    <div className="ed-page-edit" onPointerDown={(e) => e.stopPropagation()}>
      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题" />
      <textarea className="textarea" style={{ fontFamily: 'var(--font)', fontSize: 13.5 }} rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="ed-row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn sm ghost" onClick={onCancel}>
          取消
        </button>
        <button className="btn sm primary" onClick={() => onSave(title, text)}>
          <Check size={14} /> 保存
        </button>
      </div>
    </div>
  )
}

function LyricsTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const total = album.discs.reduce((n, d) => n + d.tracks.length, 0)
  const have = album.discs.reduce((n, d) => n + d.tracks.filter((t) => t.hasLyrics).length, 0)
  const run = async (overwrite: boolean) => {
    setBusy(true)
    try {
      const r = await api.autoAlbumLyrics(album.id, overwrite)
      const saved = r.results.filter((x) => x.status === 'saved').length
      toast(`匹配到 ${saved} 首`, saved ? 'success' : 'info')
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
        已有歌词 {have} / {total} 首。自动匹配会在 LRCLIB 与网易云中按歌名、歌手和时长查找，只保存高可信度的结果；其余可在播放页手动搜索。
      </p>
      <div className="ed-row">
        <button className="btn sm" onClick={() => void run(false)} disabled={busy}>
          {busy ? <span className="spinner" /> : <Sparkles size={14} />} 匹配缺失的歌词
        </button>
        <button
          className="btn sm ghost"
          onClick={() => confirm('重新匹配会覆盖已保存的歌词，继续？') && void run(true)}
          disabled={busy}
        >
          <Plus size={14} /> 全部重新匹配
        </button>
      </div>
    </div>
  )
}

function AccompanimentTools({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const tracks = useMemo(() => album.discs.flatMap((d) => d.tracks), [album])
  const [busyId, setBusyId] = useState<string | null>(null)
  const linkedCount = tracks.filter((t) => t.accompanimentSongId).length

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
        toast('已取消伴奏关联')
      } else {
        await api.saveAccompaniment(songId, { accompanimentSongId: accId, offsetMs: 0 })
        toast('已保存伴奏关联', 'success')
      }
      await onChanged()
      await syncPlayingIfNeeded(songId)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusyId(null)
    }
  }

  const autoMatch = async () => {
    const pairs = tracks
      .filter((t) => !t.accompanimentSongId)
      .map((t) => ({ vocal: t, acc: guessAccompaniment(tracks, t) }))
      .filter((p): p is { vocal: (typeof tracks)[number]; acc: (typeof tracks)[number] } => !!p.acc)
    if (!pairs.length) {
      toast('未在同专辑中找到可自动匹配的伴奏音轨')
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
      toast(`已自动关联 ${pairs.length} 首伴奏音轨`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="ed-acc">
      <p className="muted" style={{ fontSize: 13.5, margin: '0 0 10px' }}>
        已关联伴奏 {linkedCount} / {tracks.length} 首。为歌曲标记伴奏音轨后，KTV 模式可直接播放真实伴奏音频（也可随时切回算法消声或跨专辑搜索指定）。
      </p>
      <div className="ed-row" style={{ marginBottom: 12 }}>
        <button className="btn sm" onClick={() => void autoMatch()} disabled={busyId !== null || tracks.length < 2}>
          {busyId === '__auto__' ? <span className="spinner" /> : <AudioLines size={14} />} 自动匹配同专辑伴奏
        </button>
      </div>
      <div className="ed-acc-list">
        {tracks.map((t) => {
          const options = sortAccompanimentCandidates(tracks, t)
          const externalLinked = !!t.accompanimentSongId && !tracks.some((x) => x.id === t.accompanimentSongId)
          return (
            <div key={t.id} className="ed-acc-row">
              <div className="ed-acc-song">
                <span className="ed-acc-no">{album.discs.length > 1 ? `${t.discNumber}-${t.track}` : t.track}</span>
                <span className="ed-acc-title" title={t.title}>
                  {t.title}
                </span>
                {t.isAccompaniment && <span className="ed-acc-pill">伴奏</span>}
              </div>
              <select
                className="input ed-acc-select"
                value={t.accompanimentSongId ?? ''}
                disabled={busyId !== null}
                onChange={(e) => void updateLink(t.id, e.target.value)}
                aria-label={`${t.title} 的伴奏音轨`}
              >
                <option value="">未指定（算法消声）</option>
                {externalLinked && <option value={t.accompanimentSongId}>已关联其他专辑音轨</option>}
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {album.discs.length > 1 ? `[D${c.discNumber}-${c.track}] ` : `${c.track}. `}
                    {c.title} ({fmtTime(c.duration)})
                  </option>
                ))}
              </select>
            </div>
          )
        })}
      </div>
    </div>
  )
}
