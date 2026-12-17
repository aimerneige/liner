import { useStore as useLumina } from '../lumina/core/store'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Check, ChevronDown, Eye, FileUp, Plus, RotateCcw, Search, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type LyricsCandidate, type LyricsInput, type LyricsPayload, type Song, type SongKind } from '../api/client'
import { engine } from '../audio/engine'
import { useI18n, useT, type TranslateFn } from '../i18n'
import { fmtTime } from '../lib/format'
import { buildLyrics, lyricOffset } from '../lyrics/load'
import { canTranslateLyrics } from '../lyrics/ai'
import { COMMON_LANGS, langName, UNKNOWN_LANG } from '../lyrics/langs'
import { useTranslating } from '../lyrics/translate'
import { AITranslation } from './AITranslation'
import { Select } from './Select'
import { markSongKind } from '../lib/songKind'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import './lyricspanel.css'
import { confirmDialog } from './ConfirmDialog'

type Tab = 'search' | 'edit' | 'offset'

/** A search result shown on the stage while the panel steps aside. */
type Peek = { key: string; title: string; provider: string; use: () => Promise<boolean> }

const isCurrent = (song: Song) => usePlayer.getState().current()?.id === song.id

/**
 * Follows the playing song, except while the edit tab has unsaved changes:
 * then it stays with the song they belong to, also when playback moves on.
 * onDraft tells the owner, which must keep the panel open meanwhile.
 */
