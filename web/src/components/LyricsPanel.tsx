import { useStore as useLumina } from '../lumina/core/store'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown, Eye, FileUp, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, type LyricsCandidate, type LyricsPayload, type Song } from '../api/client'
import { engine } from '../audio/engine'
import { fmtTime } from '../lib/format'
import { lyricOffset } from '../lyrics/load'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import './lyricspanel.css'

type Tab = 'search' | 'edit' | 'offset'

export function LyricsPanel({ song, onClose }: { song: Song; onClose: () => void }) {
  const payload = usePlayer((s) => s.lyricsPayload)
  const [tab, setTab] = useState<Tab>(payload?.found ? 'edit' : 'search')
  const original = useRef(payload)

  // leaving while previewing restores the saved lyrics
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const close = () => {
    if (usePlayer.getState().previewing) usePlayer.getState().setLyricsPayload(original.current)
    onClose()
  }

  const saved = (p: LyricsPayload) => {
    original.current = p
    usePlayer.getState().setLyricsPayload(p)
    usePlayer.getState().patchSong(song.id, { hasLyrics: true })
  }

  return (
    <>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
      <motion.aside
        className="drawer lp"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', stiffness: 300, damping: 34 }}
      >
        <div className="drawer-head">
          <h2>歌词</h2>
          <span className="faint lp-song">
            {song.title} · {song.artist}
          </span>
          <span className="spacer" />
          <button className="icon-btn sm" onClick={close} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="lp-tabs">
          <div className="seg">
            {(
              [
                ['search', '在线搜索'],
                ['edit', '编辑 / 导入'],
                ['offset', '时间校准'],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {tab === k && <motion.span layoutId="lp-tab" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="drawer-body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
            >
              {tab === 'search' && <SearchTab song={song} onSaved={saved} />}
              {tab === 'edit' && <EditTab song={song} payload={original.current} onSaved={saved} />}
              {tab === 'offset' && <OffsetTab song={song} payload={original.current} onSaved={saved} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.aside>
    </>
  )
}

const PROVIDER: Record<string, string> = { lrclib: 'LRCLIB', netease: '网易云' }

function stripTags(s: string) {
  return s
    .replace(/\[[^\]]*\]/g, '')
    .replace(/<\d+:\d+(?:[.:]\d+)?>/g, '')
    .replace(/\(\d+,\d+(?:,\d+)?\)/g, '')
    .trim()
}

function candidatePayload(c: LyricsCandidate): Partial<LyricsPayload> {
  return {
    format: c.synced ? '' : 'text',
    content: c.synced || c.plain || '',
    translation: c.translation ?? '',
    romaji: c.romaji ?? '',
    source: c.provider,
    sourceId: c.id,
    credits: c.credits ?? '',
    instrumental: c.instrumental,
    offsetMs: 0,
  }
}

function SearchTab({ song, onSaved }: { song: Song; onSaved: (p: LyricsPayload) => void }) {
  const [q, setQ] = useState({ title: song.title, artist: song.artist, album: song.album })
  const [results, setResults] = useState<LyricsCandidate[] | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>()
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  const run = async () => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setLoading(true)
    try {
      const r = await api.searchLyrics({ ...q, duration: song.duration }, ctrl.signal)
      setResults(r.candidates)
      setErrors(r.errors)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'error')
    } finally {
      if (!ctrl.signal.aborted) setLoading(false)
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void run(), [])

  const preview = (c: LyricsCandidate) => {
    const p = { found: true, stored: false, ...candidatePayload(c) } as LyricsPayload
    usePlayer.getState().setLyricsPayload(p, true)
    setPreviewKey(c.key)
    if (engine.audio.paused) usePlayer.getState().toggle()
  }

  const use = async (c: LyricsCandidate) => {
    setBusy(c.key)
    try {
      const p = await api.saveLyrics(song.id, candidatePayload(c))
      onSaved(p)
      setPreviewKey(null)
      toast('歌词已保存', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <form
        className="lp-query"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <input className="input" value={q.title} onChange={(e) => setQ({ ...q, title: e.target.value })} placeholder="歌名" />
        <input className="input" value={q.artist} onChange={(e) => setQ({ ...q, artist: e.target.value })} placeholder="歌手" />
        <input className="input" value={q.album} onChange={(e) => setQ({ ...q, album: e.target.value })} placeholder="专辑（可选）" />
        <button className="btn primary" disabled={loading || !q.title.trim()}>
          {loading ? <span className="spinner" /> : <Search size={16} />} 搜索
        </button>
      </form>
      {errors && (
        <div className="lp-errors">
          {Object.entries(errors).map(([k, v]) => (
            <div key={k}>
              {PROVIDER[k] ?? k} 暂时不可用：{v}
            </div>
          ))}
        </div>
      )}
      {loading && !results && (
        <div className="lp-list">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skel" style={{ height: 74 }} />
          ))}
        </div>
      )}
      {results && !results.length && !loading && <div className="empty">没有找到歌词，试试修改歌名或歌手</div>}
      <motion.div className="lp-list" style={{ opacity: loading ? 0.5 : 1 }}>
        {results?.map((c, i) => {
          const isOpen = open === c.key
          const text = c.synced || c.plain || ''
          return (
            <motion.div
              key={c.key}
              className={'lp-card' + (previewKey === c.key ? ' previewing' : '')}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 10) * 0.035, type: 'spring', stiffness: 400, damping: 34 }}
            >
              <div className="lp-card-main" onClick={() => setOpen(isOpen ? null : c.key)}>
                <div className="lp-score" style={{ '--s': c.score / 100 } as React.CSSProperties}>
                  {Math.round(c.score)}
                </div>
                <div className="lp-card-meta">
                  <div className="lp-card-title">
                    {c.title} <span className="faint">— {c.artist}</span>
                  </div>
                  <div className="lp-card-sub">
                    <span className="chip">{PROVIDER[c.provider]}</span>
                    {c.wordSynced && <span className="chip accent">逐字</span>}
                    {c.synced && !c.wordSynced && <span className="chip">逐行</span>}
                    {!c.synced && c.plain && <span className="chip">纯文本</span>}
                    {c.translation && <span className="chip accent">翻译</span>}
                    {c.romaji && <span className="chip accent">罗马音</span>}
                    {c.instrumental && <span className="chip">纯音乐</span>}
                    <span className="faint">{c.album}</span>
                    {c.duration > 0 && (
                      <span className={'faint' + (c.durationDiff !== undefined && Math.abs(c.durationDiff) > 3 ? ' lp-warn' : '')}>
                        {fmtTime(c.duration)}
                        {c.durationDiff !== undefined && Math.abs(c.durationDiff) >= 0.5 && ` (${c.durationDiff > 0 ? '+' : ''}${c.durationDiff.toFixed(1)}s)`}
                      </span>
                    )}
                  </div>
                </div>
                <ChevronDown size={16} className={'lp-chev' + (isOpen ? ' open' : '')} />
              </div>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    className="lp-preview"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 38 }}
                  >
                    <pre>
                      {text
                        .split('\n')
                        .map(stripTags)
                        .filter(Boolean)
                        .slice(0, 14)
                        .join('\n')}
                    </pre>
                    {c.credits && <div className="faint lp-credit">{c.credits}</div>}
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="lp-card-actions">
                <button className="btn sm ghost" onClick={() => preview(c)} disabled={!text}>
                  <Eye size={14} /> 预览
                </button>
                <button className="btn sm primary" onClick={() => void use(c)} disabled={busy !== null || (!text && !c.instrumental)}>
                  {busy === c.key ? <span className="spinner" /> : <Check size={14} />} 使用
                </button>
              </div>
            </motion.div>
          )
        })}
      </motion.div>
    </div>
  )
}

