import { ArrowLeft, Check, ClipboardCopy, Pause, Play, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, type LyricsPayload, type Song, type SongKind } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { SearchTab } from '../../components/LyricsPanel'
import { LyricsTextEditor } from '../../components/LyricsTextEditor'
import { Select } from '../../components/Select'
import { useI18n } from '../../i18n'
import { fmtTime } from '../../lib/format'
import { markSongKind, songKindLabel } from '../../lib/songKind'
import { canRomanize, canTranslateLyrics, lineAlignedLRC, romajiPrompt, romanizeLines, translateLines, translationPrompt } from '../../lyrics/ai'
import { buildLyrics, lyricOffset } from '../../lyrics/load'
import { TRANSLATION_LANGS, langName, translationKey, translationName } from '../../lyrics/langs'
import type { Lyrics } from '../../lyrics/types'
import { playAlbum } from '../../components/AlbumCard'
import { usePlayer } from '../../store/player'
import { toast } from '../../store/ui'
import './lyrics.css'

type Tab = 'lines' | 'text' | 'search'

/** One song's lyrics: line by line with its translations, as text, or found online. */
export default function LyricsEditorPage() {
  const { songId = '' } = useParams()
  const { t } = useI18n()
  const [song, setSong] = useState<Song>()
  const [payload, showPayload] = useState<LyricsPayload>()
  // the editors start over with every payload; its time is too coarse to tell two quick saves apart
  const [version, setVersion] = useState(0)
  const setPayload = (p: LyricsPayload) => {
    showPayload(p)
    setVersion((v) => v + 1)
  }
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('lines')
  const [dirty, setDirty] = useState(false)
  const playing = usePlayer((s) => s.current()?.id === songId && s.playing)

  useEffect(() => {
    const ctrl = new AbortController()
    Promise.all([api.song(songId, ctrl.signal), api.lyrics(songId, ctrl.signal)]).then(
      ([s, p]) => {
        setSong(s)
        setPayload(p)
        if (!p.found && !p.kind) setTab('search')
      },
      (e) => (e as Error).name !== 'AbortError' && setError((e as Error).message),
    )
    return () => ctrl.abort()
  }, [songId])

  // unsaved edits ask before the page goes away
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const saved = (p: LyricsPayload) => {
    setPayload(p)
    setDirty(false)
    const P = usePlayer.getState()
    if (P.current()?.id === songId && !P.previewing) P.setLyricsPayload(p)
    P.patchSong(songId, { hasLyrics: true })
  }
  const switchTab = async (next: Tab) => {
    if (next === tab) return
    if (dirty && !(await confirmDialog(t('lyrics.editor.discard'), { danger: true }))) return
    setDirty(false)
    setTab(next)
  }
  const mark = async (kind: SongKind | '') => {
    if (!song || !(await markSongKind(song, kind))) return
    setPayload(await api.lyrics(songId))
  }
  const play = () => {
    const P = usePlayer.getState()
    if (P.current()?.id === songId) P.toggle()
    else if (song) void playAlbum(song.albumId, { from: song })
  }

  if (error) return <div className="page"><div className="empty">{error}</div></div>
  if (!song || !payload) return <div className="page"><div className="skel" style={{ height: 240 }} /></div>

  return (
    <div className="page lyrics-editor">
      <Link className="btn sm ghost le-back" to={'/album/' + encodeURIComponent(song.albumId)}>
        <ArrowLeft size={15} /> {song.album}
      </Link>
      <div className="page-head">
        <div>
          <div className="page-sub">{song.artist}</div>
          <h1 className="page-title">{song.title}</h1>
        </div>
        <span className="spacer" />
        <button className="btn" onClick={play}>
          {playing ? <Pause size={16} /> : <Play size={16} />} {t(playing ? 'lyrics.editor.pause' : 'lyrics.editor.play')}
        </button>
      </div>

      <div className="le-bar">
        <div className="seg" role="tablist">
          {(['lines', 'text', 'search'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => void switchTab(k)}>
              {tab === k && <span className="seg-pill" />}
              {t(`lyrics.editor.tabs.${k}`)}
            </button>
          ))}
        </div>
        <span className="spacer" />
        {payload.kind ? (
          <>
            <span className="chip">{songKindLabel(payload.kind)}</span>
            <button className="btn sm ghost" onClick={() => void mark('')}>{t('lyrics.editor.unmark')}</button>
          </>
        ) : (
          <>
            <span className="faint">{t('lyrics.panel.markHint')}</span>
            <button className="btn sm ghost" onClick={() => void mark('instrumental')}>{t('lyrics.panel.markInstrumental')}</button>
            <button className="btn sm ghost" onClick={() => void mark('accompaniment')}>{t('lyrics.panel.markAccompaniment')}</button>
          </>
        )}
      </div>

      {payload.kind ? (
        <div className="empty">{t('lyrics.editor.marked', { kind: songKindLabel(payload.kind) })}</div>
      ) : tab === 'lines' ? (
        <LineEditor key={version} song={song} payload={payload} onSaved={saved} onDirty={setDirty} />
      ) : tab === 'text' ? (
        <div className="le-text">
          <LyricsTextEditor key={version} song={song} payload={payload} onSaved={saved} onDirty={setDirty}
            onDeleted={() => void api.lyrics(songId).then(setPayload)} />
        </div>
      ) : (
        <div className="le-search">
          <SearchTab song={song} onSaved={(p) => {
            saved(p)
            setTab('lines')
          }} />
        </div>
      )}
    </div>
  )
}

