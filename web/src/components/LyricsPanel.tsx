import { useStore as useLumina } from '../lumina/core/store'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Check, ChevronDown, Eye, RotateCcw, Search, SquarePen, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, type LyricsCandidate, type LyricsInput, type LyricsPayload, type Song, type SongKind } from '../api/client'
import { engine } from '../audio/engine'
import { useT, type TranslateFn } from '../i18n'
import { fmtTime } from '../lib/format'
import { useUnloadWarning } from '../lib/leaveGuard'
import { lyricOffset } from '../lyrics/load'
import { translationKey, UNKNOWN_LANG } from '../lyrics/langs'
import { confirmDialog } from './ConfirmDialog'
import { LyricsTextEditor } from './LyricsTextEditor'
import { markSongKind } from '../lib/songKind'
import { nativeTitle } from '../lib/songTitles'
import { usePlayer } from '../store/player'
import { firstParam, lyricsFirstOptions, pickLyricsFirst, useLyricsFirst } from '../lyrics/first'
import { toast, useUI } from '../store/ui'
import { Range } from './Range'
import { Select } from './Select'
import './lyricspanel.css'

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
  useUnloadWarning(!!draft)
  useEffect(() => () => onDraft(false), [onDraft])

  // leaving while previewing restores the saved lyrics
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.confirm-modal')) return
      // Escape while peeking brings the panel back; the capture phase runs
      // before NowPlaying, which would close it
      e.preventDefault()
      e.stopPropagation()
      if (peek) setPeek(null)
      else void close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  const leave = async () =>
    !draft || confirmDialog(t('lyrics.editor.leave'), { danger: true, confirmLabel: t('lyrics.editor.leaveConfirm') })
  const close = async () => {
    if (!(await leave())) return false
    exitPreview()
    onClose()
    return true
  }
  const navigate = useNavigate()
  const location = useLocation()
  // the full editor is a page: Now Playing steps aside, like for the settings
  const openEditor = async () => {
    if (!(await close())) return
    useLumina.getState().set({ panel: null })
    if (!location.state?.nowPlaying) usePlayer.getState().setNowPlaying(false)
    navigate('/lyrics/' + encodeURIComponent(song.id), { replace: !!location.state?.nowPlaying })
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
    if (!(await leave())) return
    if (usePlayer.getState().previewing) usePlayer.getState().setLyricsPayload(original.current)
    if (await markSongKind(song, kind)) onClose()
  }

  return (
    <>
      <AnimatePresence>
        {!peek && <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => void close()} />}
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
          <button className="btn sm ghost" onClick={() => void openEditor()} title={t('lyrics.manager.openEditor')}>
            <SquarePen size={14} /> {t('lyrics.manager.openEditor')}
          </button>
          <button className="icon-btn sm" onClick={() => void close()} aria-label={t('common.actions.close')}>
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
              <button key={k} className={tab === k ? 'on' : ''} onClick={async () => {
                if (k === tab || !(await leave())) return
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
                <LyricsTextEditor
                  key={songPayload?.translations?.map((tr) => translationKey(tr) + tr.updatedAt).join() ?? ''}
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

export function providerLabel(k: string, t: TranslateFn): string {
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

/** Lyrics found online; onPeek previews one on the stage, for the playing song only. */
export function SearchTab({ song, onSaved, onPeek }: { song: Song; onSaved: (p: LyricsPayload) => void; onPeek?: (p: Peek) => void }) {
  const t = useT()
  const [q, setQ] = useState({ title: nativeTitle(song), artist: song.artist, album: song.album })
  const [results, setResults] = useState<LyricsCandidate[] | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>()
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  const netease = useUI((s) => !!s.me?.netease) // else there is only one source
  const first = useLyricsFirst()
  const asked = useRef(q)

  const run = async (query = q, source = first) => {
    asked.current = query
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setLoading(true)
    try {
      const r = await api.searchLyrics({ ...query, duration: song.duration, first: firstParam(source) }, ctrl.signal)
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
    if (!isCurrent(song) || !onPeek) return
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
      <form noValidate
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
      {netease && (
        <div className="lp-first">
          <span className="muted">{t('settings.server.lyricsFirst')}</span>
          <Select
            className="select"
            aria-label={t('settings.server.lyricsFirst')}
            value={first}
            onChange={(v) => {
              pickLyricsFirst(v)
              void run(asked.current, v) // the same search in the new order
            }}
            options={lyricsFirstOptions(t)}
          />
        </div>
      )}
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
                {onPeek && (
                  <button className="btn sm ghost" onClick={() => preview(c)} disabled={!text}>
                    <Eye size={14} /> {t('lyrics.panel.preview')}
                  </button>
                )}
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
      <Range className="lp-range" min={-range} max={range} step={10} value={ms} onChange={setMs} />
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