async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  for (const enc of ['utf-8', 'gb18030', 'shift_jis', 'big5']) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(buf)
    } catch {
      /* try next */
    }
  }
  return new TextDecoder().decode(buf)
}

function EditTab({ song, payload, onSaved }: { song: Song; payload?: LyricsPayload; onSaved: (p: LyricsPayload) => void }) {
  const [content, setContent] = useState(payload?.content ?? '')
  const [translation, setTranslation] = useState(payload?.translation ?? '')
  const [romaji, setRomaji] = useState(payload?.romaji ?? '')
  const [instrumental, setInstrumental] = useState(payload?.instrumental ?? false)
  const [saving, setSaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const target = useRef<'content' | 'translation' | 'romaji'>('content')

  const save = async () => {
    setSaving(true)
    try {
      const p = await api.saveLyrics(song.id, {
        content,
        translation,
        romaji,
        instrumental,
        offsetMs: payload?.offsetMs ?? 0,
        source: payload?.stored ? payload.source : payload?.source === 'navidrome' ? 'navidrome' : 'manual',
        sourceId: payload?.sourceId,
        credits: payload?.credits,
      })
      onSaved(p)
      toast('歌词已保存', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!confirm('删除这首歌保存的歌词？')) return
    try {
      await api.deleteLyrics(song.id)
      usePlayer.getState().patchSong(song.id, { hasLyrics: false })
      await usePlayer.getState().reloadLyrics()
      toast('已删除')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const importFile = (t: typeof target.current) => {
    target.current = t
    file.current?.click()
  }

  return (
    <div className="lp-edit">
      {payload?.found && (
        <div className="lp-source faint">
          来源：{payload.source === 'navidrome' ? 'Navidrome 内嵌歌词（尚未保存到 Liner）' : (PROVIDER[payload.source ?? ''] ?? payload.source)}
          {payload.updatedBy && ` · ${payload.updatedBy} 更新于 ${new Date(payload.updatedAt!).toLocaleString()}`}
        </div>
      )}
      <input
        ref={file}
        type="file"
        hidden
        accept=".lrc,.ttml,.xml,.srt,.vtt,.txt,.yrc,.qrc"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const text = await readText(f)
          ;({ content: setContent, translation: setTranslation, romaji: setRomaji })[target.current](text)
        }}
      />
      <label className="field">
        <span className="lp-label">
          歌词 <span className="faint">LRC / 增强 LRC / TTML / YRC / SRT / VTT / 纯文本</span>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('content')}>
            <FileUp size={14} /> 导入文件
          </button>
        </span>
        <textarea className="textarea" rows={12} value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
      </label>
      <label className="field">
        <span className="lp-label">
          翻译 <span className="faint">按时间戳对齐的 LRC</span>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('translation')}>
            <FileUp size={14} /> 导入
          </button>
        </span>
        <textarea className="textarea" rows={5} value={translation} onChange={(e) => setTranslation(e.target.value)} spellCheck={false} />
      </label>
      <label className="field">
        <span className="lp-label">
          罗马音
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('romaji')}>
            <FileUp size={14} /> 导入
          </button>
        </span>
        <textarea className="textarea" rows={4} value={romaji} onChange={(e) => setRomaji(e.target.value)} spellCheck={false} />
      </label>
      <label className="lp-check">
        <input type="checkbox" checked={instrumental} onChange={(e) => setInstrumental(e.target.checked)} /> 纯音乐（无歌词）
      </label>
      <div className="lp-actions">
        {payload?.stored && (
          <button className="btn danger ghost" onClick={() => void remove()}>
            <Trash2 size={15} /> 删除
          </button>
        )}
        <span className="spacer" />
        <button className="btn primary" onClick={() => void save()} disabled={saving || (!content.trim() && !instrumental)}>
          {saving ? <span className="spinner" /> : <Check size={16} />} 保存
        </button>
      </div>
    </div>
  )
}

