import { motion, Reorder } from 'motion/react'
import { Check, GripVertical, ImagePlus, Plus, Sparkles, Trash2, Type, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, type AlbumDetail, type Asset, type BookletPage } from '../api/client'
import { prepareImage } from '../lib/image'
import { toast } from '../store/ui'
import './editor.css'

interface Props {
  album: AlbumDetail
  onClose: () => void
  onChanged: (a: AlbumDetail) => void
}

export function AlbumEditor({ album, onClose, onChanged }: Props) {
  const refresh = async () => onChanged(await api.album(album.id))

  return createPortal(
    <>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside
        className="drawer editor"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', stiffness: 300, damping: 34 }}
      >
        <div className="drawer-head">
          <h2>编辑唱片</h2>
          <span className="faint ed-sub">{album.original.name}</span>
          <span className="spacer" />
          <button className="icon-btn sm" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">
          <MetaForm album={album} onSaved={refresh} />
          <div className="section-title">封面与包装</div>
          <ArtworkSlots album={album} onChanged={refresh} />
          <div className="section-title">歌词本</div>
          <BookletEditor album={album} onChanged={(booklet) => onChanged({ ...album, booklet })} />
          <div className="section-title">歌词</div>
          <LyricsTools album={album} onChanged={refresh} />
        </div>
      </motion.aside>
    </>,
    document.body,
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

const SLOTS: { kind: Asset['kind']; label: string; ratio: string }[] = [
  { kind: 'cover', label: '封面', ratio: '1' },
  { kind: 'back', label: '背面', ratio: '151 / 118' },
  { kind: 'spine', label: '侧脊', ratio: '0.18' },
  { kind: 'obi', label: 'OBI', ratio: '2.2' },
]

function ArtworkSlots({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const find = (kind: Asset['kind'], disc?: number) => album.assets.find((a) => a.kind === kind && (disc === undefined || a.discNo === disc))

  const upload = async (kind: Asset['kind'], file: File, disc?: number) => {
    const key = kind + (disc ?? '')
    setBusy(key)
    try {
      await api.uploadAsset(album.id, kind, await prepareImage(file), disc)
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const remove = async (a: Asset) => {
    setBusy(a.kind + (a.discNo ?? ''))
    try {
      await api.deleteAsset(a.id)
      await onChanged()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const slots = [
    ...SLOTS.map((s) => ({ ...s, disc: undefined as number | undefined, asset: find(s.kind) })),
    ...album.discs.map((d) => ({ kind: 'disc' as const, label: `碟面 ${d.no}`, ratio: '1', disc: d.no, asset: find('disc', d.no) })),
  ]

  return (
    <div className="ed-slots">
      {slots.map((s) => (
        <Slot
          key={s.kind + (s.disc ?? '')}
          label={s.label}
          ratio={s.ratio}
          round={s.kind === 'disc'}
          url={s.asset?.url ?? (s.kind === 'cover' ? album.coverUrl : undefined)}
          custom={!!s.asset}
          busy={busy === s.kind + (s.disc ?? '')}
          onFile={(f) => void upload(s.kind, f, s.disc)}
          onRemove={s.asset ? () => void remove(s.asset!) : undefined}
        />
      ))}
    </div>
  )
}

function Slot(p: {
  label: string
  ratio: string
  round?: boolean
  url?: string
  custom: boolean
  busy: boolean
  onFile: (f: File) => void
  onRemove?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div className="ed-slot">
      <div
        className={'ed-slot-art' + (p.round ? ' round' : '') + (over ? ' over' : '')}
        style={{ aspectRatio: p.ratio }}
        onClick={() => input.current?.click()}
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
        {p.busy && (
          <div className="ed-slot-busy">
            <span className="spinner" />
          </div>
        )}
      </div>
      <div className="ed-slot-foot">
        <span>{p.label}</span>
        {p.custom && <span className="chip accent">自定义</span>}
        {p.onRemove && (
          <button className="icon-btn sm" onClick={p.onRemove} aria-label="恢复默认">
            <Trash2 size={13} />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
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

function BookletEditor({ album, onChanged }: { album: AlbumDetail; onChanged: (b: BookletPage[]) => void }) {
  const [pages, setPages] = useState(album.booklet)
  const [busy, setBusy] = useState(false)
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

  const addImages = async (files: FileList) => {
    setBusy(true)
    try {
      let last: BookletPage[] = pages
      for (const f of Array.from(files)) last = (await api.addBookletPage(album.id, { file: await prepareImage(f) })).booklet
      apply(last)
      toast(`已添加 ${files.length} 页`, 'success')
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
      {!pages.length && <p className="faint ed-hint">扫描的歌词本按顺序上传即可，可拖动调整页序。</p>}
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