export function LyricsPanel({ song: current, onClose, onDraft }: { song: Song; onClose: () => void; onDraft: (draft: boolean) => void }) {
  const t = useT()
  const payload = usePlayer((s) => s.lyricsPayload)
  const previewing = usePlayer((s) => s.previewing)
  const status = usePlayer((s) => s.lyricsStatus)
  const [tab, setTab] = useState<Tab>(payload?.found ? 'edit' : 'search')
  // the playing song's lyrics without a preview
  const original = useRef(payload)
  if (!previewing) original.current = payload
  const [draft, setDraft] = useState<{ song: Song; payload?: LyricsPayload } | null>(null)
  const song = draft?.song ?? current
  const songPayload = draft ? draft.payload : original.current
  const loading = !draft && status === 'loading'
  // while previewing, the panel slides aside so the lyrics can be seen
  const [peek, setPeek] = useState<Peek | null>(null)
  if (peek && !previewing) setPeek(null)

  useEffect(() => onDraft(!!draft), [draft, onDraft])
  useEffect(() => () => onDraft(false), [onDraft])

  // leaving while previewing restores the saved lyrics
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // Escape while peeking brings the panel back; the capture phase runs
      // before NowPlaying, which would close it
      e.preventDefault()
      e.stopPropagation()
      if (peek) setPeek(null)
      else close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  const close = () => {
    exitPreview()
    onClose()
  }
  const exitPreview = () => {
    if (usePlayer.getState().previewing) usePlayer.getState().setLyricsPayload(original.current)
    setPeek(null)
  }

  // playback may have moved on while it was being saved
  const saved = (p: LyricsPayload) => {
    if (isCurrent(song)) usePlayer.getState().setLyricsPayload(p)
    usePlayer.getState().patchSong(song.id, { hasLyrics: true })
    setDraft(null)
  }

  const mark = async (kind: SongKind) => {
    if (usePlayer.getState().previewing) usePlayer.getState().setLyricsPayload(original.current)
    if (await markSongKind(song, kind)) onClose()
  }

  return (
    <>
      <AnimatePresence>
        {!peek && <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />}
      </AnimatePresence>
      <AnimatePresence>
        {peek && (
          <motion.div
            key="peek"
            className="lp-peek"
            role="status"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          >
            <span className="lp-peek-label">
              <span className="lp-peek-kicker">{t('lyrics.panel.peekLabel')}</span>
              <span className="lp-peek-title">
                {peek.title} <span className="faint">· {peek.provider}</span>
              </span>
            </span>
            <button className="btn sm ghost" onClick={() => setPeek(null)} title={t('lyrics.panel.peekBackTitle')}>
              <ArrowLeft size={14} /> {t('lyrics.panel.peekBack')}
            </button>
            <button className="btn sm ghost" onClick={exitPreview}>
              <X size={14} /> {t('lyrics.panel.peekExit')}
            </button>
            <button className="btn sm primary" onClick={() => void peek.use().then((ok) => ok && setPeek(null))}>
              <Check size={14} /> {t('lyrics.panel.use')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <motion.aside
        className="drawer lp"
        initial={{ x: '100%' }}
        animate={{ x: peek ? 'calc(100% + 40px)' : 0 }}
        exit={{ x: '100%' }}
        // stays mounted while peeking, so the search results are kept
        inert={!!peek}
        aria-hidden={peek ? true : undefined}
        transition={{ type: 'spring', stiffness: 300, damping: 34 }}
      >
        <div className="drawer-head">
          <h2>{t('lyrics.panel.title')}</h2>
          <span className="faint lp-song">
            {song.title} · {song.artist}
          </span>
          <span className="spacer" />
          <button className="icon-btn sm" onClick={close} aria-label={t('common.actions.close')}>
            <X size={18} />
          </button>
        </div>
        <div className="lp-tabs">
          <div className="seg">
            {(
              [
                ['search', t('lyrics.panel.tabSearch')],
                ['edit', t('lyrics.panel.tabEdit')],
                ['offset', t('lyrics.panel.tabOffset')],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => {
                setDraft(null)
                setTab(k)
              }}>
                {tab === k && <motion.span layoutId="lp-tab" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                {label}
              </button>
            ))}
          </div>
        </div>
        {song.id !== current.id && (
          <div className="lp-moved" role="status">
            <span>{t('lyrics.panel.songMoved', { playing: current.title, editing: song.title })}</span>
            <button className="btn sm ghost" onClick={() => setDraft(null)}>
              {t('lyrics.panel.discardDraft')}
            </button>
          </div>
        )}
        <div className="lp-mark">
          <span className="faint">{t('lyrics.panel.markHint')}</span>
          <button className="btn sm ghost" onClick={() => void mark('instrumental')}>
            {t('lyrics.panel.markInstrumental')}
          </button>
          <button className="btn sm ghost" onClick={() => void mark('accompaniment')}>
            {t('lyrics.panel.markAccompaniment')}
          </button>
        </div>
        <div className="drawer-body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              // the tabs start from the song's lyrics, so a new song needs new ones
              key={`${song.id}:${loading ? 'loading' : tab}`}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
            >
              {loading && <span className="spinner" />}
              {!loading && tab === 'search' && <SearchTab song={song} onSaved={saved} onPeek={setPeek} />}
              {!loading && tab === 'edit' && (
                <EditTab
                  key={songPayload?.translations?.map((tr) => tr.lang + tr.updatedAt).join() ?? ''}
                  song={song}
                  payload={songPayload}
                  onSaved={saved}
                  onDirty={(dirty) => setDraft(dirty ? { song, payload: songPayload } : null)}
                />
              )}
              {!loading && tab === 'offset' && <OffsetTab song={song} payload={songPayload} onSaved={saved} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.aside>
    </>
  )
}

function providerLabel(k: string, t: TranslateFn): string {
  if (k === 'lrclib') return 'LRCLIB'
  if (k === 'netease') return t('lyrics.panel.providerNetease')
  return k
}

function stripTags(s: string) {
  return s
    .replace(/\[[^\]]*\]/g, '')
    .replace(/<\d+:\d+(?:[.:]\d+)?>/g, '')
    .replace(/\(\d+,\d+(?:,\d+)?\)/g, '')
    .trim()
}

function candidatePayload(c: LyricsCandidate): LyricsInput & Pick<LyricsPayload, 'translations'> {
  return {
    format: c.synced ? '' : 'text',
    content: c.synced || c.plain || '',
    translations: c.translation?.trim() ? [{ lang: c.translationLang || UNKNOWN_LANG, content: c.translation }] : [],
    romaji: c.romaji ?? '',
    source: c.provider,
    sourceId: c.id,
    credits: c.credits ?? '',
    instrumental: c.instrumental,
    offsetMs: 0,
  }
}

function SearchTab({ song, onSaved, onPeek }: { song: Song; onSaved: (p: LyricsPayload) => void; onPeek: (p: Peek) => void }) {
  const t = useT()
  const [q, setQ] = useState({ title: song.originalTitle ?? song.title, artist: song.artist, album: song.album })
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
    if (!isCurrent(song)) return
    const p = { found: true, stored: false, ...candidatePayload(c) } as LyricsPayload
    usePlayer.getState().setLyricsPayload(p, true)
    setPreviewKey(c.key)
    onPeek({ key: c.key, title: c.title, provider: providerLabel(c.provider, t), use: () => use(c) })
    if (engine.audio.paused) usePlayer.getState().toggle()
  }

  const use = async (c: LyricsCandidate) => {
    setBusy(c.key)
    try {
      const p = await api.saveLyrics(song.id, candidatePayload(c))
      onSaved(p)
      setPreviewKey(null)
      toast(t('lyrics.panel.saved'), 'success')
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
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
        <input className="input" value={q.title} onChange={(e) => setQ({ ...q, title: e.target.value })} placeholder={t('lyrics.panel.titlePlaceholder')} />
        <input className="input" value={q.artist} onChange={(e) => setQ({ ...q, artist: e.target.value })} placeholder={t('lyrics.panel.artistPlaceholder')} />
        <input className="input" value={q.album} onChange={(e) => setQ({ ...q, album: e.target.value })} placeholder={t('lyrics.panel.albumPlaceholder')} />
        <button className="btn primary" disabled={loading || !q.title.trim()}>
          {loading ? <span className="spinner" /> : <Search size={16} />} {t('common.actions.search')}
        </button>
      </form>
      {errors && (
        <div className="lp-errors">
          {Object.entries(errors).map(([k, v]) => (
            <div key={k}>
              {t('lyrics.panel.providerUnavailable', { provider: providerLabel(k, t), error: v })}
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
      {results && !results.length && !loading && <div className="empty">{t('lyrics.panel.noResults')}</div>}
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
                    <span className="chip">{providerLabel(c.provider, t)}</span>
                    {c.wordSynced && <span className="chip accent">{t('lyrics.panel.wordSynced')}</span>}
                    {c.synced && !c.wordSynced && <span className="chip">{t('lyrics.panel.lineSynced')}</span>}
                    {!c.synced && c.plain && <span className="chip">{t('lyrics.panel.plainText')}</span>}
                    {c.translation && <span className="chip accent">{t('lyrics.panel.translation')}</span>}
                    {c.romaji && <span className="chip accent">{t('lyrics.panel.romaji')}</span>}
                    {c.instrumental && <span className="chip">{t('lyrics.panel.instrumental')}</span>}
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
                  <Eye size={14} /> {t('lyrics.panel.preview')}
                </button>
                <button className="btn sm primary" onClick={() => void use(c)} disabled={busy !== null || (!text && !c.instrumental)}>
                  {busy === c.key ? <span className="spinner" /> : <Check size={14} />} {t('lyrics.panel.use')}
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

function EditTab({
  song,
  payload,
  onSaved,
  onDirty,
}: {
  song: Song
  payload?: LyricsPayload
  onSaved: (p: LyricsPayload) => void
  onDirty: (dirty: boolean) => void
}) {
  const { t, locale } = useI18n()
  const [content, setContent] = useState(payload?.content ?? '')
  const [translations, setTranslations] = useState<TrDraft[]>(() =>
    (payload?.translations ?? []).map(({ lang, content, ai }) => ({ lang, content, ai: !!ai })))
  // the translation on screen, else the first
  const [trLang, setTrLang] = useState(() => usePlayer.getState().lyricsTranslation?.lang ?? payload?.translations?.[0]?.lang ?? '')
  const [aiOpen, setAiOpen] = useState(false)
  const translating = useTranslating(song.id)
  const lyrics = useMemo(() => buildLyrics(payload, song.duration), [payload, song.duration])
  const [romaji, setRomaji] = useState(payload?.romaji ?? '')
  const [instrumental, setInstrumental] = useState(payload?.instrumental ?? false)
  const [saving, setSaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const target = useRef<'content' | 'translation' | 'romaji'>('content')
  const trIndex = translations.findIndex((tr) => tr.lang === trLang)
  const current = trIndex >= 0 ? translations[trIndex] : translations[0]
  const patchTr = (patch: Partial<TrDraft>) =>
    setTranslations((list) => list.map((tr) => (tr === current ? { ...tr, ...patch } : tr)))
  // the server trims what it saves
  const changed = (a: string, b = '') => a.trim() !== b.trim()
  const dirty =
    changed(content, payload?.content) ||
    trKey(translations) !== trKey(payload?.translations ?? []) ||
    changed(romaji, payload?.romaji) ||
    instrumental !== (payload?.instrumental ?? false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onDirty(dirty || aiOpen), [dirty, aiOpen])

  const save = async () => {
    setSaving(true)
    try {
      const p = await api.saveLyrics(song.id, {
        content,
        translations,
        romaji,
        instrumental,
        offsetMs: payload?.offsetMs ?? 0,
        source: payload?.stored ? payload.source : payload?.source === 'navidrome' ? 'navidrome' : 'manual',
        sourceId: payload?.sourceId,
        credits: payload?.credits,
      })
      onSaved(p)
      toast(t('lyrics.panel.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!(await confirmDialog(t('lyrics.panel.deleteConfirm'), { danger: true }))) return
    try {
      await api.deleteLyrics(song.id)
      usePlayer.getState().patchSong(song.id, { hasLyrics: false })
      await usePlayer.getState().reloadLyrics()
      toast(t('common.actions.deleted'))
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const importFile = (kind: typeof target.current) => {
    target.current = kind
    file.current?.click()
  }

  const eligible = !dirty && payload && canTranslateLyrics(payload, lyrics)
  if (aiOpen && eligible) {
    return <AITranslation songId={song.id} source={payload} lyrics={lyrics} onSaved={onSaved} onBack={() => setAiOpen(false)} />
  }
  if (translating && !dirty) return <div role="status"><span className="spinner" /> {t('lyrics.ai.busy')}</div>

  return (
    <div className="lp-edit">
      {eligible && (
        <button className="btn" disabled={saving} onClick={() => setAiOpen(true)}>
          <Sparkles size={16} /> {t('lyrics.ai.title')}
        </button>
      )}
      {payload?.found && (
        <div className="lp-source faint">
          {t('lyrics.panel.sourceLabel')}
          {payload.source === 'navidrome'
            ? t('lyrics.panel.sourceEmbedded')
            : providerLabel(payload.source ?? '', t)}
          {payload.updatedBy &&
            ` · ${t('lyrics.panel.updatedBy', { user: payload.updatedBy, time: new Date(payload.updatedAt!).toLocaleString(locale) })}`}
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
          if (target.current === 'translation') patchTr({ content: text, ai: false })
          else ({ content: setContent, romaji: setRomaji })[target.current](text)
        }}
      />
      <label className="field">
        <span className="lp-label">
          {t('lyrics.panel.lyricsLabel')} <span className="faint">{t('lyrics.panel.lyricsFormats')}</span>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('content')}>
            <FileUp size={14} /> {t('lyrics.panel.importFile')}
          </button>
        </span>
        <textarea className="textarea" rows={12} value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
      </label>
      <div className="field lp-translations">
        <span className="lp-label">
          {t('lyrics.panel.translation')}
          <span className="faint">{t('lyrics.panel.translationHint')}</span>
        </span>
        <div className="lp-tr-tabs" role="tablist" aria-label={t('lyrics.panel.translation')}>
          {translations.map((tr) => (
            <button key={tr.lang} role="tab" type="button" className="lp-tr-tab" aria-selected={tr === current} onClick={() => setTrLang(tr.lang)}>
              {langName(tr.lang, locale)}
              {tr.ai && <Sparkles size={12} aria-label={t('lyrics.ai.title')} />}
            </button>
          ))}
          <Select<string>
            className="btn sm ghost"
            value=""
            aria-label={t('lyrics.translations.add')}
            display={<><Plus size={14} /> {t('lyrics.translations.add')}</>}
            options={langChoices(translations, '').map((l) => ({ value: l, label: langName(l, locale) }))}
            onChange={(lang) => {
              setTranslations((list) => [...list, { lang, content: '', ai: false }])
              setTrLang(lang)
            }}
          />
        </div>
        {current && (
          <>
            <span className="lp-label">
              <Select<string>
                className="btn sm"
                value={current.lang}
                aria-label={t('lyrics.translations.language')}
                options={langChoices(translations, current.lang).map((l) => ({ value: l, label: langName(l, locale) }))}
                onChange={(lang) => {
                  patchTr({ lang })
                  setTrLang(lang)
                }}
              />
              {current.ai && <span className="chip accent">{t('lyrics.ai.title')}</span>}
              <span className="spacer" />
              <button className="btn sm ghost" onClick={() => importFile('translation')}>
                <FileUp size={14} /> {t('common.actions.import')}
              </button>
              <button
                className="btn sm ghost danger"
                aria-label={t('lyrics.translations.remove', { lang: langName(current.lang, locale) })}
                title={t('lyrics.translations.remove', { lang: langName(current.lang, locale) })}
                onClick={() => {
                  setTranslations((list) => list.filter((tr) => tr !== current))
                  setTrLang('')
                }}
              >
                <Trash2 size={14} />
              </button>
            </span>
            <textarea
              className="textarea"
              rows={5}
              aria-label={`${t('lyrics.panel.translation')} · ${langName(current.lang, locale)}`}
              value={current.content}
              onPaste={(e) => {
                const field = e.currentTarget
                if (field.selectionStart === 0 && field.selectionEnd === field.value.length) patchTr({ ai: false })
              }}
              onChange={(e) => patchTr({ content: e.target.value, ...(e.target.value.trim() ? {} : { ai: false }) })}
              spellCheck={false}
            />
            {current.lang === UNKNOWN_LANG && <div className="faint">{t('lyrics.translations.unknownHint')}</div>}
          </>
        )}
      </div>
      <label className="field">
        <span className="lp-label">
          {t('lyrics.panel.romaji')}
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('romaji')}>
            <FileUp size={14} /> {t('common.actions.import')}
          </button>
        </span>
        <textarea className="textarea" rows={4} value={romaji} onChange={(e) => setRomaji(e.target.value)} spellCheck={false} />
      </label>
      <label className="lp-check">
        <input type="checkbox" checked={instrumental} onChange={(e) => setInstrumental(e.target.checked)} /> {t('lyrics.panel.instrumentalCheck')}
      </label>
      <div className="lp-actions">
        {payload?.stored && (
          <button className="btn danger ghost" onClick={() => void remove()}>
            <Trash2 size={15} /> {t('common.actions.delete')}
          </button>
        )}
        <span className="spacer" />
        <button className="btn primary" onClick={() => void save()} disabled={saving || (!content.trim() && !instrumental)}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('common.actions.save')}
        </button>
      </div>
    </div>
  )
}

interface TrDraft {
  lang: string
  content: string
  ai: boolean
}

// what saving would keep: the server drops empty translations and trims the rest
const trKey = (list: readonly { lang: string; content: string; ai?: boolean }[]) =>
  JSON.stringify(list.filter((tr) => tr.content.trim()).map((tr) => [tr.lang, tr.content.trim(), !!tr.ai]).sort())

/** languages a translation can take: its own, and those no other has */
function langChoices(list: readonly TrDraft[], own: string) {
  const taken = list.map((tr) => tr.lang).filter((l) => l !== own)
  return [...(own && !COMMON_LANGS.includes(own) ? [own] : []), ...COMMON_LANGS].filter((l) => !taken.includes(l))
}

function OffsetTab({ song, payload, onSaved }: { song: Song; payload?: LyricsPayload; onSaved: (p: LyricsPayload) => void }) {
  const t = useT()
  const lyrics = usePlayer((s) => s.lyrics)
  const savedMs = payload?.offsetMs ?? 0
  // What is heard is the shared offset + this listener's own (tap sync, [ ]
  // keys), so that sum is what is shown here; saving moves all of it into the
  // shared offset.
  const [shared, setShared] = useState(savedMs)
  const personal = useLumina((s) => s.settings.offsets[song.id] ?? 0)
  const ms = shared + personal
  const setMs = (total: number) => setShared(total - personal)
  const range = Math.max(5000, Math.abs(ms))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isCurrent(song)) return // playback has moved on and this tab is closing
    useLumina.setState({ baseOffset: lyricOffset({ ...(payload as LyricsPayload), offsetMs: shared }, lyrics) })
  }, [song, shared, payload, lyrics])
  // restore on unmount if not saved
  useEffect(
    () => () => void useLumina.setState({ baseOffset: lyricOffset(usePlayer.getState().lyricsPayload, usePlayer.getState().lyrics) }),
    [],
  )

  if (!payload?.found) return <div className="empty">{t('lyrics.panel.offsetNeedLyrics')}</div>

  const save = async () => {
    setSaving(true)
    try {
      // the shared offset is already right when only the personal one has to go
      if (ms !== savedMs) onSaved(await api.saveLyrics(song.id, { ...payload, offsetMs: ms }))
      setShared(ms)
      useLumina.getState().setOffset(0, song.id)
      toast(t('lyrics.panel.offsetSaved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="lp-offset">
      <p className="muted">{t('lyrics.panel.offsetHint')}</p>
      <div className="lp-offset-val">
        {ms > 0 ? '+' : ''}
        {(ms / 1000).toFixed(2)}s
        <span className="faint">{ms > 0 ? ` ${t('lyrics.panel.earlier')}` : ms < 0 ? ` ${t('lyrics.panel.later')}` : ''}</span>
      </div>
      <input type="range" min={-range} max={range} step={10} value={ms} onChange={(e) => setMs(+e.target.value)} className="lp-range" />
      <div className="lp-nudges">
        {[-500, -100, 100, 500].map((d) => (
          <button key={d} className="btn sm" onClick={() => setMs(ms + d)}>
            {d > 0 ? '+' : ''}
            {d / 1000}s
          </button>
        ))}
        <button className="btn sm ghost" onClick={() => setMs(0)}>
          <RotateCcw size={14} /> {t('lyrics.panel.resetZero')}
        </button>
      </div>
      {personal !== 0 && (
        <div className="lp-personal">
          <span className="muted">
            {t('lyrics.panel.offsetPersonal', { offset: `${personal > 0 ? '+' : ''}${(personal / 1000).toFixed(2)}` })}
          </span>
          <button className="btn sm ghost" onClick={() => useLumina.getState().setOffset(0, song.id)}>
            <RotateCcw size={14} /> {t('lyrics.panel.offsetPersonalClear')}
          </button>
        </div>
      )}
      <div className="lp-actions">
        <span className="spacer" />
        <button className="btn primary" onClick={() => void save()} disabled={saving || (ms === savedMs && personal === 0)}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('lyrics.panel.saveOffset')}
        </button>
      </div>
    </div>
  )
}