function OffsetTab({ song, payload, onSaved }: { song: Song; payload?: LyricsPayload; onSaved: (p: LyricsPayload) => void }) {
  const lyrics = usePlayer((s) => s.lyrics)
  const [ms, setMs] = useState(payload?.offsetMs ?? 0)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    useLumina.setState({ baseOffset: lyricOffset({ ...(payload as LyricsPayload), offsetMs: ms }, lyrics) })
  }, [ms, payload, lyrics])
  // restore on unmount if not saved
  useEffect(
    () => () => void useLumina.setState({ baseOffset: lyricOffset(usePlayer.getState().lyricsPayload, usePlayer.getState().lyrics) }),
    [],
  )

  if (!payload?.found) return <div className="empty">先搜索或导入歌词，再校准时间</div>

  const save = async () => {
    setSaving(true)
    try {
      const p = await api.saveLyrics(song.id, { ...payload, offsetMs: ms })
      onSaved(p)
      toast('偏移已保存', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="lp-offset">
      <p className="muted">歌词比歌声慢就往右拖（提前显示），比歌声快就往左拖（延后显示）。调整立即生效，可以边听边调。</p>
      <div className="lp-offset-val">
        {ms > 0 ? '+' : ''}
        {(ms / 1000).toFixed(2)}s<span className="faint">{ms > 0 ? ' 提前' : ms < 0 ? ' 延后' : ''}</span>
      </div>
      <input type="range" min={-5000} max={5000} step={50} value={ms} onChange={(e) => setMs(+e.target.value)} className="lp-range" />
      <div className="lp-nudges">
        {[-500, -100, 100, 500].map((d) => (
          <button key={d} className="btn sm" onClick={() => setMs((m) => Math.max(-5000, Math.min(5000, m + d)))}>
            {d > 0 ? '+' : ''}
            {d / 1000}s
          </button>
        ))}
        <button className="btn sm ghost" onClick={() => setMs(0)}>
          <RotateCcw size={14} /> 归零
        </button>
      </div>
      <div className="lp-actions">
        <span className="spacer" />
        <button className="btn primary" onClick={() => void save()} disabled={saving || ms === (payload.offsetMs ?? 0)}>
          {saving ? <span className="spinner" /> : <Check size={16} />} 保存偏移
        </button>
      </div>
    </div>
  )
}