interface Column {
  lang: string
  cells: string[]
  ai: boolean
  /** the saved text, kept as it is unless a cell changes */
  content?: string
  changed: boolean
}

function columnsOf(payload: LyricsPayload, base: Lyrics, duration: number): Column[] {
  return (payload.translations ?? []).map((tr) => {
    const merged = buildLyrics(payload, duration, tr)
    return { lang: tr.lang, ai: !!tr.ai, content: tr.content, changed: false, cells: base.lines.map((_, i) => merged?.lines[i]?.translation ?? '') }
  })
}

/** The lyric line by line, a column per translation; AI fills its own column, beside people's, to check before saving. */
function LineEditor({ song, payload, onSaved, onDirty }: {
  song: Song
  payload: LyricsPayload
  onSaved: (p: LyricsPayload) => void
  onDirty: (dirty: boolean) => void
}) {
  const { t, locale } = useI18n()
  const base = useMemo(() => buildLyrics(payload, song.duration), [payload, song.duration])
  const [cols, setCols] = useState<Column[]>(() => (base ? columnsOf(payload, base, song.duration) : []))
  // the saved romanization, or AI's to check; one inside the lyric file shows under its line
  const [roman, setRoman] = useState<{ cells: string[]; changed: boolean } | undefined>(() =>
    base && payload.romaji ? { cells: base.lines.map((l) => l.romanization ?? ''), changed: false } : undefined)
  const [removed, setRemoved] = useState(false)
  const [target, setTarget] = useState(() => [locale, 'en', ...TRANSLATION_LANGS].find((l) => !payload.translations?.some((tr) => tr.ai && tr.lang === l)) ?? 'en')
  const [busy, setBusy] = useState<'ai' | 'romaji' | 'save' | null>(null)
  const [error, setError] = useState('')
  // what a prompt is copied and a reply pasted for
  const [manual, setManual] = useState<'ai' | 'romaji' | null>(null)
  const [prompt, setPrompt] = useState('')
  const [reply, setReply] = useState('')
  const current = usePlayer((s) => s.current()?.id === song.id)
  const dirty = removed || !!roman?.changed || cols.some((c) => c.changed)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onDirty(dirty), [dirty])

  if (!base) return <div className="empty">{t('lyrics.editor.noLines')}</div>
  const lyrics = base
  const offset = lyricOffset(payload, lyrics)
  const has = (lang: string, ai: boolean) => cols.some((c) => c.lang === lang && c.ai === ai)
  const langs = TRANSLATION_LANGS.includes(target) ? TRANSLATION_LANGS : [target, ...TRANSLATION_LANGS]

  const setCell = (col: Column, i: number, text: string) =>
    setCols((list) => list.map((c) => (translationKey(c) === translationKey(col) ? { ...c, changed: true, cells: c.cells.map((x, j) => (j === i ? text : x)) } : c)))
  /** a new or re-translated column, not saved yet */
  const fill = (lang: string, cells: string[], ai: boolean) =>
    setCols((list) => {
      const col = { lang, cells, ai, changed: true }
      if (list.some((c) => translationKey(c) === translationKey(col))) return list.map((c) => (translationKey(c) === translationKey(col) ? col : c))
      // AI's goes right after people's in the same language
      const at = list.findIndex((c) => c.lang === lang) + 1 || list.length
      return ai ? [...list.slice(0, at), col, ...list.slice(at)] : [...list, col]
    })

  const ask = async (text?: string) => {
    if (has(target, true) && !(await confirmDialog(t('lyrics.editor.replaceColumn', { lang: translationName({ lang: target, ai: true }, locale) })))) return
    setBusy('ai')
    setError('')
    try {
      fill(target, await translateLines(lyrics, target, text), true)
      setReply('')
      setManual(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const askRomaji = async (text?: string) => {
    if (roman && !(await confirmDialog(t('lyrics.romaji.replace')))) return
    setBusy('romaji')
    setError('')
    try {
      setRoman({ cells: await romanizeLines(lyrics, text), changed: true })
      setReply('')
      setManual(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const toggleManual = (kind: 'ai' | 'romaji') => {
    setManual(manual === kind ? null : kind)
    setPrompt('')
    setReply('')
  }
  const copyPrompt = async () => {
    let p: string
    try {
      p = await (manual === 'romaji' ? romajiPrompt(lyrics) : translationPrompt(lyrics, target))
    } catch (e) {
      return setError((e as Error).message)
    }
    setPrompt(p)
    try {
      await navigator.clipboard.writeText(p)
      toast(t('lyrics.ai.copied'), 'success')
    } catch {
      /* no clipboard (a plain-HTTP LAN address): the prompt is shown to copy */
    }
  }

  const save = async () => {
    setBusy('save')
    setError('')
    try {
      const translations = cols
        .map((c) => ({ lang: c.lang, ai: c.ai, content: c.changed ? (c.cells.some((x) => x.trim()) ? lineAlignedLRC(lyrics, c.cells) : '') : c.content ?? '' }))
        .filter((c) => c.content.trim())
      const p = await api.saveLyrics(song.id, {
        content: payload.content,
        format: payload.format,
        translations,
        romaji: roman?.changed ? (roman.cells.some((x) => x.trim()) ? lineAlignedLRC(lyrics, roman.cells) : '') : roman && payload.romaji,
        instrumental: payload.instrumental,
        offsetMs: payload.offsetMs,
        source: payload.stored ? payload.source : payload.source === 'navidrome' ? 'navidrome' : 'manual',
        sourceId: payload.sourceId,
        credits: payload.credits,
      })
      onSaved(p)
      toast(t('lyrics.panel.saved'), 'success')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const canAI = canTranslateLyrics(payload, lyrics)
  return (
    <div className="le-lines">
      <div className="le-tools">
        <Select<string>
          className="btn sm ghost"
          value=""
          aria-label={t('lyrics.translations.add')}
          disabled={busy === 'save'}
          display={<><Plus size={14} /> {t('lyrics.translations.add')}</>}
          options={TRANSLATION_LANGS.filter((l) => !has(l, false)).map((l) => ({ value: l, label: langName(l, locale) }))}
          onChange={(lang) => fill(lang, lyrics.lines.map(() => ''), false)}
        />
        {canAI && (
          <div className="le-ai">
            <Sparkles size={15} />
            <Select<string>
              value={target}
              aria-label={t('lyrics.ai.target')}
              onChange={setTarget}
              options={langs.map((l) => ({ value: l, label: has(l, true) ? `${langName(l, locale)} · ${t('lyrics.translations.exists')}` : langName(l, locale), text: langName(l, locale) }))}
            />
            <button className="btn sm" disabled={!!busy} onClick={() => void ask()}>
              {busy === 'ai' ? <span className="spinner" /> : <Sparkles size={14} />} {t('lyrics.ai.run')}
            </button>
            <button className="btn sm ghost" aria-expanded={manual === 'ai'} disabled={!!busy} onClick={() => toggleManual('ai')}>
              {t('lyrics.ai.manual')}
            </button>
          </div>
        )}
        {canRomanize(payload, lyrics) && (
          <div className="le-ai" role="group" aria-label={t('lyrics.panel.romaji')}>
            <span>{t('lyrics.panel.romaji')}</span>
            <button className="btn sm" disabled={!!busy} onClick={() => void askRomaji()}>
              {busy === 'romaji' ? <span className="spinner" /> : <Sparkles size={14} />} {t('lyrics.romaji.run')}
            </button>
            <button className="btn sm ghost" aria-expanded={manual === 'romaji'} disabled={!!busy} onClick={() => toggleManual('romaji')}>
              {t('lyrics.ai.manual')}
            </button>
          </div>
        )}
        <span className="spacer" />
        <button className="btn primary" disabled={!dirty || !!busy} onClick={() => void save()}>
          {busy === 'save' ? <span className="spinner" /> : <Check size={16} />} {t('common.actions.save')}
        </button>
      </div>
      {manual && (
        <div className="le-manual">
          <div className="le-manual-row">
            <span className="faint">{t('lyrics.ai.paste')}</span>
            <span className="spacer" />
            <button className="btn sm" onClick={() => void copyPrompt()}><ClipboardCopy size={14} /> {t('lyrics.ai.copy')}</button>
          </div>
          {prompt && <textarea className="textarea" readOnly rows={4} aria-label={t('lyrics.ai.fallback')} value={prompt} onFocus={(e) => e.target.select()} />}
          <textarea className="textarea" rows={5} aria-label={t('lyrics.ai.paste')} value={reply} spellCheck={false} onChange={(e) => setReply(e.target.value)} />
          <button className="btn sm primary" disabled={!reply.trim() || !!busy} onClick={() => void (manual === 'romaji' ? askRomaji(reply) : ask(reply))}>
            <Check size={14} /> {t('lyrics.ai.apply')}
          </button>
        </div>
      )}
      {error && <div className="set-error" role="alert">{error}</div>}
      <div className="le-note faint">{t('lyrics.editor.note')}</div>
      {/* the saved lyric replaces the grid, and with it whatever was changed meanwhile */}
      <div className="le-scroll" inert={busy === 'save'}>
        <table className="le-grid">
          <thead>
            <tr>
              <th className="le-time" />
              <th>{t('lyrics.panel.lyricsLabel')}</th>
              {roman && (
                <th>
                  <span className="le-col-head">
                    {t('lyrics.panel.romaji')}
                    {roman.changed && <span className="le-dot" aria-label={t('lyrics.editor.unsaved')} />}
                    <span className="spacer" />
                    <button className="icon-btn sm" aria-label={t('lyrics.romaji.remove')} title={t('lyrics.romaji.remove')}
                      onClick={() => {
                        setRoman(undefined)
                        if (payload.romaji) setRemoved(true)
                      }}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </th>
              )}
              {cols.map((c) => (
                <th key={translationKey(c)}>
                  <span className="le-col-head">
                    {langName(c.lang, locale)}
                    {c.ai && <span className="chip accent">{t('lyrics.ai.title')}</span>}
                    {c.changed && <span className="le-dot" aria-label={t('lyrics.editor.unsaved')} />}
                    <span className="spacer" />
                    <button className="icon-btn sm" aria-label={t('lyrics.translations.remove', { lang: translationName(c, locale) })}
                      title={t('lyrics.translations.remove', { lang: translationName(c, locale) })}
                      onClick={() => {
                        setCols((list) => list.filter((x) => x !== c))
                        if (c.content) setRemoved(true)
                      }}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lyrics.lines.map((l, i) => (
              <tr key={i}>
                <td className="le-time">
                  <button className="le-seek" disabled={!current} title={current ? t('lyrics.editor.seek') : t('lyrics.editor.playFirst')}
                    onClick={() => usePlayer.getState().seek(Math.max(0, l.start - offset))}>
                    {fmtTime(l.start)}
                  </button>
                </td>
                <td className="le-orig">
                  {l.text}
                  {!roman && !payload.romaji && l.romanization && <small>{l.romanization}</small>}
                </td>
                {roman && (
                  <td>
                    <input className="le-cell" value={roman.cells[i]} spellCheck={false}
                      aria-label={`${t('lyrics.panel.romaji')} ${i + 1}`}
                      onChange={(e) => {
                        const text = e.target.value
                        setRoman((r) => r && { changed: true, cells: r.cells.map((x, j) => (j === i ? text : x)) })
                      }} />
                  </td>
                )}
                {cols.map((c) => (
                  <td key={translationKey(c)}>
                    <input className="le-cell" value={c.cells[i]} spellCheck={false} lang={c.lang}
                      aria-label={`${translationName(c, locale)} ${i + 1}`}
                      onChange={(e) => setCell(c, i, e.target.value)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
